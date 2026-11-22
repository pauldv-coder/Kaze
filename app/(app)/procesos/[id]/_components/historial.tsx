'use client'

/* Port de PanelHistorial (reference/captura/prototipo/src/app.jsx:212-225). Añadido para que el
   `role="dialog"` se maneje con teclado: recibe el foco al abrirse, Esc lo cierra y, al cerrarse (también
   tras «Volver a antes»), el foco vuelve a donde estaba (el ícono de Historial) en vez de caer al body. */
import { useEffect, useRef } from 'react'
import { relativo } from '@/lib/captura/modelo'

export interface PasoHistorial { etiqueta: string; en: string }

export function PanelHistorial({ pila, onVolverA, onCerrar }: {
  pila: PasoHistorial[]
  onVolverA: (i: number) => void
  onCerrar: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement
    ref.current?.focus()
    return () => {
      // Al desmontar, el panel ya no está: si el foco estaba dentro, cayó al body. Si el usuario lo
      // llevó a otro sitio (p. ej. clic en el ícono, que lo cierra), se respeta.
      const activo = document.activeElement
      if (prev instanceof HTMLElement && (activo === null || activo === document.body)) prev.focus()
    }
  }, [])
  return (
    <div className="historial" role="dialog" aria-label="Historial de cambios" tabIndex={-1} ref={ref}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onCerrar() } }}>
      <div className="historial__cab"><b>Cambios de esta sesión</b><button type="button" className="kz-icon-btn" aria-label="Cerrar historial" onClick={onCerrar}>×</button></div>
      {pila.length === 0 ? <p className="vacio">Aún no hay cambios.</p> : (
        <ol className="historial__l">{pila.map((_e, i) => i).reverse().slice(0, 30).map(i => (
          <li key={i}><span>{pila[i].etiqueta}</span><span className="historial__t">{relativo(pila[i].en)}</span><button type="button" className="kz-link" onClick={() => onVolverA(i)}>Volver a antes</button></li>
        ))}</ol>
      )}
      <p className="nota">Ctrl+Z deshace y Ctrl+Y rehace fuera de los campos de texto.</p>
    </div>
  )
}
