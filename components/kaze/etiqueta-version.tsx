import type * as React from 'react'
import { cx } from './cx'

export interface EtiquetaVersionProps { tipo?: 'asis' | 'tobe'; version?: number }

export function EtiquetaVersion({ tipo = 'asis', version }: EtiquetaVersionProps): React.ReactElement {
  const tobe = tipo === 'tobe'
  return (
    <span className={cx('kz-version', tobe ? 'kz-version--tobe' : 'kz-version--asis')}>
      {tobe ? 'Propuesto · To-Be' : 'Actual · As-Is'}
      {version != null && <span className="kz-version__n">v{version}</span>}
    </span>
  )
}
