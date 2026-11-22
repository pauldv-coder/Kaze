'use client'

import { Fragment, useState } from 'react'
import type * as React from 'react'
import { Boton } from './boton'
import { CampoTexto } from './campo-texto'
import { cx } from './cx'
import { EstadoProceso } from './estado'

export interface PersonaAprobacion {
  nombre: string
  iniciales: string
  /** Cargo y área: «Jefe de tesorería · Tesorería». */
  rol: string
  decision?: 'pendiente' | 'aprobado' | 'vobo' | 'cambios'
  /** Cambia el texto de la decisión. */
  decisionTexto?: string
  fecha?: string
  comentario?: string
  /** Bajo el cargo: correo, código, «registrado a mano». */
  detalle?: React.ReactNode
  /** Debajo: «Enviar correo», «Registrar a mano». */
  acciones?: React.ReactNode
  /** Clave de React si dos personas se llaman igual. */
  clave?: string
}

export interface EtapaAprobacion {
  titulo: string
  estado?: 'espera' | 'activa' | 'completa' | 'cambios'
  /** «Se abre cuando lleguen todos los vistos buenos.» */
  nota?: string
  aprobadores: PersonaAprobacion[]
}

export interface PanelAprobacionProps {
  /** Versión exacta que se aprueba: «As-Is v3». */
  version: string
  /** Qué contiene esa versión: «14 actividades · 2 decisiones». */
  resumen?: string
  estado?: 'borrador' | 'revision' | 'aprobado' | 'cambios'
  /** Por defecto «Aprobación». */
  titulo?: React.ReactNode
  /** Una sola lista, sin etapas. */
  aprobadores?: PersonaAprobacion[]
  /** Visto bueno de las áreas y aprobación final. Reemplaza a aprobadores. */
  etapas?: EtapaAprobacion[]
  onAprobar?: () => void
  onSolicitarCambios?: (comentario: string) => void
  /** Cierra el panel: «Avisar a los informados». */
  pie?: React.ReactNode
}

const DECISION_APROBADOR: Record<NonNullable<PersonaAprobacion['decision']>, { label: string; cls: string; dot?: string }> = {
  pendiente: { label: 'Pendiente', cls: 'kz-chip--neutro', dot: 'borde' },
  aprobado: { label: 'Aprobó', cls: 'kz-chip--bien' },
  vobo: { label: 'Dio su visto bueno', cls: 'kz-chip--bien' },
  cambios: { label: 'Pidió cambios', cls: 'kz-chip--mal' },
}
const ESTADO_ETAPA = { espera: 'En espera', activa: 'En curso', completa: 'Completa', cambios: 'Con cambios' }

export function PanelAprobacion({ version, resumen, estado = 'revision', aprobadores, etapas, titulo = 'Aprobación', onAprobar, onSolicitarCambios, pie }: PanelAprobacionProps): React.ReactElement {
  const [comentario, setComentario] = useState('')
  const [modo, setModo] = useState<'cambios' | null>(null)
  const fila = (a: PersonaAprobacion, i: number): React.ReactElement => {
    const d = DECISION_APROBADOR[a.decision ?? 'pendiente'] ?? DECISION_APROBADOR.pendiente
    return (
      <li key={(a.clave || a.nombre) + '-' + i} className="kz-appr__item">
        <span className="kz-appr__av">{a.iniciales}</span>
        <div className="kz-appr__who">
          <div className="kz-appr__name">{a.nombre}</div>
          <div className="kz-appr__role">{a.rol}{a.fecha ? ' · ' + a.fecha : ''}</div>
          {a.detalle && <div className="kz-appr__det">{a.detalle}</div>}
          {a.comentario && <blockquote className="kz-appr__comment">{a.comentario}</blockquote>}
          {a.acciones && <div className="kz-appr__acc">{a.acciones}</div>}
        </div>
        <span className={cx('kz-chip', d.cls)}><span className={cx('kz-chip__dot', d.dot && 'kz-chip__dot--' + d.dot)} />{a.decisionTexto || d.label}</span>
      </li>
    )
  }
  return (
    <section className="kz-appr">
      <header className="kz-appr__head">
        <div>
          <h3 className="kz-appr__title">{titulo}</h3>
          <div className="kz-appr__ver">{version}{resumen ? ' · ' + resumen : ''}</div>
        </div>
        <EstadoProceso estado={estado} />
      </header>
      {etapas ? etapas.map((et, n) => (
        <div key={n} className={cx('kz-appr__etapa', 'kz-appr__etapa--' + (et.estado || 'activa'))}>
          <div className="kz-appr__etapa-cab">
            <span className="kz-appr__etapa-n">{n + 1}</span>
            <span className="kz-appr__etapa-t">{et.titulo}</span>
            <span className="kz-appr__etapa-e">{ESTADO_ETAPA[et.estado || 'activa']}</span>
          </div>
          {et.nota && <p className="kz-appr__etapa-nota">{et.nota}</p>}
          <ul className="kz-appr__list">{(et.aprobadores || []).map(fila)}</ul>
        </div>
      )) : <ul className="kz-appr__list">{(aprobadores || []).map(fila)}</ul>}
      {(onAprobar || onSolicitarCambios) && (
        <div className="kz-appr__act">
          {modo === 'cambios' ? (
            <Fragment>
              <CampoTexto como="textarea" etiqueta="Qué hay que cambiar" rows={3} value={comentario} onChange={e => setComentario(e.target.value)} ayuda="Obligatorio. El analista lo recibe como pregunta abierta." />
              <div className="kz-row">
                <Boton variante="primario" disabled={!comentario.trim()} onClick={() => onSolicitarCambios && onSolicitarCambios(comentario)}>Enviar cambios</Boton>
                <Boton onClick={() => setModo(null)}>Cancelar</Boton>
              </div>
            </Fragment>
          ) : (
            <div className="kz-row">
              <Boton variante="primario" onClick={onAprobar}>Aprobar {version}</Boton>
              <Boton onClick={() => setModo('cambios')}>Solicitar cambios</Boton>
            </div>
          )}
        </div>
      )}
      {pie && <div className="kz-appr__pie">{pie}</div>}
    </section>
  )
}
