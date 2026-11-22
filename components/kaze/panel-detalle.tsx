import { Fragment } from 'react'
import type * as React from 'react'
import { EstadoConfirmacion } from './estado'
import { ValorCampo } from './valor-campo'

export interface PanelDetalleProps {
  titulo: string
  codigo?: string
  estado?: 'confirmado' | 'sugerencia' | 'pregunta'
  onCerrar?: () => void
  secciones: Array<{ titulo: string; campos: Array<{ etiqueta: string; valor?: number | string | null; unidad?: string; contenido?: React.ReactNode }> }>
  pie?: React.ReactNode
}

export function PanelDetalle({ titulo, codigo, estado, onCerrar, secciones, pie }: PanelDetalleProps): React.ReactElement {
  return (
    <aside className="kz-panel" aria-label={titulo}>
      <div className="kz-panel__head">
        <div className="kz-panel__meta">
          {codigo && <span className="kz-panel__code">{codigo}</span>}
          {estado && <EstadoConfirmacion estado={estado} />}
        </div>
        <div className="kz-panel__titlerow">
          <h2 className="kz-panel__title">{titulo}</h2>
          {onCerrar && <button type="button" className="kz-icon-btn" aria-label="Cerrar panel" onClick={onCerrar}>×</button>}
        </div>
      </div>
      <div className="kz-panel__body">
        {(secciones || []).map(s => (
          <section key={s.titulo} className="kz-panel__sec">
            <h3 className="kz-label">{s.titulo}</h3>
            <dl className="kz-dl">
              {s.campos.map(f => (
                <Fragment key={f.etiqueta}>
                  <dt>{f.etiqueta}</dt>
                  <dd>{f.contenido !== undefined ? f.contenido : <ValorCampo valor={f.valor} unidad={f.unidad} />}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {pie && <div className="kz-panel__foot">{pie}</div>}
    </aside>
  )
}
