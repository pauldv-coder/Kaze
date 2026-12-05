'use client'

/* «Enviar correo»: el correo del equipo, Gmail u Outlook en la web, o copiarlo. Port de `MenuCorreo`
   (reference/captura/prototipo/src/aprobar.jsx:44-73), con los cambios de la Task 7.2 (spec §6.8):
   - Sin el marcador «preparado» (`onPreparado`): el prototipo lo escribía en el documento; aquí la solicitud vive en
     el servidor y el correo no deja rastro.
   - Sin fotografía que adjuntar: el aviso de «Copiar el correo» lo da quien usa el menú (`copiado`), porque el de los
     informados sí lleva el Word adjunto.
   - Sin `role="menu"`/`menuitem`: prometen la navegación con flechas de un menú, que el prototipo no tiene. Son
     enlaces y un botón en un `details`, que se recorren con Tab.
   - Esc lo cierra (además del clic fuera, como en el prototipo) y, al cerrarlo desde dentro (Esc, un enlace o
     copiar), el foco vuelve a «Enviar correo»: lo que tenía el foco queda oculto y caía al body.
   - `nombre`: el nombre accesible, si la etiqueta sola no dice a quién va (fix round 1 de la 7.2–7.4, C-m2: con varias
     personas pendientes, cada una tenía su «Enviar correo» sin distinguir). */
import { useEffect, useRef } from 'react'
import { IconoBPMN } from '@/components/kaze'
import { enlacesCorreo, textoCorreo, type Correo } from '@/lib/captura/aprobacion'
import { copiarTexto } from './descargar'

/** El aviso del prototipo cuando el portapapeles no deja copiar. */
const NO_SE_COPIO = 'No se pudo copiar. Abre el correo con una de las otras opciones.'

export function MenuCorreo({ correo, etiqueta = 'Enviar correo', nombre, copiado, avisar }: {
  correo: Correo; etiqueta?: string
  /** El nombre accesible de «Enviar correo» («Enviar correo a Marta Ríos»); sin él, la etiqueta. */
  nombre?: string
  /** El aviso tras copiarlo. */
  copiado: string
  avisar: (texto: string) => void
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  const l = enlacesCorreo(correo)
  /** Lo cierra; `conFoco`: el foco estaba dentro (queda oculto) y vuelve a «Enviar correo». */
  const cerrar = (conFoco: boolean) => {
    const d = ref.current
    if (!d || !d.open) return
    d.open = false
    if (conFoco) d.querySelector('summary')?.focus()
  }
  const copiar = async () => {
    const ok = await copiarTexto(textoCorreo(correo))
    cerrar(true)
    avisar(ok ? copiado : NO_SE_COPIO)
  }
  useEffect(() => {
    const fuera = (e: PointerEvent) => { if (ref.current?.open && e.target instanceof Node && !ref.current.contains(e.target)) cerrar(false) }
    document.addEventListener('pointerdown', fuera)
    return () => document.removeEventListener('pointerdown', fuera)
  }, [])
  return (
    <details className="mcorreo" ref={ref} onKeyDown={e => { if (e.key === 'Escape' && ref.current?.open) { e.preventDefault(); cerrar(true) } }}>
      <summary className="kz-btn kz-btn--sm mcorreo__btn" aria-label={nombre}>{etiqueta}<span className="mcorreo__car" aria-hidden="true"><IconoBPMN nombre="abajo" tamano={14} /></span></summary>
      <div className="mcorreo__menu">
        <a href={l.mailto} target="_blank" rel="noopener" onClick={() => cerrar(true)}>Abrir en mi correo</a>
        <a href={l.gmail} target="_blank" rel="noopener" onClick={() => cerrar(true)}>Abrir en Gmail</a>
        <a href={l.outlook} target="_blank" rel="noopener" onClick={() => cerrar(true)}>Abrir en Outlook</a>
        <button type="button" onClick={() => { void copiar() }}>Copiar el correo</button>
      </div>
    </details>
  )
}
