import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { armarFotografia } from '@/lib/captura/fotografia'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import type { ProcesoDoc } from '@/lib/captura/tipos'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

/* Datos de los e2e de F4–F7. Igual que tests/data/_captura.ts, con el cliente de servicio: cada spec
   crea su proceso en `beforeAll` y lo borra en `afterAll`. Solo contra el stack local (.env.local):
   nunca contra producción. */

type DB = SupabaseClient<Database>
const adminDb = (): DB => createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { db: { schema: 'kaze' }, auth: { persistSession: false, autoRefreshToken: false } })

/** Los mismos códigos de verificación que tests/data/_captura.ts: CBM-0N-XXXX deterministas. */
const VERIF = { u_marta: 'P3GM', u_diego: 'D7KX', u_rosa: 'R4TN', u_carlos: 'C8WQ', u_laura: 'L5HZ' }

/** Inserta la semilla («Conciliación bancaria mensual», de Despacho Andrade & Vega) con otro nombre y
 *  devuelve el id. El proceso nace en As-Is v1 · Borrador, sin To-Be ni solicitudes. */
export async function crearProcesoE2E(nombre: string): Promise<string> {
  const db = adminDb()
  // process.cwd() y no __dirname: Playwright corre desde la raíz del repo, y así no depende de si
  // transpila este archivo como CommonJS o como módulo.
  const crudo = JSON.parse(readFileSync(path.resolve(process.cwd(), 'reference/captura/ejemplos/semilla.json'), 'utf8'))
  const doc = documentoDesdePrototipo(crudo, VERIF)
  doc.nombre = nombre
  const cliente = await db.from('clients').select('id').eq('nombre', 'Despacho Andrade & Vega').single()
  if (cliente.error) throw cliente.error
  const { data, error } = await db.from('procesos')
    .insert({ client_id: cliente.data.id, prefijo: 'CBM', documento: doc as never }).select('id').single()
  if (error) throw error
  return data.id
}

/** Borra el proceso. Primero sus solicitudes: `aprobacion_solicitudes.proceso_id` es `on delete
 *  restrict` (la evidencia no se borra con el proceso), así que solo el cliente de servicio las quita;
 *  sus personas caen en cascada con ellas. */
export async function borrarProcesoE2E(id: string): Promise<void> {
  const db = adminDb()
  const sol = await db.from('aprobacion_solicitudes').delete().eq('proceso_id', id)
  if (sol.error) throw sol.error
  const { error } = await db.from('procesos').delete().eq('id', id)
  if (error) throw error
}

/** Borra los procesos con ese nombre (columna generada `nombre`): la red de una prueba que crea el proceso
 *  desde la interfaz y puede fallar antes de saber su id. */
export async function borrarProcesosPorNombreE2E(nombre: string): Promise<void> {
  const { data, error } = await adminDb().from('procesos').select('id').eq('nombre', nombre)
  if (error) throw error
  for (const p of data) await borrarProcesoE2E(p.id)
}

/** Cuántos procesos hay con ese nombre (columna generada `nombre`). Para comprobar que una acción que
 *  acabó en /login no llegó a escribir. */
export async function contarProcesosE2E(nombre: string): Promise<number> {
  const { count, error } = await adminDb().from('procesos').select('id', { count: 'exact', head: true }).eq('nombre', nombre)
  if (error) throw error
  return count ?? 0
}

/** Escribe el documento del proceso directo en la base, como un PATCH de un miembro a PostgREST (sin
 *  pasar por la acción ni subir el rev). Para los e2e de un documento con forma rara (Task 4.6c). */
export async function escribirDocumentoE2E(id: string, documento: unknown): Promise<void> {
  const { error } = await adminDb().from('procesos').update({ documento: documento as never }).eq('id', id)
  if (error) throw error
}

/** La fila del proceso tal como quedó en la base: para comprobar que lo que la interfaz muestra se
 *  guardó (y con qué rev). */
