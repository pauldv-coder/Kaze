import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

export type DB = SupabaseClient<Database>
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const opciones = { db: { schema: 'kaze' as const }, auth: { persistSession: false, autoRefreshToken: false } }
export const adminDb = (): DB => createClient<Database>(URL, process.env.SUPABASE_SERVICE_ROLE_KEY!, opciones)
export const anonDb = (): DB => createClient<Database>(URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, opciones)
export async function sesionDe(email: string): Promise<{ db: DB; userId: string }> {
  const db = anonDb()
  const { data, error } = await db.auth.signInWithPassword({ email, password: 'cota-demo-2026' })
  if (error) throw error
  return { db, userId: data.user.id }
}
export const VERIF = { u_marta: 'P3GM', u_diego: 'D7KX', u_rosa: 'R4TN', u_carlos: 'C8WQ', u_laura: 'L5HZ' }
export function docSemilla() {
  const p = JSON.parse(readFileSync(path.resolve(__dirname, '../../reference/captura/ejemplos/semilla.json'), 'utf8'))
  return documentoDesdePrototipo(p, VERIF)
}
export async function clienteAndrade(db: DB) {
  const { data, error } = await db.from('clients').select('id').eq('nombre', 'Despacho Andrade & Vega').single()
  if (error) throw error
  return data.id
}
const creados: string[] = []
/** Inserta un proceso de prueba con el cliente de servicio. Se borra en limpiarProcesos(). */
export async function crearProcesoPrueba(db = adminDb(), extra: Partial<Database['kaze']['Tables']['procesos']['Insert']> = {}) {
  const doc = docSemilla(); doc.nombre = 'TEST · ' + doc.nombre
  const { data, error } = await db.from('procesos').insert({ client_id: await clienteAndrade(db), prefijo: 'CBM', documento: doc as never, ...extra }).select('*').single()
  if (error) throw error
  creados.push(data.id)
  return data
}
export async function limpiarProcesos(db = adminDb()) {
  if (!creados.length) return
  const { error } = await db.from('procesos').delete().in('id', creados.splice(0))
  if (error) throw error
}
/** Solicitud abierta con una persona, escrita como el servidor (service_role).
 *  Cae en cascada al borrar el proceso: limpiarProcesos() también la limpia. */
export async function crearSolicitudPrueba(procesoId: string, db = adminDb()) {
  const { data, error } = await db.from('aprobacion_solicitudes').insert({
    proceso_id: procesoId, version: 'asis', numero: 1, ronda: 1, enlace_token: randomBytes(16).toString('hex'),
    con_vobo: false, fotografia: {}, remitente_nombre: 'Carmen Vidal', remitente_correo: 'carmen@cota.test',
  }).select('id').single()
  if (error) throw error
  const persona = await db.from('aprobacion_personas').insert({
    solicitud_id: data.id, etapa: 'final', orden: 1, contacto_num: 1, nombre: 'Marta Ríos',
    codigo: 'CBM-01-P3GM', codigo_hash: createHash('sha256').update('CBM01P3GM').digest('hex'),
  })
  if (persona.error) throw persona.error
  return data.id
}
