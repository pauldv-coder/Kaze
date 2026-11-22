import type * as React from 'react'
import { cx } from './cx'

export interface CampoTextoProps extends React.InputHTMLAttributes<HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement> {
  etiqueta?: string
  ayuda?: string
  error?: string
  como?: 'input' | 'select' | 'textarea'
  opciones?: Array<string | { valor: string; etiqueta: string }>
  rows?: number
}

export function CampoTexto({ etiqueta, ayuda, error, como = 'input', opciones, id, className, ...rest }: CampoTextoProps): React.ReactElement {
  const fid = id || (etiqueta ? 'kz-' + String(etiqueta).toLowerCase().replace(/[^a-z0-9]+/g, '-') : undefined)
  const control = como === 'select'
    ? <select id={fid} className="kz-input" aria-invalid={error ? true : undefined} {...rest}>
        {(opciones || []).map(o => {
          const valor = typeof o === 'string' ? o : o.valor
          const texto = typeof o === 'string' ? o : o.etiqueta
          return <option key={valor} value={valor}>{texto}</option>
        })}
      </select>
    : como === 'textarea'
      ? <textarea id={fid} className="kz-input kz-input--area" aria-invalid={error ? true : undefined} {...rest} />
      : <input id={fid} className="kz-input" aria-invalid={error ? true : undefined} {...rest} />
  return (
    <div className={cx('kz-field', className)}>
      {etiqueta && <label className="kz-field__label" htmlFor={fid}>{etiqueta}</label>}
      {control}
      {error ? <p className="kz-field__error">{error}</p> : ayuda ? <p className="kz-field__help">{ayuda}</p> : null}
    </div>
  )
}