export async function leerProcesoE2E(id: string): Promise<{ prefijo: string; rev: number; clientId: string; projectId: string | null; documento: Record<string, unknown> }> {
  const { data, error } = await adminDb().from('procesos').select('prefijo, rev, client_id, project_id, documento').eq('id', id).single()
  if (error) throw error
  return { prefijo: data.prefijo, rev: data.rev, clientId: data.client_id, projectId: data.project_id, documento: data.documento as Record<string, unknown> }
}

/** Una solicitud RETIRADA del As-Is v1, escrita como el servidor: el proceso ya tuvo un envío (el prefijo
 *  queda fijo) pero la versión sigue en borrador y se puede editar. `borrarProcesoE2E` la quita. */
export async function crearSolicitudRetiradaE2E(procesoId: string): Promise<void> {
  const { error } = await adminDb().from('aprobacion_solicitudes').insert({
    proceso_id: procesoId, version: 'asis', numero: 1, ronda: 1, enlace_token: crypto.randomUUID().replace(/-/g, ''),
    estado: 'retirada', con_vobo: false, fotografia: {}, remitente_nombre: 'Carmen Vidal', remitente_correo: 'carmen@cota.test',
    cerrada_at: new Date().toISOString(),
  })
  if (error) throw error
}

/** Lo que haría OTRA persona al guardar: cambia campos de la ficha y sube el rev, directo en la base. */
export async function guardarComoOtroE2E(id: string, cambios: Record<string, unknown>): Promise<number> {
  const db = adminDb()
  const { data, error } = await db.from('procesos').select('rev, documento').eq('id', id).single()
  if (error) throw error
  const documento = { ...(data.documento as Record<string, unknown>), ...cambios }
  const r = await db.from('procesos').update({ documento: documento as never, rev: data.rev + 1, ultimo_guardado: null }).eq('id', id).eq('rev', data.rev).select('rev').single()
  if (r.error) throw r.error
  return r.data.rev
}

/** Le da al proceso un To-Be v1 · Borrador, copia del As-Is, como lo dejaría `crear_version_siguiente`
 *  (sin subir el rev: se usa antes de abrir el editor). */
export async function crearTobeE2E(id: string): Promise<void> {
  const db = adminDb()
  const { data, error } = await db.from('procesos').select('documento').eq('id', id).single()
  if (error) throw error
  const documento = data.documento as { versiones: { asis: unknown; tobe: unknown } }
  documento.versiones.tobe = structuredClone(documento.versiones.asis)
  const r = await db.from('procesos').update({ documento: documento as never, numero_tobe: 1 }).eq('id', id)
  if (r.error) throw r.error
}

/** El id de una server action en el build (`next start`), para reconocer sus peticiones (todas van por POST a
 *  la misma ruta, con la cabecera `next-action`). null sin el manifiesto (con `next dev` vive en otro sitio). */
export function idDeAccion(nombre: string): string | null {
  const manifiesto = path.resolve(process.cwd(), '.next/server/server-reference-manifest.json')
  if (!existsSync(manifiesto)) return null
  const m = JSON.parse(readFileSync(manifiesto, 'utf8')) as { node: Record<string, { exportedName?: string }> }
  return Object.entries(m.node).find(([, v]) => v.exportedName === nombre)?.[0] ?? null
}

/** Pone el As-Is v1 en revisión como el servidor: `aprobacion_enviar` (sube el rev) con una sola persona en la
 *  aprobación final, sin visto bueno. Devuelve la solicitud. Se usa antes de abrir el editor. */
