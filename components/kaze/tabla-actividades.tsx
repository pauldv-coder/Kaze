import type * as React from 'react'
import { cx } from './cx'
import { EstadoConfirmacion } from './estado'
import { ValorCampo } from './valor-campo'

export interface Actividad {
  /** Clave interna estable: nunca cambia; úsala para referencias. */
  clave?: string
  /** Número visible según la secuencia («ACT-04»); null si no tiene fase. */
  codigo?: string | null
  /** Obsoleto: se muestra si no hay codigo. */
  id?: string
  nombre: string
  fase?: string | null
  responsable?: string | null
  entregable?: string | null
  entregableEstado?: 'desconocido' | 'na'
  proceso?: number | 'desconocido' | 'na' | null
  espera?: number | 'desconocido' | 'na' | null
  unidad?: string
  estado?: 'confirmado' | 'sugerencia' | 'pregunta'
}

export interface TablaActividadesProps { filas: Actividad[]; seleccionada?: string; onSeleccionar?: (clave: string) => void }

export function TablaActividades({ filas, seleccionada, onSeleccionar }: TablaActividadesProps): React.ReactElement {
  const cols = ['N.º', 'Actividad', 'Fase', 'Responsable', 'Entregable', 'Proceso', 'Espera', 'Estado']
  return (
    <div className="kz-grid-wrap">
      <table className="kz-grid">
        <thead><tr>{cols.map(c => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>
          {(filas || []).map(f => {
            // Sin clave ni id la fila no tiene identidad: como en el prototipo, queda sin key
            // estable y no se puede seleccionar.
            const k = f.clave ?? f.id
            const cod = f.codigo !== undefined ? f.codigo : f.id
            return (
              <tr key={k}
                className={cx(f.estado === 'sugerencia' && 'kz-grid__row--ia', k === seleccionada && 'kz-grid__row--sel')}
                onClick={onSeleccionar ? () => { if (k != null) onSeleccionar(k) } : undefined}
                aria-selected={k === seleccionada || undefined}>
                <td className="kz-grid__id">{cod == null ? '—' : cod}</td>
                <td className="kz-grid__name">{f.nombre}</td>
                <td>{f.fase ? f.fase : <span className="kz-grid__none">Sin fase</span>}</td>
                <td>{f.responsable ? f.responsable : <ValorCampo valor="desconocido" />}</td>
                <td>{f.entregable ? f.entregable : <ValorCampo valor={f.entregableEstado || 'desconocido'} />}</td>
                <td className="kz-grid__num"><ValorCampo valor={f.proceso} unidad={f.unidad} /></td>
                <td className="kz-grid__num"><ValorCampo valor={f.espera} unidad={f.unidad} /></td>
                <td><EstadoConfirmacion estado={f.estado} compacto /></td>
              </tr>
            )
          })}
          <tr className="kz-grid__new"><td className="kz-grid__id">+</td><td colSpan={7}>Escribe una actividad, pega una lista o convierte notas de la entrevista…</td></tr>
        </tbody>
      </table>
    </div>
  )
}
