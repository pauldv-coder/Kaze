import type * as React from 'react'
import { cx } from './cx'

const CONFIRMACION: Record<string, { glifo: string; label: string }> = {
  confirmado: { glifo: '✓', label: 'Confirmado' },
  sugerencia: { glifo: 'IA', label: 'Sugerencia' },
  pregunta: { glifo: '?', label: 'Pregunta abierta' },
  revisar: { glifo: '!', label: 'Revisar' },
}

export interface EstadoConfirmacionProps {
  /** 'confirmado' | 'sugerencia' | 'pregunta' | 'revisar'; acepta el string del modelo (otro valor se pinta como confirmado). */
  estado?: string
  /** Solo el glifo, con el nombre del estado para lectores de pantalla. */
  compacto?: boolean
  /** Fuente de la información (entrevista, documento…), va en el title. */
  fuente?: string
}

export function EstadoConfirmacion({ estado = 'confirmado', compacto = false, fuente }: EstadoConfirmacionProps): React.ReactElement {
  const e = CONFIRMACION[estado] ?? CONFIRMACION.confirmado
  return (
    <span className={cx('kz-conf', 'kz-conf--' + estado, compacto && 'kz-conf--compacto')}
      title={fuente ? e.label + ' · ' + fuente : e.label}>
      <span className="kz-conf__glifo" aria-hidden="true">{e.glifo}</span>
      {compacto ? <span className="kz-sr">{e.label}</span> : e.label}
    </span>
  )
}

interface EstadoProcesoVista { label: string; cls: string; dot?: string }

const ESTADOS_PROCESO: Record<'borrador' | 'revision' | 'aprobado' | 'cambios', EstadoProcesoVista> = {
  borrador: { label: 'Borrador', cls: 'kz-chip--neutro', dot: 'borde' },
  revision: { label: 'En revisión', cls: 'kz-chip--alerta' },
  aprobado: { label: 'Aprobado', cls: 'kz-chip--bien' },
  cambios: { label: 'Cambios solicitados', cls: 'kz-chip--mal' },
}

export interface EstadoProcesoProps {
  estado?: 'borrador' | 'revision' | 'aprobado' | 'cambios'
  /** Forma de la cabecera: rótulo «Estado» y píldora. Una vez por pantalla, arriba a la derecha. */
  destacado?: boolean
}

export function EstadoProceso({ estado = 'borrador', destacado }: EstadoProcesoProps): React.ReactElement {
  const e = ESTADOS_PROCESO[estado] ?? ESTADOS_PROCESO.borrador
  const chip = (
    <span className={cx('kz-chip', e.cls, destacado && 'kz-chip--estado')}>
      <span className={cx('kz-chip__dot', e.dot && 'kz-chip__dot--' + e.dot)} />
      {e.label}
    </span>
  )
  if (!destacado) return chip
  // En la cabecera: con rótulo y en forma de píldora, para que no se confunda con un botón.
  return <span className="kz-estado"><span className="kz-estado__rot">Estado</span>{chip}</span>
}
