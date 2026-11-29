'use client'

import { useRef, useState } from 'react'
import type * as React from 'react'
import { TOPES } from '@/lib/captura/documento'

export interface NombreEnLineaProps {
  valor: string
  onGuardar: (valor: string) => void
  onCancelar: () => void
  className?: string
  etiqueta: string
}

/* Nombre editable en su sitio: Enter guarda, Esc cancela, salir del campo guarda.
   Lo comparten TarjetaActividad y ColumnaFase (módulo interno: no se reexporta). */
export function NombreEnLinea({ valor, onGuardar, onCancelar, className, etiqueta }: NombreEnLineaProps): React.ReactElement {
  const [t, setT] = useState(valor || '')
  const cancelado = useRef(false)
  const guardar = () => {
    if (cancelado.current) return
    const v = t.trim()
    if (v && v !== valor) onGuardar(v); else onCancelar()
  }
  return (
    <input className={className} value={t} autoFocus aria-label={etiqueta} maxLength={TOPES.texto}
      onFocus={e => e.target.select()} onChange={e => setT(e.target.value)} onBlur={guardar}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); guardar() }
        else if (e.key === 'Escape') { e.preventDefault(); cancelado.current = true; onCancelar() }
      }} />
  )
}
