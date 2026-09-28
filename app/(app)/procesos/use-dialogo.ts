'use client'
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react'

/**
 * Plomería común de los `<dialog>` modales de Captura: abrir con `showModal()` —que es lo que da
 * el foco atrapado y el cierre con Esc— y mantener en sincronía el estado de React con el del
 * elemento, en los dos sentidos. F4–F7 traen más diálogos; este es el sitio de esa lógica.
 *
 * `bloqueado` corta el cierre que pide el USUARIO mientras hay una operación en vuelo: sin esto,
 * Esc cierra el diálogo, la operación sigue, y si falla el error se pinta dentro de un diálogo ya
 * `display:none` —el usuario no ve nada—. Cubre la vía de Esc (evento `cancel`); la del botón
 * Cancelar la cubre quien lo pinta, deshabilitándolo. `cerrar()` en cambio es para el código
 * propio (el camino de éxito), y no consulta `bloqueado`.
 */
export function useDialogo(bloqueado = false) {
  const ref = useRef<HTMLDialogElement>(null)
  const [abierto, setAbierto] = useState(false)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (abierto && !d.open) d.showModal()
    if (!abierto && d.open) d.close()
  }, [abierto])

  const abrir = useCallback(() => setAbierto(true), [])
  const cerrar = useCallback(() => setAbierto(false), [])

  return {
    abierto,
    abrir,
    cerrar,
    /** Se derrama en el `<dialog>`: la ref, el cierre con Esc y el candado de `bloqueado`. */
    props: {
      ref,
      onClose: () => setAbierto(false),
      onCancel: (e: SyntheticEvent) => { if (bloqueado) e.preventDefault() },
    },
  }
}
