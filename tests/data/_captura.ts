import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { spawn } from 'node:child_process'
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
/** Anota para limpiarProcesos() un proceso creado fuera de crearProcesoPrueba (p. ej. por un miembro). */
export function registrarProceso(id: string) {
  creados.push(id)
}
/** Borra los procesos de prueba. Las solicitudes van primero: `proceso_id` es `on delete restrict`
 *  (la evidencia de aprobación no se borra con el proceso), así que solo el servidor las quita. */
export async function limpiarProcesos(db = adminDb()) {
  if (!creados.length) return
  const ids = creados.splice(0)
  const sol = await db.from('aprobacion_solicitudes').delete().in('proceso_id', ids)
  if (sol.error) throw sol.error
  const { error } = await db.from('procesos').delete().in('id', ids)
  if (error) throw error
}
/** Solicitud abierta con una persona, escrita como el servidor (service_role).
 *  Bloquea el borrado del proceso (`on delete restrict`); limpiarProcesos() la borra antes que al
 *  proceso, y sus personas caen en cascada con ella. */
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
/** Corre `sql` en una transacción de OTRA conexión —psql dentro del contenedor del stack local— y la
 *  deja abierta `segundos` antes de deshacerla (rollback): sostiene los bloqueos que tomó `sql`.
 *  PostgREST abre y cierra una transacción por llamada, así que es la única forma de sostener un
 *  bloqueo entre peticiones. `listo` resuelve con `sql` ya ejecutado; si `sql` falla, rechaza. */
export function retener(sql: string, segundos: number) {
  const psql = spawn('docker', ['exec', 'supabase_db_cota', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
    '-c', 'begin', '-c', sql, '-c', `select 'retenida'`, '-c', `select pg_sleep(${segundos})`, '-c', 'rollback'])
  let errores = ''
  psql.stderr.on('data', (b: Buffer) => { errores += b.toString() })
  const fin = new Promise<void>((ok, mal) => {
    psql.on('error', mal)
    psql.on('close', c => (c === 0 ? ok() : mal(new Error(`psql salió con ${c}: ${errores.trim()}`))))
  })
  const listo = new Promise<void>((ok, mal) => {
    psql.stdout.on('data', (b: Buffer) => { if (b.toString().includes('retenida')) ok() })
    fin.then(() => mal(new Error('psql terminó sin retener')), mal)
  })
  return { listo, fin }
}
/** La fila de la solicitud con un bloqueo de CLAVE (`for update` directo): el único que choca con el
 *  FOR KEY SHARE con que la FK de aprobacion_intentos la lee. Ninguna función de la migración lo toma. */
export const retenerSolicitud = (id: string, segundos: number) =>
  retener(`select 1 from kaze.aprobacion_solicitudes where id = '${id}' for update`, segundos)
/** Espera `p` y mide cuánto tardó ELLA (varias en paralelo: cada una con su tiempo). Los builders de
 *  supabase-js son perezosos: la petición sale al esperarlos, así que el reloj empieza justo antes. */
export async function cronometrar<T>(p: PromiseLike<T>): Promise<{ r: T; ms: number }> {
  const t0 = Date.now()
  const r = await p
  return { r, ms: Date.now() - t0 }
}
