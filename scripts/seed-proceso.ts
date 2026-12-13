import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../lib/database.types'
import { documentoDesdePrototipo } from '../lib/captura/importar'
import semilla from '../reference/captura/ejemplos/semilla.json'

// Verif fijos para que los tests conozcan los códigos (CBM-01-P3GM…). Solo local.
export const VERIF_SEMILLA = { u_marta: 'P3GM', u_diego: 'D7KX', u_rosa: 'R4TN', u_carlos: 'C8WQ', u_laura: 'L5HZ' }

/** Inserta el proceso de ejemplo «Conciliación bancaria mensual» (prefijo CBM) en el proyecto dado.
 *  Idempotente: si ya hay un proceso CBM para ese proyecto, no hace nada. Devuelve true si insertó. */
export async function sembrarProcesoEjemplo(
  db: SupabaseClient<Database, 'kaze'>,
  a3: { id: string; client_id: string },
  autorId: string,
): Promise<boolean> {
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
