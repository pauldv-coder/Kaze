import type * as React from 'react'
import { cx } from './cx'

const GUARDADO = {
  guardado: { cls: 'ok', txt: (d?: string) => 'Guardado' + (d ? ' · ' + d : '') },
  guardando: { cls: 'busy', txt: () => 'Guardando…' },
  cola: { cls: 'cola', txt: (_d?: string, n?: number) => 'Sin conexión · ' + (n ?? 0) + (n === 1 ? ' cambio' : ' cambios') + ' en cola' },
  // El DS decía «No se pudo guardar · reintentando», pero en Kaze el error NO reintenta (solo la cola
  // sin conexión lo hace, y eso es el estado `cola`): se dice el motivo, que pone quien lo usa.
  error: { cls: 'error', txt: (_d?: string, _n?: number, motivo?: string) => 'No se pudo guardar' + (motivo ? ' · ' + motivo : '') },
}

export interface IndicadorGuardadoProps {
  estado?: 'guardado' | 'guardando' | 'cola' | 'error'
  /** Texto relativo: «hace 5 s». */
  hace?: string
  /** Cambios en cola cuando no hay conexión. */
  pendientes?: number
  /** En el estado de error, por qué no se guardó: «No se pudo guardar · <motivo>». */
  motivo?: string
  onDeshacer?: () => void
  onHistorial?: () => void
}

export function IndicadorGuardado({ estado = 'guardado', hace, pendientes, motivo, onDeshacer, onHistorial }: IndicadorGuardadoProps): React.ReactElement {
  const e = GUARDADO[estado] ?? GUARDADO.guardado
  return (
    <div className="kz-save" role="status" aria-live="polite">
      <span className={cx('kz-save__dot', 'kz-save__dot--' + e.cls)} />
      <span className="kz-save__txt">{e.txt(hace, pendientes, motivo)}</span>
      {onDeshacer && <button type="button" className="kz-link" onClick={onDeshacer}>Deshacer</button>}
      {onHistorial && <button type="button" className="kz-link" onClick={onHistorial}>Historial</button>}
    </div>
  )
}
