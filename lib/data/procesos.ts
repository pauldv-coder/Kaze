import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { EstadoVersion, ProcesoDoc, VersionId } from '@/lib/captura/tipos'
import { selectAllRows } from '@/lib/data/query'
import { nuevoDocumento, bloqueada } from '@/lib/captura/modelo'
import { prefijoProceso, estadoVersion, type EstadoSolicitud } from '@/lib/captura/aprobacion'
import { mismoJson } from '@/lib/captura/json'

type DB = SupabaseClient<Database>
type SolicitudMin = { proceso_id: string; version: VersionId; numero: number; ronda: number; estado: EstadoSolicitud }

const VERSIONES = ['asis', 'tobe'] as const

async function solicitudesDe(db: DB, ids: string[] | null): Promise<SolicitudMin[]> {
  let q = db.from('aprobacion_solicitudes').select('proceso_id, version, numero, ronda, estado', { count: 'exact' })
  if (ids) q = q.in('proceso_id', ids)
  return (await selectAllRows('aprobacion_solicitudes', q.order('ronda', { ascending: false }).order('id'))) as SolicitudMin[]
}
/** Estados derivados (§6.2) a partir de las solicitudes DE ESE proceso. */
function estados(mias: SolicitudMin[], asis: number, tobe: number | null) {
  return { asis: estadoVersion(mias, 'asis', asis), tobe: tobe === null ? null : estadoVersion(mias, 'tobe', tobe) }
}

export type ProcesoListaRow = { id: string; nombre: string; codigo: string | null; prefijo: string
  cliente: string | null; clientId: string; a3: string | null; projectId: string | null
  numeroAsis: number; numeroTobe: number | null; estadoAsis: EstadoVersion; estadoTobe: EstadoVersion | null
  /** Con alguna solicitud (de cualquier estado) el proceso es evidencia y no se puede eliminar: la lista oculta «Eliminar». */
  tieneSolicitudes: boolean; updatedAt: string }

export async function listarProcesos(db: DB): Promise<ProcesoListaRow[]> {
  // Solo columnas: nunca los documentos enteros (§12, techo de filas y peso).
  const filas = await selectAllRows('procesos', db.from('procesos')
    .select('id, nombre, codigo, prefijo, client_id, project_id, numero_asis, numero_tobe, updated_at, clients(nombre), projects(code)', { count: 'exact' })
    .order('updated_at', { ascending: false }).order('id'))
  const porProceso = new Map<string, SolicitudMin[]>()
  for (const s of await solicitudesDe(db, null)) {
    const lista = porProceso.get(s.proceso_id)
    if (lista) lista.push(s)
    else porProceso.set(s.proceso_id, [s])
  }
  return filas.map(f => {
    const mias = porProceso.get(f.id) ?? []
    const e = estados(mias, f.numero_asis, f.numero_tobe)
    return { id: f.id, nombre: f.nombre ?? '', codigo: f.codigo, prefijo: f.prefijo, cliente: f.clients?.nombre ?? null,
      clientId: f.client_id, a3: f.projects?.code ?? null, projectId: f.project_id, numeroAsis: f.numero_asis,
      numeroTobe: f.numero_tobe, estadoAsis: e.asis, estadoTobe: e.tobe, tieneSolicitudes: mias.length > 0, updatedAt: f.updated_at }
  })
}

export type ProcesoCargado = { id: string; clientId: string; projectId: string | null; prefijo: string; rev: number
  documento: ProcesoDoc; numeros: { asis: number; tobe: number | null }; estados: { asis: EstadoVersion; tobe: EstadoVersion | null }
  haySolicitudes: boolean; updatedAt: string }

export async function obtenerProceso(db: DB, id: string): Promise<ProcesoCargado | null> {
  const { data: f, error } = await db.from('procesos').select('id, client_id, project_id, prefijo, rev, documento, numero_asis, numero_tobe, updated_at').eq('id', id).maybeSingle()
  if (error) throw error
  if (!f) return null
  const sols = await solicitudesDe(db, [id])
  return { id: f.id, clientId: f.client_id, projectId: f.project_id, prefijo: f.prefijo, rev: f.rev,
    documento: f.documento as unknown as ProcesoDoc, numeros: { asis: f.numero_asis, tobe: f.numero_tobe },
    estados: estados(sols, f.numero_asis, f.numero_tobe), haySolicitudes: sols.length > 0, updatedAt: f.updated_at }
}

