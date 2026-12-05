'use client'

/* El diagrama de /aprobar/[token] con zoom (Task 7.6, §6.3 y §6.5). El SVG llega saneado del servidor y se
   muestra SOLO como <img src="data:image/svg+xml;base64,…">: dentro de un <img> el navegador no ejecuta
   scripts ni carga nada externo, y nunca se inserta en el DOM de la página (nada de innerHTML).
   El zoom es CSS: `transform: scale()` desde la esquina, dentro de una caja con desplazamiento (lo escalado
   cuenta para el desplazamiento de la caja, así que se recorre entero). En el prototipo era un solo botón,
   «Ver a tamaño real» / «Ajustar al ancho» (fotografia.js:158 y 208); aquí, «Alejar», «Acercar» (como el
   lienzo del editor) y «Ajustar al ancho». */
import { useState } from 'react'

const PASO = 1.5
const NIVEL_MAX = 4   // 1,5⁴ ≈ 5×

export function DiagramaZoom({ src }: { src: string }) {
  const [nivel, setNivel] = useState(0)
  return (
    <>
      <div className="apr-lienzo">
        {/* Un data URL: next/image no lo optimiza, y lo que se pide aquí es justo un <img> (§6.5). */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="Diagrama del proceso" style={nivel ? { transform: `scale(${PASO ** nivel})` } : undefined} />
      </div>
      <div className="apr-zoom">
        <button type="button" className="kz-icon-btn" aria-label="Alejar" disabled={nivel === 0} onClick={() => setNivel(n => Math.max(0, n - 1))}>−</button>
        <button type="button" className="kz-icon-btn" aria-label="Acercar" disabled={nivel === NIVEL_MAX} onClick={() => setNivel(n => Math.min(NIVEL_MAX, n + 1))}>+</button>
        <button type="button" className="kz-btn kz-btn--sm" disabled={nivel === 0} onClick={() => setNivel(0)}>Ajustar al ancho</button>
      </div>
    </>
  )
}
