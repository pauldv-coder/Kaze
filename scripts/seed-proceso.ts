import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../lib/database.types'
import { documentoDesdePrototipo } from '../lib/captura/importar'
import semilla from '../reference/captura/ejemplos/semilla.json'

// Verif fijos para que los tests conozcan los códigos (CBM-01-P3GM…). Solo local.
export const VERIF_SEMILLA = { u_marta: 'P3GM', u_diego: 'D7KX', u_rosa: 'R4TN', u_carlos: 'C8WQ', u_laura: 'L5HZ' }

/** ¿La URL de Supabase es de esta máquina? Solo `127.0.0.1`, `localhost` y `[::1]` (el host exacto, no un sufijo). */
export function esUrlLocal(url: string | undefined): boolean {
  try {
    const h = new URL(url ?? '').hostname.toLowerCase()
    return h === '127.0.0.1' || h === 'localhost' || h === '[::1]'
  } catch { return false }
}

/** Inserta el proceso de ejemplo «Conciliación bancaria mensual» (prefijo CBM) en el proyecto dado.
 *  Idempotente: si ya hay un proceso CBM para ese proyecto, no hace nada. Devuelve true si insertó. */
export async function sembrarProcesoEjemplo(
  db: SupabaseClient<Database, 'kaze'>,
  a3: { id: string; client_id: string },
  autorId: string,
  url: string | undefined,
): Promise<boolean> {
  // Los códigos de verificación del ejemplo son fijos y están documentados: contra un proyecto alojado serían claves públicas.
  if (!esUrlLocal(url)) throw new Error('sembrarProcesoEjemplo: solo local (la URL de Supabase no es 127.0.0.1/localhost/[::1])')
  const { data: previos, error: lErr } = await db.from('procesos').select('id').eq('project_id', a3.id).eq('prefijo', 'CBM').limit(1)
  if (lErr) throw lErr
  if (previos.length > 0) return false
  const { error } = await db.from('procesos').insert({
    client_id: a3.client_id, project_id: a3.id, prefijo: 'CBM',
    documento: documentoDesdePrototipo(semilla as never, VERIF_SEMILLA) as never,
    created_by: autorId, updated_by: autorId,
  })
  if (error) throw error
  return true
}
