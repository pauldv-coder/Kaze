'use client'

/* El lienzo bpmn.io montado en la página. Se carga SIEMPRE con
   `dynamic(() => import('./diagrama'), { ssr: false })` desde un componente cliente: bpmn-js
   toca `window` al evaluarse y nunca debe correr en el servidor.
   La pestaña Diagrama (Task 5.2) se apoya en estas props: aquí solo se crea y se destruye el
   Modeler, y se importa el XML; lo que se hace con el lienzo lo decide quien lo usa.
   Task 5.2: `antesDeImportar` y `alImportar` reciben el XML que se importa (la pestaña lo cruza con el
   diagrama del que salió), y `reimportar` vuelve a importar el MISMO XML (deshace en el lienzo lo que la
   captura no guardó: un cambio rechazado por un tope, una conexión que vuelve a aparecer). */
import 'bpmn-js/dist/assets/diagram-js.css'
import 'bpmn-js/dist/assets/bpmn-js.css'
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn-embedded.css'
import { useEffect, useRef, useState } from 'react'
import type Modeler from 'bpmn-js/lib/Modeler'
import { crearModeler } from './lienzo'
import type { ConfigKaze } from './lienzo'

interface Vista { x: number; y: number; width: number; height: number }
interface Canvas { viewbox(vista?: Vista): Vista; zoom(nivel: string | number, centro?: string): unknown }

export interface DiagramaProps {
  /** El BPMN a mostrar. `null` = nada que importar todavía. Al cambiar, se vuelve a importar
   *  conservando el encuadre (la primera vez se ajusta a la ventana). */
  xml: string | null
  /** Al cambiar, se vuelve a importar `xml` aunque sea el mismo (conservando el encuadre). */
  reimportar?: number
  /** Reglas de Kaze para el lienzo. Se lee UNA vez, al crear el Modeler: debe ser estable
   *  (sus funciones pueden leer refs). */
  kaze: ConfigKaze
  /** El Modeler ya existe (y se cierra solo al desmontar). */
  alListo?: (modeler: Modeler) => void
  /** Va a importarse un XML (para que quien guarda ajustes ignore los cambios de la importación). */
  antesDeImportar?: (modeler: Modeler, xml: string) => void
  /** El XML ya se importó y el encuadre está puesto. */
  alImportar?: (modeler: Modeler, xml: string) => void
  /** No se pudo crear el Modeler o importar el XML. */
  alFallar?: (mensaje: string) => void
  etiqueta?: string
}

const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export default function Diagrama({ xml, reimportar, kaze, alListo, antesDeImportar, alImportar, alFallar, etiqueta }: DiagramaProps) {
  const cont = useRef<HTMLDivElement>(null)
  const [modeler, setModeler] = useState<Modeler | null>(null)
  const primera = useRef(true)
  // Lo que cambia entre renders se lee por ref para no recrear el Modeler.
  const kazeRef = useRef(kaze)
  const cbs = useRef({ alListo, antesDeImportar, alImportar, alFallar })
  // Declarado antes que los demás efectos: ya están al día cuando ellos corren.
  useEffect(() => { kazeRef.current = kaze; cbs.current = { alListo, antesDeImportar, alImportar, alFallar } })

  useEffect(() => {
    const el = cont.current
    if (!el) return undefined
    // `vivo` cubre el desmontaje antes de que `crearModeler` (async) termine: en StrictMode el
    // efecto corre, se limpia y corre otra vez, y el primer Modeler no debe quedar huérfano.
    let vivo = true
    let mod: Modeler | null = null
    primera.current = true
    crearModeler(el, kazeRef.current, null, el).then(m => {
      if (!vivo) { m.destroy(); return }
      mod = m
      setModeler(m)
      cbs.current.alListo?.(m)
    }).catch((e: unknown) => {
      if (vivo) cbs.current.alFallar?.('No se pudo cargar el editor BPMN. Revisa tu conexión y recarga la página. ' + mensajeDe(e))
    })
    return () => {
      vivo = false
      if (mod) { mod.destroy(); mod = null }
      setModeler(null)
    }
  }, [])

  useEffect(() => {
    if (!modeler || xml == null) return undefined
    let vivo = true
    const canvas = modeler.get<Canvas>('canvas')
    const vista = primera.current ? null : canvas.viewbox()
    cbs.current.antesDeImportar?.(modeler, xml)
    modeler.importXML(xml).then(() => {
      if (!vivo) return
      if (vista) canvas.viewbox({ x: vista.x, y: vista.y, width: vista.width, height: vista.height })
      else canvas.zoom('fit-viewport', 'auto')
      primera.current = false
      cbs.current.alImportar?.(modeler, xml)
    }).catch((e: unknown) => {
      if (vivo) cbs.current.alFallar?.(mensajeDe(e))
    })
    return () => { vivo = false }
  }, [modeler, xml, reimportar])

  // role="application": bpmn-js maneja sus propias teclas (E, S, flechas, Ctrl+Z…); un aria-label en un div sin rol no se
  // anuncia (fix round 1 de F5).
  return <div className="lienzo" role="application" ref={cont} tabIndex={0} aria-label={etiqueta ?? 'Diagrama BPMN del proceso'} />
}