export async function enviarARevisionE2E(id: string): Promise<string> {
  const db = adminDb()
  const { data: p, error } = await db.from('procesos').select('rev, documento').eq('id', id).single()
  if (error) throw error
  const codigo = 'CBM-03-R4TN'
  const r = await db.rpc('aprobacion_enviar', {
    p_proceso: id, p_version: 'asis', p_rev: p.rev, p_con_vobo: false, p_token: nuevoToken(),
    p_fotografia: armarFotografia(p.documento as unknown as ProcesoDoc, 'asis', 1) as never, p_svg: null as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: [{ etapa: 'final', orden: 1, contacto_num: 3, nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', area: 'Contabilidad',
      correo: 'rosa@ejemplo.co', codigo, codigo_hash: hashCodigo(codigo) }] as never,
  })
  if (r.error) throw r.error
  const sol = (r.data as { solicitud?: string }).solicitud
  if (!sol) throw new Error('aprobacion_enviar: ' + JSON.stringify(r.data))
  return sol
}

/** La única persona de la solicitud aprueba (`aprobacion_registrar` por el enlace): la versión queda aprobada. */
export async function aprobarE2E(solicitud: string): Promise<void> {
  const db = adminDb()
  const { data: per, error } = await db.from('aprobacion_personas').select('id').eq('solicitud_id', solicitud).single()
  if (error) throw error
  const r = await db.rpc('aprobacion_registrar', { p_solicitud: solicitud, p_persona: per.id, p_decision: 'aprobado',
    p_comentario: null as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })
  if (r.error) throw r.error
  if (r.data !== 'ok') throw new Error('aprobacion_registrar: ' + JSON.stringify(r.data))
}

/** Una solicitud ABIERTA del As-Is v1 escrita directo en la base, SIN subir el rev: lo que ve un editor ya abierto
 *  cuando otra persona envió y su guardado salió con el rev de antes (la cola recibe `bloqueada`, no un conflicto). */
export async function abrirSolicitudSinRevE2E(procesoId: string): Promise<string> {
  const { data, error } = await adminDb().from('aprobacion_solicitudes').insert({
    proceso_id: procesoId, version: 'asis', numero: 1, ronda: 1, enlace_token: crypto.randomUUID().replace(/-/g, ''),
    con_vobo: false, fotografia: {}, remitente_nombre: 'Carmen Vidal', remitente_correo: 'carmen@cota.test',
  }).select('id').single()
  if (error) throw error
  return data.id
}

/** Estado de cada solicitud del proceso, de la más vieja a la más nueva. */
export async function estadosSolicitudesE2E(procesoId: string): Promise<{ id: string; numero: number; estado: string }[]> {
  const { data, error } = await adminDb().from('aprobacion_solicitudes').select('id, numero, ronda, estado')
    .eq('proceso_id', procesoId).order('numero').order('ronda').order('id')
  if (error) throw error
  return data.map(s => ({ id: s.id, numero: s.numero, estado: s.estado }))
}

/** Números de versión del proceso, como los guarda el servidor. */
export async function numerosE2E(id: string): Promise<{ asis: number; tobe: number | null; rev: number }> {
  const { data, error } = await adminDb().from('procesos').select('numero_asis, numero_tobe, rev').eq('id', id).single()
  if (error) throw error
  return { asis: data.numero_asis, tobe: data.numero_tobe, rev: data.rev }
}

/** Retira la solicitud como el servidor (`aprobacion_retirar`): la versión vuelve a borrador SIN subir el rev. */
export async function retirarE2E(solicitud: string): Promise<void> {
  const r = await adminDb().rpc('aprobacion_retirar', { p_solicitud: solicitud })
  if (r.error) throw r.error
  if (r.data !== 'ok') throw new Error('aprobacion_retirar: ' + JSON.stringify(r.data))
}

/* ---------- adjuntos de formatos (Task 6.2) ---------- */

/** El bucket de los adjuntos (§4.4). Un miembro no puede borrar ni reemplazar objetos (escritura única,
 *  Task 6.1): los e2e que suben limpian con el cliente de servicio, o el bucket local crece en cada corrida. */
const almacen = () => adminDb().storage.from('kaze-captura')

export interface ObjetoE2E { path: string; tipo: string; tamano: number }

/** Los objetos de `procesos/<id>/` (rutas `procesos/<id>/<uuid>/<nombre>`), con el content-type y el tamaño
 *  que guardó Storage. Sin orden garantizado: el uuid de cada subida es aleatorio. */