export async function crearProceso(db: DB, userId: string, a: { clientId: string; projectId: string | null; nombre: string }) {
  const nombre = a.nombre.trim()
  if (!nombre || nombre.length > 200) throw new Error('El nombre es obligatorio (máx. 200 caracteres)')
  const projectId = a.projectId ?? null
  if (projectId !== null) await exigirA3DelCliente(db, a.clientId, projectId)
  const documento = nuevoDocumento(nombre)
  const { data, error } = await db.from('procesos').insert({ client_id: a.clientId, project_id: projectId, prefijo: prefijoProceso(nombre),
    documento: documento as never, created_by: userId, updated_by: userId }).select('id').single()
  if (error) throw error
  return data.id
}

export type ResultadoGuardado =
  | { ok: true; rev: number }
  | { ok: false; motivo: 'conflicto'; rev: number; documento: ProcesoDoc }
  | { ok: false; motivo: 'bloqueada'; version: VersionId }
  | { ok: false; motivo: 'estructura' }
  | { ok: false; motivo: 'no_existe' }

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Lo que el editor inyecta en cada versión y NO es del documento (§4.3): el número vive en
 *  numero_asis/numero_tobe y el resto se deriva de las solicitudes (§6.2). «Al guardar, lo descarta». */
const INFO_DE_VERSION = ['numero', 'estado', 'aprobacion', 'historial'] as const

/** El documento exactamente como quedaría guardado, o null si su forma no sirve.
 *  - Pasa por JSON primero: es lo que viaja a PostgREST. Así la guardia de §5.4 compara lo que se
 *    ESCRIBIRÍA y no lo que llegó (`[undefined]` y `[]` dan el mismo JSON canónico, pero se guarda `[null]`).
 *  - `versiones` y `versiones.asis` deben ser objetos: sin ellos, el guardado borraba el As-Is (o
 *    lanzaba un TypeError en vez de responder).
 *  - `versiones.tobe` ausente (undefined) equivale a null y se guarda como null; si está, es un objeto.
 *  - Quita de cada versión número, estado, aprobación e historial. */
function documentoParaGuardar(entrada: unknown): ProcesoDoc | null {
  let d: unknown
  try { d = JSON.parse(JSON.stringify(entrada)) } catch { return null }   // undefined, BigInt, ciclos
  if (!esObjeto(d) || !esObjeto(d.versiones) || !esObjeto(d.versiones.asis)) return null
  const versiones = d.versiones
  versiones.tobe ??= null
  if (versiones.tobe !== null && !esObjeto(versiones.tobe)) return null
  for (const v of VERSIONES) {
    const m = versiones[v]
    if (esObjeto(m)) for (const k of INFO_DE_VERSION) delete m[k]
  }
  return d as unknown as ProcesoDoc
}

/** §5.3–5.4. El UPDATE condicional (rev = revEsperada) es la barrera de concurrencia; la comparación de
 *  versiones bloqueadas se hace contra la fila leída con ese mismo rev, así que si otro cambió el rev
 *  entre medias, el UPDATE no toca filas y se responde conflicto.
 *
 *  Por qué basta con el rev para el bloqueo: todo lo que PUEDE bloquear una versión sube el rev
 *  (aprobacion_enviar la pone en revisión; crear_version_siguiente cambia el número). Lo que no lo
 *  sube (registrar, retirar) solo la deja igual o la desbloquea. Así, si entre la lectura y el UPDATE
 *  la versión pasó a bloqueada, el UPDATE ya no encuentra su rev.
 *
 *  Solo escribe documento, rev, ultimo_guardado y updated_by: nunca numero_asis/numero_tobe (tampoco
 *  podría: no hay grant de UPDATE sobre esas columnas para authenticated). */
