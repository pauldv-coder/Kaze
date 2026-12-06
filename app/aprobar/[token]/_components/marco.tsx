/* El marco de /aprobar/[token] (Task 7.6): la cabecera «Kaze · Solicitud de …» (fotografia.js:148) y el <main>, con
   los estilos de la página. Sin estado ni directiva: lo usan la página (servidor) y su error.tsx (cliente, fix
   round 1), que así se ve igual que la página aunque la página no haya llegado a pintarse. */
import type { ReactNode } from 'react'
import '../../../(app)/procesos/captura.css'
import '@/components/kaze/kaze.css'
import '../aprobar.css'

/** `solo`: una sola columna, para el formulario del código y los mensajes de estado. */
export function Marco({ titulo, solo, children }: { titulo: string; solo?: boolean; children: ReactNode }) {
  return (
    <div className="captura aprobar">
      <header className="apr-barra">
        <div className="apr-barra__in">
          <span className="apr-marca">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="4" /></svg>
            Kaze
          </span>
          <span className="apr-barra__t">{titulo}</span>
        </div>
      </header>
      <main className={solo ? 'apr-marco apr-marco--solo' : 'apr-marco'}>{children}</main>
    </div>
  )
}
