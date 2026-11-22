import type * as React from 'react'
import { cx } from './cx'
import { IconoBPMN, type NombreIconoBPMN } from './icono-bpmn'

export interface BotonIconoProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icono: NombreIconoBPMN
  /** La palabra: nombre accesible y texto que aparece al pasar el mouse o con el foco. */
  etiqueta: string
  /** Atajo de teclado que se muestra junto a la palabra: «Ctrl+Z». */
  atajo?: string
}

/* Botón de solo ícono: la palabra aparece al pasar el mouse o al llegar con el teclado. */
export function BotonIcono({ icono, etiqueta, atajo, className, ...rest }: BotonIconoProps): React.ReactElement {
  const texto = etiqueta + (atajo ? ' · ' + atajo : '')
  return (
    <button type="button" {...rest} className={cx('kz-ibtn', className)} aria-label={etiqueta + (atajo ? ' (' + atajo + ')' : '')} data-tip={texto}>
      <IconoBPMN nombre={icono} tamano={18} />
    </button>
  )
}