export async function archivosE2E(procesoId: string): Promise<ObjetoE2E[]> {
  const raiz = `procesos/${procesoId}`
  const { data: carpetas, error } = await almacen().list(raiz, { limit: 1000 })
  if (error) throw error
  const out: ObjetoE2E[] = []
  for (const c of carpetas) {
    const { data, error: e } = await almacen().list(`${raiz}/${c.name}`, { limit: 1000 })
    if (e) throw e
    for (const o of data) out.push({ path: `${raiz}/${c.name}/${o.name}`, tipo: String(o.metadata?.mimetype), tamano: Number(o.metadata?.size) })
  }
  return out
}

/** Borra todos los objetos del proceso. Va en el `afterEach` de quien sube, antes de borrar el proceso. */
export async function borrarArchivosE2E(procesoId: string): Promise<void> {
  const paths = (await archivosE2E(procesoId)).map(o => o.path)
  if (!paths.length) return
  const { error } = await almacen().remove(paths)
  if (error) throw error
}

/** Sube un objeto como lo dejaría `urlSubida` + el PUT del navegador, y devuelve su ruta. */
export async function subirArchivoE2E(procesoId: string, nombre: string, datos: Buffer, tipo: string): Promise<string> {
  const path = `procesos/${procesoId}/${crypto.randomUUID()}/${nombre}`
  const { error } = await almacen().upload(path, datos, { contentType: tipo })
  if (error) throw error
  return path
}

/* ---------- versión aprobada con visto bueno (Task 6.3) ---------- */

/** Pone el As-Is v1 en revisión como el servidor, con visto bueno de Marta Ríos y aprobación final de Rosa Álvarez
 *  (los dos con su cargo), enviado por Carmen Vidal. Devuelve la solicitud. Se usa antes de abrir el editor, y antes
 *  de abrir /aprobar/<token> (con `tokenE2E`): `svg` es el diagrama que guarda la solicitud (por defecto, ninguno). */
export async function enviarConVoboE2E(id: string, svg: string | null = null): Promise<string> {
  const db = adminDb()
  const { data: p, error } = await db.from('procesos').select('rev, documento').eq('id', id).single()
  if (error) throw error
  const persona = (etapa: 'vobo' | 'final', contacto: number, nombre: string, cargo: string, codigo: string) =>
    ({ etapa, orden: 1, contacto_num: contacto, nombre, cargo, area: 'Contabilidad', correo: 'e2e@ejemplo.co', codigo, codigo_hash: hashCodigo(codigo) })
  const r = await db.rpc('aprobacion_enviar', {
    p_proceso: id, p_version: 'asis', p_rev: p.rev, p_con_vobo: true, p_token: nuevoToken(),
    p_fotografia: armarFotografia(p.documento as unknown as ProcesoDoc, 'asis', 1) as never, p_svg: svg as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: [persona('vobo', 1, 'Marta Ríos', 'Analista contable', 'CBM-01-P3GM'), persona('final', 3, 'Rosa Álvarez', 'Jefe de contabilidad', 'CBM-03-R4TN')] as never,
  })
  if (r.error) throw r.error
  const sol = (r.data as { solicitud?: string }).solicitud
  if (!sol) throw new Error('aprobacion_enviar: ' + JSON.stringify(r.data))
  return sol
}

/** Todas las personas de la solicitud aprueban por el enlace, visto bueno primero: la versión queda aprobada. */
export async function aprobarTodosE2E(solicitud: string): Promise<void> {
  const db = adminDb()
  const { data, error } = await db.from('aprobacion_personas').select('id, etapa, orden')
    .eq('solicitud_id', solicitud).order('etapa', { ascending: false }).order('orden').order('id')
  if (error) throw error
  for (const per of data) {
    const r = await db.rpc('aprobacion_registrar', { p_solicitud: solicitud, p_persona: per.id, p_decision: 'aprobado',
      p_comentario: null as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })
    if (r.error) throw r.error
    if (r.data !== 'ok') throw new Error('aprobacion_registrar: ' + JSON.stringify(r.data))
  }
}