export async function guardarProceso(db: DB, userId: string, a: { id: string; documento: ProcesoDoc; revEsperada: number; guardadoId: string }): Promise<ResultadoGuardado> {
  const documento = documentoParaGuardar(a.documento)
  if (!documento) return { ok: false, motivo: 'estructura' }
  const leer = async () => {
    const { data, error } = await db.from('procesos').select('rev, documento, numero_asis, numero_tobe, ultimo_guardado').eq('id', a.id).maybeSingle()
    if (error) throw error
    return data
  }
  const actual = await leer()
  if (!actual) return { ok: false, motivo: 'no_existe' }
  if (actual.rev === a.revEsperada) {
    if ((actual.numero_tobe === null) !== (documento.versiones.tobe === null)) return { ok: false, motivo: 'estructura' }
    const e = estados(await solicitudesDe(db, [a.id]), actual.numero_asis, actual.numero_tobe)
    const guardado = actual.documento as unknown as Partial<ProcesoDoc> | null
    for (const v of VERSIONES) {
      const est = e[v]
      if (est && bloqueada(est) && !mismoJson(documento.versiones[v], guardado?.versiones?.[v])) return { ok: false, motivo: 'bloqueada', version: v }
    }
    const { data, error } = await db.from('procesos')
      .update({ documento: documento as never, rev: a.revEsperada + 1, ultimo_guardado: a.guardadoId, updated_by: userId })
      .eq('id', a.id).eq('rev', a.revEsperada).select('rev')
    if (error) throw error
    if (data.length === 1) return { ok: true, rev: data[0].rev }
  }
  const ahora = await leer()
  if (!ahora) return { ok: false, motivo: 'no_existe' }
  // Reintento de un guardado propio (se perdió la respuesta): entró si ultimo_guardado es el suyo Y el
  // documento sigue siendo el que escribió. Lo segundo no sobra: crear_version_siguiente escribe
  // versiones.tobe y sube el rev sin tocar ultimo_guardado, y dar ese rev por bueno haría creer al
  // editor que su copia (sin To-Be) es la vigente. Si el documento cambió, es conflicto y viaja el actual.
  if (ahora.ultimo_guardado === a.guardadoId && mismoJson(ahora.documento, documento)) return { ok: true, rev: ahora.rev }
  return { ok: false, motivo: 'conflicto', rev: ahora.rev, documento: ahora.documento as unknown as ProcesoDoc }
}

async function exigirA3DelCliente(db: DB, clientId: string, projectId: string) {
  const { data, error } = await db.from('projects').select('client_id').eq('id', projectId).maybeSingle()
  if (error) throw error
  if (!data || data.client_id !== clientId) throw new Error('El proyecto A3 no es de ese cliente')
}
/** §5.5. El par cliente/A3 se escribe siempre entero. Un projectId ausente (undefined) es «sin A3»,
 *  no «sin cambios»: supabase-js omite del UPDATE las claves undefined, así que el A3 anterior —de
 *  otro cliente, si el cliente cambia— se quedaba vinculado sin pasar por la validación. */
export async function cambiarVinculos(db: DB, id: string, a: { clientId: string; projectId: string | null }) {
  const projectId = a.projectId ?? null
  if (projectId !== null) await exigirA3DelCliente(db, a.clientId, projectId)
  const { data, error } = await db.from('procesos').update({ client_id: a.clientId, project_id: projectId }).eq('id', id).select('id')
  if (error) throw error
  if (!data.length) throw new Error('El proceso no existe')
}
/** §5.6. Nota: la comprobación de solicitudes y el UPDATE no son atómicos; un envío que entre justo
 *  entre ambos dejaría el prefijo cambiado tras el primer envío (los códigos ya enviados siguen
 *  valiendo: el hash se guarda por persona). Cerrarlo del todo exige hacerlo en SQL. */
export async function cambiarPrefijo(db: DB, id: string, prefijo: string) {
  const p = prefijo.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,4}$/.test(p)) throw new Error('El prefijo lleva de 2 a 4 letras o números')
  const { count, error: e1 } = await db.from('aprobacion_solicitudes').select('id', { count: 'exact', head: true }).eq('proceso_id', id)
  if (e1) throw e1
  if (count) throw new Error('El prefijo ya no se puede cambiar: los códigos salieron en un envío')
  const { data, error } = await db.from('procesos').update({ prefijo: p }).eq('id', id).select('id')
  if (error) throw error
  if (!data.length) throw new Error('El proceso no existe')
}
/** Decisión 2026-09-26 (revisión de la 2.1): `aprobacion_solicitudes.proceso_id` es `on delete restrict`:
 *  un proceso que pasó por aprobación se conserva como evidencia. El 23503 se traduce a un mensaje. */
export async function eliminarProceso(db: DB, id: string) {
  const { error } = await db.from('procesos').delete().eq('id', id)
  if (error?.code === '23503') throw new Error('Este proceso ya pasó por aprobación: se conserva como evidencia y no se puede eliminar.')
  if (error) throw error
}
