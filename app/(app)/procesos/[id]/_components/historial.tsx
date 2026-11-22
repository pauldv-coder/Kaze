'use client'

/* Port de PanelHistorial (reference/captura/prototipo/src/app.jsx:212-225). */
import { relativo } from '@/lib/captura/modelo'

export interface PasoHistorial { etiqueta: string; en: string }

export function PanelHistorial({ pila, onVolverA, onCerrar }: {
  pila: PasoHistorial[]
  onVolverA: (i: number) => void
  onCerrar: () => void
}) {
  return (
    <div className="historial" role="dialog" aria-label="Historial de cambios">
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
