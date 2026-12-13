'use client'

/* El error de /aprobar/[token] (fix round 1 de la 7.6). Sin él, un fallo del servidor (la base caída, por ejemplo)
   caía en app/global-error.tsx, cuyo texto («avisa al equipo») es para el equipo de Kaze, no para quien aprueba
   desde un enlace. Aquí, con la cabecera de la página: que reintente o que avise a quien le envió el enlace.
   «Reintentar» vuelve a pedir la página al servidor (retry, estable desde Next 16.3; antes unstable_retry): reset() la
   repintaría con lo mismo.
   No muestra el error: en producción Next solo deja un identificador (digest), que no le dice nada a quien aprueba. */
import { Marco } from './_components/marco'

export default function AprobarError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <Marco titulo="Solicitud de aprobación" solo>
      <div className="apr-estado" role="alert">
        <p><b>No se pudo cargar esta solicitud.</b></p>
        <p>Vuelve a intentarlo en unos minutos. Si sigue sin cargar, avisa a quien te envió el enlace.</p>
        <button type="button" className="kz-btn" onClick={() => retry()}>Reintentar</button>
      </div>
    </Marco>
  )
}
