import type * as React from 'react'
import { cx } from './cx'

export interface BotonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** primario = tinta (acción principal de un formulario); acento = CTA de la pantalla, uno solo: fondo color-marca-cta con texto blanco (4,61:1). */
  variante?: 'primario' | 'secundario' | 'acento' | 'destructivo'
  tamano?: 'md' | 'sm'
}

export function Boton({ variante = 'secundario', tamano = 'md', className, children, ...rest }: BotonProps): React.ReactElement {
  return (
    <button {...rest} className={cx('kz-btn', 'kz-btn--' + variante, tamano === 'sm' && 'kz-btn--sm', className)}>
      {children}
    </button>
  )
}
