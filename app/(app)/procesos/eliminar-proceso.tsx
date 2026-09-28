'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { eliminarProcesoAction } from './actions'

/* Confirmación de borrado de una fila de la lista.
   Mecanismo: <dialog> nativo con showModal(), el mismo patrón que nuevo-proceso.tsx.
   El `Confirmar` del prototipo (ui.jsx:109) es un <div role="alertdialog"> suelto, sin foco
   atrapado ni cierre con Esc; el <dialog> nativo da las dos cosas de balde.
   role="alertdialog" (no "dialog"): es una confirmación destructiva, y de paso no se confunde
   con el diálogo de «Nuevo proceso».
   «Cancelar» va PRIMERO en el DOM a propósito: showModal() pone el foco en el primer elemento
   enfocable, así que el destructivo nunca es el foco por defecto (el autoFocus lo refuerza). */
export function EliminarProceso({ id, nombre }: { id: string; nombre: string }) {
  const [abierto, setAbierto] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [borrando, iniciar] = useTransition()
  const dialogo = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (abierto && !d.open) d.showModal()
    if (!abierto && d.open) d.close()
  }, [abierto])

  const confirmar = () => {
    if (borrando) return
    setError(null)
    iniciar(async () => {
      try {
        // Termina en redirect('/procesos') tras revalidatePath: no navegamos nosotros.
        // Si vuelve, es que falló antes (p. ej. 23503: le entró una solicitud entre medias).
        await eliminarProcesoAction(id)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo eliminar el proceso')
      }
    })
  }

  return (
    <>
      <button type="button" onClick={() => { setError(null); setAbierto(true) }}
        className="text-[12.5px] font-semibold text-apagado underline-offset-2 hover:text-estado-mal hover:underline">
        Eliminar
      </button>

      {/* m-auto explícito: el preflight de Tailwind v4 borra el margin:auto con que el
          navegador centra un diálogo modal (misma nota que en nuevo-proceso.tsx). */}
      <dialog ref={dialogo} role="alertdialog" onClose={() => setAbierto(false)}
        aria-labelledby={`borrar-${id}`}
        className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-borde bg-white p-0 text-tinta backdrop:bg-tinta/40">
        <div className="flex flex-col gap-4 p-5">
          <p id={`borrar-${id}`} className="text-sm">
            ¿Eliminar «{nombre}»? No se puede deshacer.
          </p>

          {error && <p className="text-xs text-estado-mal">{error}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" autoFocus onClick={() => setAbierto(false)}
              className="rounded-md border border-borde px-4 py-2 text-sm font-semibold">
              Cancelar
            </button>
            <button type="button" onClick={confirmar} disabled={borrando}
              className="rounded-md bg-estado-mal px-4 py-2 text-sm font-semibold text-white hover:bg-estado-mal/90 disabled:cursor-not-allowed disabled:opacity-45">
              {borrando ? 'Eliminando…' : 'Eliminar'}
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}
