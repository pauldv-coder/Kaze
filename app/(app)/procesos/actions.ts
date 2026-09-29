'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireMiembro } from '@/lib/auth/guards'
import { crearProceso, eliminarProceso, esErrorDeDominio } from '@/lib/data/procesos'

// Una server action es un endpoint POST público: el gate de la página no la protege.
// requireMiembro() (sesión + fila en kaze.profiles) va DENTRO de cada acción.
// Las acciones del editor (F4–F7) se agregan a este mismo archivo.

// Un uuid canónico en minúsculas, como los escribe Postgres. La forma laxa [0-9a-f-]{36} deja
// pasar '-'.repeat(36), que la base rechaza con 22P02: un 500 en vez de un mensaje.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const esObjeto = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object'

/**
 * Lo esperable se DEVUELVE; solo `redirect()` lanza.
 *
 * Dos razones, las dos aprendidas rompiéndolo (y en
 * node_modules/next/dist/docs/01-app/01-getting-started/10-error-handling.md:25):
 *
 * 1. Un error LANZADO por una acción viaja por Flight y en producción React lo sustituye por
 *    «An error occurred in the Server Components render. The specific message is omitted…».
 *    El usuario de kaze.ventosolutions.ca vería un párrafo en inglés sobre Server Components
 *    donde debería leer «El proyecto A3 no es de ese cliente».
 * 2. `redirect()` lanza NEXT_REDIRECT y el reducer de Next RECHAZA la promesa de la acción antes
 *    de navegar: en el camino de ÉXITO el `await` de quien llama siempre rechaza. Por eso el
 *    try/catch va solo alrededor de la llamada a la capa de datos, nunca del `redirect()`, y
 *    quien llama desde el cliente NO envuelve la acción en try/catch: lee este valor de retorno
 *    y deja propagar la excepción de navegación.
 */
export type ErrorAccion = { ok: false; error: string }

export async function crearProcesoAction(input: unknown): Promise<ErrorAccion> {
  const { user, supabase } = await requireMiembro()
  if (!esObjeto(input) || typeof input.clientId !== 'string' || !UUID.test(input.clientId)
      || typeof input.nombre !== 'string'
      || (input.projectId !== null && (typeof input.projectId !== 'string' || !UUID.test(input.projectId)))) {
    return { ok: false, error: 'Datos inválidos' }
  }
  let id: string
  try {
    id = await crearProceso(supabase, user.id, { clientId: input.clientId, projectId: input.projectId, nombre: input.nombre })
  } catch (e) {
    // Sin esto, un fallo de RLS o de FK sale como el genérico y no deja NADA en los logs de Vercel.
    console.error('[procesos] crearProceso falló', e)
    // Solo lo marcado como del dominio («El proyecto A3 no es de ese cliente») se le enseña al
    // usuario. `instanceof Error` NO vale de filtro: PostgrestError también extiende Error, así que
    // bastaría con que supabase-js devolviera instancias para pintar tablas y constraints aquí.
    return { ok: false, error: esErrorDeDominio(e) ? e.message : 'No se pudo crear el proceso' }
  }
  // El destino es /procesos/<id>, no la lista: este revalidatePath es para cuando el usuario
  // vuelva a ella (evacúa también el prefetch cache, que el redirect por sí solo no toca).
  revalidatePath('/procesos')
  redirect(`/procesos/${id}`)          // lanza NEXT_REDIRECT: va FUERA del try
}

export async function eliminarProcesoAction(id: unknown): Promise<ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, error: 'Datos inválidos' }
  try {
    await eliminarProceso(supabase, id)
  } catch (e) {
    console.error('[procesos] eliminarProceso falló', e)
    // 23503 (le entró una solicitud entre el render y el clic) llega marcado como del dominio y con
    // el mensaje ya en español; cualquier otra cosa sale como genérico. Ver el comentario de arriba.
    return { ok: false, error: esErrorDeDominio(e) ? e.message : 'No se pudo eliminar el proceso' }
  }
  revalidatePath('/procesos')          // evacúa el prefetch cache; el redirect solo no basta
  redirect('/procesos')                // lanza NEXT_REDIRECT: va FUERA del try
}
