// Helpers de integración del Editor A3. No es *.test.ts: Vitest no lo corre solo.
import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'

// Mismo tipo que usan lib/data/*.ts (`SupabaseClient<Database>`) y mismo patrón de cliente que
// tests/data/rls-no-miembro.test.ts: así el cliente de prueba se puede pasar a lib/data/a3/*.
export type DB = SupabaseClient<Database>

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

export const admin: DB = createClient<Database>(URL, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  db: { schema: 'kaze' }, auth: { persistSession: false },
})

export function anonimo(): DB {
  return createClient<Database>(URL, ANON, { db: { schema: 'kaze' }, auth: { persistSession: false } })
}

// Credenciales de la demo LOCAL (AGENTS.md). Nunca contra producción.
export async function sesion(email: 'carmen@cota.test' | 'ajeno@cota.test'): Promise<DB> {
  const db: DB = createClient<Database>(URL, ANON, { db: { schema: 'kaze' }, auth: { persistSession: false } })
  const { error } = await db.auth.signInWithPassword({ email, password: 'cota-demo-2026' })
  if (error) throw error
  return db
}

let n = 0
/** Proyecto propio del test. Borrarlo en `finally`: la cascada se lleva pasos, acciones, KPIs, reuniones… */
export async function proyectoDePrueba(avance = 0) {
  const code = `T-A3-${Date.now()}-${++n}`
  const { data, error } = await admin.from('projects')
    .insert({ code, titulo: 'Proyecto de prueba del Editor A3', avance_pasos: avance })
    .select('id').single()
  if (error) throw error
  return {
    id: data.id,
    code,
    borrar: async () => {
      const { error: e } = await admin.from('projects').delete().eq('id', data.id)
      if (e) throw e
    },
  }
}

export async function filaPaso(projectId: string, paso: number) {
  const { data, error } = await admin.from('a3_pasos').select('estado, rev, ultimo_guardado')
    .eq('project_id', projectId).eq('paso', paso).maybeSingle()
  if (error) throw error
  return data
}

export async function contenidoA3(projectId: string) {
  const { data, error } = await admin.from('projects').select('a3_content').eq('id', projectId).single()
  if (error) throw error
  return data.a3_content
}

export async function accionesPlan(projectId: string) {
  const { data, error } = await admin.from('actions')
    .select('id, code, titulo, contramedida, estado')
    .eq('project_id', projectId).not('contramedida', 'is', null).order('contramedida')
  if (error) throw error
  return data
}

export function guardar(db: DB, projectId: string, paso: number, contenido: Json, rev: number,
  guardadoId: string = crypto.randomUUID(), tieneContenido = true,
  justificacion?: { motivo?: string; autorizo?: string }) {
  return db.rpc('a3_guardar_paso', {
    p_project_id: projectId, p_paso: paso, p_contenido: contenido,
    p_rev_esperado: rev, p_guardado_id: guardadoId, p_tiene_contenido: tieneContenido,
    p_motivo: justificacion?.motivo, p_autorizo: justificacion?.autorizo,
  })
}

export function marcar(db: DB, projectId: string, paso: number, completo: boolean) {
  return db.rpc('a3_marcar_paso', { p_project_id: projectId, p_paso: paso, p_completo: completo })
}
