import type * as React from 'react'
import { cx } from './cx'

const GUARDADO = {
  guardado: { cls: 'ok', txt: (d?: string) => 'Guardado' + (d ? ' · ' + d : '') },
  guardando: { cls: 'busy', txt: () => 'Guardando…' },
  cola: { cls: 'cola', txt: (_d?: string, n?: number) => 'Sin conexión · ' + (n ?? 0) + (n === 1 ? ' cambio' : ' cambios') + ' en cola' },
  error: { cls: 'error', txt: () => 'No se pudo guardar · reintentando' },
}

export interface IndicadorGuardadoProps {
  estado?: 'guardado' | 'guardando' | 'cola' | 'error'
  /** Texto relativo: «hace 5 s». */
  hace?: string
  /** Cambios en cola cuando no hay conexión. */
  pendientes?: number
  onDeshacer?: () => void
  onHistorial?: () => void
}

export function IndicadorGuardado({ estado = 'guardado', hace, pendientes, onDeshacer, onHistorial }: IndicadorGuardadoProps): React.ReactElement {
  const e = GUARDADO[estado] ?? GUARDADO.guardado
  return (
    <div className="kz-save" role="status" aria-live="polite">
      <span className={cx('kz-save__dot', 'kz-save__dot--' + e.cls)} />
      <span className="kz-save__txt">{e.txt(hace, pendientes)}</span>
      {onDeshacer && <button type="button" className="kz-link" onClick={onDeshacer}>Deshacer</button>}
      {onHistorial && <button type="button" className="kz-link" onClick={onHistorial}>Historial</button>}
    </div>
  )
}
