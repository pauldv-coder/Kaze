'use client'

import { useEffect, useRef, useState } from 'react'
import type * as React from 'react'
import { EstadoProceso } from './estado'
import { EtiquetaVersion } from './etiqueta-version'
import { IconoBPMN } from './icono-bpmn'

export interface VersionSelector { id: string; tipo: 'asis' | 'tobe'; version: number; estado?: 'borrador' | 'revision' | 'aprobado' | 'cambios' }

export interface SelectorVersionProps {
  versiones: VersionSelector[]
  /** id de la versión que se ve. */
  actual: string
  onCambiar?: (id: string) => void
  /** Si está, la última opción crea la versión propuesta (el consumidor confirma antes). */
  onCrear?: () => void
  /** Por defecto «+ Crear To-Be desde el As-Is». */
  crearEtiqueta?: string
}

/* Lista desplegable de versiones: As-Is y To-Be con su estado, y la acción de crear el To-Be. */
export function SelectorVersion({ versiones, actual, onCambiar, onCrear, crearEtiqueta = '+ Crear To-Be desde el As-Is' }: SelectorVersionProps): React.ReactElement {
  const [abierto, setAbierto] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const lista = useRef<HTMLUListElement>(null)
  const act = versiones.find(v => v.id === actual) || versiones[0]
  useEffect(() => {
    if (!abierto) return undefined
    const fuera = (e: PointerEvent) => { if (raiz.current && !(e.target instanceof Node && raiz.current.contains(e.target))) setAbierto(false) }
    document.addEventListener('pointerdown', fuera)
    // Foco en la opción de la versión actual (la única con aria-selected="true"); si no
    // hay ninguna, la primera. Es la misma opción que el prototipo saca de ops.indexOf(actual),
    // leída del DOM para que el efecto dependa solo de abrir/cerrar.
    const els = lista.current ? Array.from(lista.current.querySelectorAll<HTMLLIElement>('[role="option"]')) : []
    const el = els.find(o => o.getAttribute('aria-selected') === 'true') || els[0]
    if (el) el.focus()
    return () => document.removeEventListener('pointerdown', fuera)
  }, [abierto])
  const cerrar = (foco: boolean) => { setAbierto(false); if (foco && boton.current) boton.current.focus() }
  const elegir = (id: string) => { cerrar(true); if (id === '__crear') { if (onCrear) onCrear() } else if (id !== actual && onCambiar) onCambiar(id) }
  const tecla = (e: React.KeyboardEvent<HTMLLIElement>, id: string) => {
    if (!lista.current) return
    const els = Array.from(lista.current.querySelectorAll<HTMLLIElement>('[role="option"]'))
    const i = els.indexOf(e.currentTarget)
    if (e.key === 'ArrowDown') { e.preventDefault(); (els[i + 1] || els[0]).focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (els[i - 1] || els[els.length - 1]).focus() }
    else if (e.key === 'Home') { e.preventDefault(); els[0].focus() }
    else if (e.key === 'End') { e.preventDefault(); els[els.length - 1].focus() }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(id) }
    else if (e.key === 'Escape') { e.preventDefault(); cerrar(true) }
    else if (e.key === 'Tab') cerrar(false)
  }
  return (
    <div className="kz-versel" ref={raiz}>
      <button type="button" ref={boton} className="kz-versel__btn" aria-haspopup="listbox" aria-expanded={abierto} aria-label={'Versión: ' + (act.tipo === 'tobe' ? 'Propuesto · To-Be' : 'Actual · As-Is') + ' v' + act.version}
        onClick={() => setAbierto(!abierto)} onKeyDown={e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAbierto(true) } }}>
        <EtiquetaVersion tipo={act.tipo} version={act.version} />
        <IconoBPMN nombre="abajo" tamano={14} className="kz-versel__chev" />
      </button>
      {abierto && (
        <ul className="kz-versel__menu" role="listbox" aria-label="Versión del proceso" ref={lista}>
          {versiones.map(v => (
            <li key={v.id} role="option" aria-selected={v.id === actual} tabIndex={-1} className="kz-versel__op" onClick={() => elegir(v.id)} onKeyDown={e => tecla(e, v.id)}>
              <EtiquetaVersion tipo={v.tipo} version={v.version} />
              {v.estado && <EstadoProceso estado={v.estado} />}
              <span className="kz-versel__ok" aria-hidden="true">{v.id === actual ? '✓' : ''}</span>
            </li>
          ))}
          {onCrear && <li role="option" aria-selected="false" tabIndex={-1} className="kz-versel__op kz-versel__op--crear" onClick={() => elegir('__crear')} onKeyDown={e => tecla(e, '__crear')}>{crearEtiqueta}</li>}
        </ul>
      )}
    </div>
  )
}