/* ---------- enviar a revisión desde la pestaña (Task 7.1) ---------- */

/** Las solicitudes del proceso con lo que guardó el envío: el SVG saneado, la fotografía y las personas (visto bueno
 *  primero, por orden). De la más vieja a la más nueva. */
export async function solicitudesE2E(procesoId: string): Promise<{
  id: string; estado: string; ronda: number; con_vobo: boolean; diagrama_svg: string | null; fotografia: unknown
  personas: { etapa: string; nombre: string; decision: string }[]
}[]> {
  const db = adminDb()
  const { data, error } = await db.from('aprobacion_solicitudes').select('id, estado, ronda, con_vobo, diagrama_svg, fotografia')
    .eq('proceso_id', procesoId).order('numero').order('ronda').order('id')
  if (error) throw error
  const out = []
  for (const s of data) {
    const p = await db.from('aprobacion_personas').select('etapa, nombre, decision').eq('solicitud_id', s.id)
      .order('etapa', { ascending: false }).order('orden').order('id')
    if (p.error) throw p.error
    out.push({ ...s, personas: p.data })
  }
  return out
}

/* ---------- correos y seguimiento (Tasks 7.2 y 7.3) ---------- */

/** El `enlace_token` de la solicitud: el enlace del correo es `<origen>/aprobar/<token>` (§6.8). */
export async function tokenE2E(solicitud: string): Promise<string> {
  const { data, error } = await adminDb().from('aprobacion_solicitudes').select('enlace_token').eq('id', solicitud).single()
  if (error) throw error
  return data.enlace_token
}

/** La persona de la solicitud con ese nombre responde por el enlace (`aprobacion_registrar`, via 'enlace'), como lo
 *  haría desde /aprobar. Lanza si la función no responde 'ok'. */
export async function responderE2E(solicitud: string, nombre: string, decision: 'aprobado' | 'cambios', comentario: string | null = null): Promise<void> {
  const db = adminDb()
  const { data: per, error } = await db.from('aprobacion_personas').select('id').eq('solicitud_id', solicitud).eq('nombre', nombre).single()
  if (error) throw error
  const r = await db.rpc('aprobacion_registrar', { p_solicitud: solicitud, p_persona: per.id, p_decision: decision,
    p_comentario: comentario as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })
  if (r.error) throw r.error
  if (r.data !== 'ok') throw new Error('aprobacion_registrar: ' + JSON.stringify(r.data))
}

/** Pone el As-Is v1 en revisión como el servidor con las personas que se le pasan (visto bueno primero). Para casos
 *  que `enviarARevisionE2E` y `enviarConVoboE2E` no cubren: alguien sin correo, varias personas por etapa. */
export async function enviarPersonasE2E(id: string, conVobo: boolean, personas: { etapa: 'vobo' | 'final'; contacto: number; nombre: string; cargo: string; correo: string; codigo: string }[]): Promise<string> {
  const db = adminDb()
  const { data: p, error } = await db.from('procesos').select('rev, documento').eq('id', id).single()
  if (error) throw error
  const orden = { vobo: 0, final: 0 }
  const r = await db.rpc('aprobacion_enviar', {
    p_proceso: id, p_version: 'asis', p_rev: p.rev, p_con_vobo: conVobo, p_token: nuevoToken(),
    p_fotografia: armarFotografia(p.documento as unknown as ProcesoDoc, 'asis', 1) as never, p_svg: null as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: personas.map(x => ({ etapa: x.etapa, orden: ++orden[x.etapa], contacto_num: x.contacto, nombre: x.nombre, cargo: x.cargo,
      area: 'Contabilidad', correo: x.correo, codigo: x.codigo, codigo_hash: hashCodigo(x.codigo) })) as never,
  })
  if (r.error) throw r.error
  const sol = (r.data as { solicitud?: string }).solicitud
  if (!sol) throw new Error('aprobacion_enviar: ' + JSON.stringify(r.data))
  return sol
}

