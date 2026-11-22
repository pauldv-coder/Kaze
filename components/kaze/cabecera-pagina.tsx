import type * as React from 'react'

export interface CabeceraPaginaProps {
  titulo: React.ReactNode
  subtitulo?: React.ReactNode
  /** Arriba a la izquierda. */
  migas?: React.ReactNode
  /** Arriba a la derecha, a la altura de las migas: EstadoProceso con destacado. */
  estado?: React.ReactNode
  /** Junto al título: guardado, BotonIcono, SelectorVersion y el CTA al final. */
  acciones?: React.ReactNode
  /** Pestañas de vista. */
  children?: React.ReactNode
}

export function CabeceraPagina({ titulo, subtitulo, migas, estado, acciones, children }: CabeceraPaginaProps): React.ReactElement {
  return (
    <header className="kz-head">
      {(migas || estado) && (
        <div className="kz-head__top">
          <div className="kz-head__crumbs">{migas}</div>
          {estado && <div className="kz-head__estado">{estado}</div>}
        </div>
      )}
      <div className="kz-head__row">
        <div className="kz-head__txt">
          <h1 className="kz-head__title">{titulo}</h1>
          {subtitulo && <p className="kz-head__sub">{subtitulo}</p>}
        </div>
        {acciones && <div className="kz-head__actions">{acciones}</div>}
      </div>
      {children}
    </header>
  )
}
