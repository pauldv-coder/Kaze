'use client'

/* Límite de error del editor de un proceso (Task 4.6c). Va en el segmento [id] y no se deja al de
   (app) para decir qué no se pudo abrir y dar el camino de vuelta a la lista. Atrapa lo que lanza
   page.tsx (al leer en el servidor) y lo que lanza el editor fuera de las pestañas (la cabecera, la
   revisión del diagrama). Lo que revienta DENTRO de una pestaña lo atrapa `LimitePestana`, que deja el
   editor montado y la cola de guardado viva; aquí el editor ya se desmontó, y su cola sigue intentando
   en silencio lo pendiente hasta 2 minutos (lib/captura/guardado.ts, `destruir`).

   Sin el mensaje del error: en producción, el del servidor llega cambiado por uno genérico en inglés, y
   el del cliente puede traer texto técnico (copy del sistema de diseño: «sin culpar ni mostrar texto
   técnico»). `retry` (estable desde Next 16.3; antes `unstable_retry`) vuelve a pedir la página al servidor
   (node_modules/next/dist/docs/app/api-reference/file-conventions/error.md). */
import Link from 'next/link'

export default function ErrorProceso({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return (
    <div className="grid min-h-full place-items-center px-7">
      <div className="max-w-md text-center" role="alert">
        <h2 className="font-display text-lg font-bold">No pudimos abrir este proceso</h2>
        <p className="mt-1.5 text-[12.5px] text-apagado">
          Algo en sus datos no se pudo mostrar. Reintenta; si persiste, avisa al equipo.
        </p>
        <div className="mt-4 flex justify-center gap-2">
          <button onClick={() => retry()}
            className="rounded-md border border-borde px-3 py-2 text-sm font-semibold hover:bg-panel">
            Reintentar
          </button>
          <Link href="/procesos" className="rounded-md px-3 py-2 text-sm font-semibold hover:bg-panel">
            Volver a procesos
          </Link>
        </div>
      </div>
    </div>
  )
}