/** Las personas de la solicitud como quedaron (visto bueno primero, por orden), con el nombre de quien registró a mano
 *  (`registradaPor`, del perfil) y el día de Bogotá de la respuesta (`dia`, 'AAAA-MM-DD'). */
export async function personasE2E(solicitud: string): Promise<{
  nombre: string; etapa: string; decision: string; comentario: string | null; via: string | null; registradaPor: string | null; dia: string | null
}[]> {
  const db = adminDb()
  const { data, error } = await db.from('aprobacion_personas').select('nombre, etapa, decision, comentario, via, registrada_por, respondida_at')
    .eq('solicitud_id', solicitud).order('etapa', { ascending: false }).order('orden').order('id')
  if (error) throw error
  const ids = [...new Set(data.map(x => x.registrada_por).filter((x): x is string => !!x))]
  const perfiles = ids.length ? (await db.from('profiles').select('id, nombre').in('id', ids)).data ?? [] : []
  const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' })
  return data.map(x => ({
    nombre: x.nombre, etapa: x.etapa, decision: x.decision, comentario: x.comentario, via: x.via,
    registradaPor: perfiles.find(p => p.id === x.registrada_por)?.nombre ?? null,
    dia: x.respondida_at ? dia.format(new Date(x.respondida_at)) : null,
  }))
}

/** Atrasa el envío de la solicitud `dias` días (como si se hubiera enviado entonces): la ventana de fechas del registro
 *  a mano empieza ese día. */
export async function atrasarEnvioE2E(solicitud: string, dias: number): Promise<void> {
  const { error } = await adminDb().from('aprobacion_solicitudes').update({ enviada_at: new Date(Date.now() - dias * 86_400_000).toISOString() }).eq('id', solicitud)
  if (error) throw error
}

/** El estado de la solicitud. */
export async function estadoSolicitudE2E(solicitud: string): Promise<string> {
  const { data, error } = await adminDb().from('aprobacion_solicitudes').select('estado').eq('id', solicitud).single()
  if (error) throw error
  return data.estado
}

/* ---------- la página pública /aprobar/[token] (Task 7.6) ---------- */

/** Borra los intentos de código fallidos de las solicitudes del proceso (`aprobacion_intentos`, Task 7.7). El tope por IP
 *  cuenta por proceso y la IP de las pruebas es siempre la misma (`next start` en local): quien prueba el tope limpia en
 *  su `afterEach`, antes de borrar el proceso (que también se los llevaría en cascada). */
export async function borrarIntentosE2E(procesoId: string): Promise<void> {
  const db = adminDb()
  const { data, error } = await db.from('aprobacion_solicitudes').select('id').eq('proceso_id', procesoId)
  if (error) throw error
  if (!data.length) return
  const r = await db.from('aprobacion_intentos').delete().in('solicitud_id', data.map(s => s.id))
  if (r.error) throw r.error
}

/** Lo que nunca debe llegar al navegador de quien aprueba: el id de la solicitud, los ids, códigos (con y sin
 *  guiones), hashes y correos de sus personas, y el correo de quien envió. */
export async function secretosDeSolicitudE2E(solicitud: string): Promise<string[]> {
  const db = adminDb()
  const s = await db.from('aprobacion_solicitudes').select('remitente_correo').eq('id', solicitud).single()
  if (s.error) throw s.error
  const { data, error } = await db.from('aprobacion_personas').select('id, codigo, codigo_hash, correo').eq('solicitud_id', solicitud)
  if (error) throw error
  return [solicitud, s.data.remitente_correo, ...data.flatMap(p => [p.id, p.codigo, p.codigo.replace(/-/g, ''), p.codigo_hash, ...(p.correo ? [p.correo] : [])])]
    .filter((x): x is string => !!x)
}
