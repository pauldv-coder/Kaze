import type * as React from 'react'

export interface ValorCampoProps {
  /** Número (0 incluido), texto, 'desconocido', 'na', o null/undefined (vacío). */
  valor?: number | string | null
  unidad?: string
  estado?: 'valor' | 'desconocido' | 'na' | 'vacio'
}

export function ValorCampo({ valor, unidad, estado }: ValorCampoProps): React.ReactElement {
  // estado explícito gana; si no, se deduce: undefined/null = vacío, 'desconocido', 'na'.
  const s = estado ?? (valor === 'desconocido' ? 'desconocido' : valor === 'na' ? 'na' : valor == null || valor === '' ? 'vacio' : 'valor')
  if (s === 'desconocido') return <span className="kz-valor kz-valor--desconocido" title="Desconocido: aún no se sabe">?<span className="kz-sr"> Desconocido</span></span>
  if (s === 'na') return <span className="kz-valor kz-valor--na" title="No aplica">N/A</span>
  if (s === 'vacio') return <span className="kz-valor kz-valor--vacio" title="Sin respuesta">—</span>
  const n = typeof valor === 'number' ? valor.toLocaleString('es-CO') : valor
  return (
    <span className="kz-valor kz-valor--num">
      {n}{unidad && <span className="kz-valor__u">{unidad}</span>}
    </span>
  )
}
