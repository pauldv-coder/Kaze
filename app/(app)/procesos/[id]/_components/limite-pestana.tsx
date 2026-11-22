'use client'

/* Límite de error de la pestaña abierta del editor (Task 4.6c). Si algo revienta al pintar una pestaña,
   en su lugar sale un aviso y el resto del editor sigue montado: la cabecera con el indicador de
   guardado, Deshacer y las otras pestañas, y sobre todo la cola de guardado (vive en `Editor`, fuera
   de este límite), que sigue mandando lo pendiente. El editor le pone `key` por pestaña y versión: al
   cambiar de una a otra, el límite empieza limpio.

   `unstable_catchError` (Next 16.2, node_modules/next/dist/docs/01-app/03-api-reference/04-functions/
   catchError.md) y no una clase de React: deja pasar `redirect()`/`notFound()`, que lanzan por dentro.
   «Reintentar» usa `reset` y no `unstable_retry`: lo que se pinta sale del estado del editor, no del
   servidor, así que volver a pedir la página no cambiaría nada. */
import { unstable_catchError, type ErrorInfo } from 'next/error'
import { Boton } from '@/components/kaze'
import { Aviso } from './ui'

function PestanaCaida({ titulo }: { titulo: string }, { reset }: ErrorInfo) {
  return (
    <Aviso tono="alerta" acciones={<Boton tamano="sm" onClick={() => reset()}>Reintentar</Boton>}>
      No pudimos mostrar {titulo}. Lo que cambiaste se sigue guardando: prueba otra pestaña o reintenta; si persiste, recarga la
      página o avisa al equipo.
    </Aviso>
  )
}

export const LimitePestana = unstable_catchError(PestanaCaida)
