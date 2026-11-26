import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import type { EstadoVersion, ProcesoDoc, Version, VersionId } from '@/lib/captura/tipos'
import { selectAllRows } from '@/lib/data/query'
import { nuevoDocumento, bloqueada } from '@/lib/captura/modelo'
import { prefijoProceso, estadoVersion, type EstadoSolicitud } from '@/lib/captura/aprobacion'
import { mismoJson } from '@/lib/captura/json'
import { leerDocumento, leerVersion } from '@/lib/captura/documento'
import { obj } from '@/lib/captura/leer'

type DB = SupabaseClient<Database>

/** Marca de «mensaje escrito PARA EL USUARIO». `Symbol.for` y no `instanceof` a secas: la
 *  comprobación sigue valiendo si el módulo se carga dos veces (bundles distintos, servidor y
 *  cliente), donde `instanceof` daría false con un error legítimo. */
const ES_DE_DOMINIO = Symbol.for('kaze.errorDeDominio')

/** Error cuyo mensaje está redactado para enseñárselo a quien usa la app.
 *
 *  Existe para que las server actions puedan DEVOLVER ese texto sin riesgo de filtrar otra cosa.
 *  Antes se distinguía con `instanceof Error`, y eso solo funcionaba por casualidad: los errores de
 *  PostgREST que llegan hoy son objetos planos, pero la clase `PostgrestError` que exporta
 *  supabase-js SÍ extiende Error. El día que devolviera instancias, `e.message` habría empezado a
 *  pintar nombres de tabla y de constraint en el diálogo. */
export class ErrorDeDominio extends Error {
  readonly [ES_DE_DOMINIO] = true
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorDeDominio'
  }
}

/** Solo lo marcado explícitamente. Nada que venga de Postgres, de PostgREST ni de la red pasa. */
export function esErrorDeDominio(e: unknown): e is ErrorDeDominio {
  return typeof e === 'object' && e !== null && ES_DE_DOMINIO in e
}
type SolicitudMin = { version: VersionId; numero: number; ronda: number; estado: EstadoSolicitud }

const VERSIONES = ['asis', 'tobe'] as const

async function solicitudesDe(db: DB, procesoId: string): Promise<SolicitudMin[]> {
  return (await selectAllRows('aprobacion_solicitudes', db.from('aprobacion_solicitudes')
    .select('version, numero, ronda, estado', { count: 'exact' })
    .eq('proceso_id', procesoId).order('ronda', { ascending: false }).order('id'))) as SolicitudMin[]
}
/** Estados derivados (§6.2) a partir de las solicitudes del proceso. La lista usa la vista
 *  procesos_lista, que deriva lo mismo en SQL (tests/data/procesos.test.ts los compara). */
function estados(sols: SolicitudMin[], asis: number, tobe: number | null) {
  return { asis: estadoVersion(sols, 'asis', asis), tobe: tobe === null ? null : estadoVersion(sols, 'tobe', tobe) }
}

export type ProcesoListaRow = { id: string; nombre: string; codigo: string | null; prefijo: string
  cliente: string | null; clientId: string; a3: string | null; projectId: string | null
  numeroAsis: number; numeroTobe: number | null; estadoAsis: EstadoVersion; estadoTobe: EstadoVersion | null
  /** Con alguna solicitud (de cualquier estado) el proceso es evidencia y no se puede eliminar: la lista oculta «Eliminar». */
  tieneSolicitudes: boolean; updatedAt: string }

/** Fila de kaze.procesos_lista. Los tipos generados dan nullable TODA columna de una vista; aquí van
 *  los reales: las de procesos que son not null, y los estados, que la vista nunca deja en null
 *  (salvo estado_tobe cuando no hay To-Be). */
type FilaLista = { id: string; nombre: string | null; codigo: string | null; prefijo: string; client_id: string
  cliente: string | null; project_id: string | null; a3: string | null; numero_asis: number; numero_tobe: number | null
  updated_at: string; estado_asis: EstadoVersion; estado_tobe: EstadoVersion | null; tiene_solicitudes: boolean }

export async function listarProcesos(db: DB): Promise<ProcesoListaRow[]> {
  // Solo columnas: nunca los documentos enteros (§12, techo de filas y peso). Los estados se derivan
  // en la vista (§4.1): una fila por proceso, sin bajar todas las solicitudes.
  const filas = (await selectAllRows('procesos_lista', db.from('procesos_lista')
    .select('id, nombre, codigo, prefijo, client_id, cliente, project_id, a3, numero_asis, numero_tobe, updated_at, estado_asis, estado_tobe, tiene_solicitudes', { count: 'exact' })
    .order('updated_at', { ascending: false }).order('id'))) as FilaLista[]
  return filas.map(f => ({ id: f.id, nombre: f.nombre ?? '', codigo: f.codigo, prefijo: f.prefijo, cliente: f.cliente,
    clientId: f.client_id, a3: f.a3, projectId: f.project_id, numeroAsis: f.numero_asis, numeroTobe: f.numero_tobe,
    estadoAsis: f.estado_asis, estadoTobe: f.estado_tobe, tieneSolicitudes: f.tiene_solicitudes, updatedAt: f.updated_at }))
}

/** `clientId` es nullable porque `projects.client_id` lo es. Un A3 sin cliente no lo ofrece el
 *  diálogo (filtra por igualdad contra el cliente elegido) ni lo aceptaría `crearProceso`, así que
 *  no hace falta descartarlo aquí: se queda y el filtro hace su trabajo. */
export type ProyectoVinculable = { id: string; code: string; titulo: string; clientId: string | null }

/** Los A3 que ofrece el desplegable de «Nuevo proceso» (§5.5). Query propia y NO `getProjects` de
 *  lib/data/projects.ts: aquella no pasa por selectAllRows ni desempata, así que pasados los 1000
 *  proyectos PostgREST truncaría en silencio (§12) y el desplegable perdería opciones sin avisar —y
 *  como se ordena ascendente, perdería los códigos MÁS ALTOS. `getProjects` no se toca porque la
 *  comparte /proyectos. */
export async function proyectosParaVincular(db: DB): Promise<ProyectoVinculable[]> {
  const filas = await selectAllRows('projects', db.from('projects')
    .select('id, code, titulo, client_id', { count: 'exact' })
    .order('code').order('id'))
  return filas.map(f => ({ id: f.id, code: f.code, titulo: f.titulo, clientId: f.client_id }))
}

export type ProcesoCargado = { id: string; clientId: string; projectId: string | null; prefijo: string; rev: number
  documento: ProcesoDoc; numeros: { asis: number; tobe: number | null }; estados: { asis: EstadoVersion; tobe: EstadoVersion | null }
  haySolicitudes: boolean; updatedAt: string }

/** El documento guardado, leído con la forma de tipos.ts (Task 4.6c). Cualquier miembro puede escribir
 *  `documento` sin pasar por la acción (UPDATE de authenticated + RLS), así que lo guardado puede tener
 *  cualquier forma, y una rara dejaba el editor sin abrirse para todos. El To-Be lo deciden las columnas
 *  (§4.1: numero_tobe null = no hay To-Be). Lo descartado se avisa en el log del servidor, sin contenido:
 *  solo rutas (claves de actividad y nombres de campo). */
function documentoLeido(id: string, crudo: unknown, numeroTobe: number | null): ProcesoDoc {
  const { documento, descartes } = leerDocumento(crudo, numeroTobe !== null)
  if (descartes.length) console.warn(`[kaze] proceso ${id}: documento con otra forma, leído sin ${descartes.length} cosa(s)`, descartes.slice(0, 20))
  return documento
}

export async function obtenerProceso(db: DB, id: string): Promise<ProcesoCargado | null> {
  const { data: f, error } = await db.from('procesos').select('id, client_id, project_id, prefijo, rev, documento, numero_asis, numero_tobe, updated_at').eq('id', id).maybeSingle()
  if (error) throw error
  if (!f) return null
  const sols = await solicitudesDe(db, id)
  return { id: f.id, clientId: f.client_id, projectId: f.project_id, prefijo: f.prefijo, rev: f.rev,
    documento: documentoLeido(f.id, f.documento, f.numero_tobe), numeros: { asis: f.numero_asis, tobe: f.numero_tobe },
    estados: estados(sols, f.numero_asis, f.numero_tobe), haySolicitudes: sols.length > 0, updatedAt: f.updated_at }
}

export async function crearProceso(db: DB, userId: string, a: { clientId: string; projectId: string | null; nombre: string }) {
  const nombre = a.nombre.trim()
  if (!nombre || nombre.length > 200) throw new ErrorDeDominio('El nombre es obligatorio (máx. 200 caracteres)')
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
  | { ok: false; motivo: 'caracteres' }
  | { ok: false; motivo: 'no_existe' }

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** Lo que el editor inyecta en cada versión y NO es del documento (§4.3): el número vive en
 *  numero_asis/numero_tobe y el resto se deriva de las solicitudes (§6.2). «Al guardar, lo descarta». */
const INFO_DE_VERSION = ['numero', 'estado', 'aprobacion', 'historial'] as const
/** Copia de una versión sin INFO_DE_VERSION. Lo que no es un objeto pasa tal cual. Se aplica a la
 *  versión que llega Y a la guardada antes de compararlas: un documento guardado con esos campos
 *  (datos anteriores, el seed) no debe verse «cambiado» en una versión bloqueada. */
function sinInfo(m: unknown): unknown {
  if (!esObjeto(m)) return m
  const copia = { ...m }
  for (const k of INFO_DE_VERSION) delete copia[k]
  return copia
}
/** En el JSON serializado: un escape de U+0000 o de un surrogate (JSON.stringify solo escapa los que
 *  van sin pareja) que no sea texto escrito a mano, es decir, no precedido de una barra escapada. jsonb
 *  rechaza los dos: sin esta guardia el UPDATE lanzaba en vez de responder. */
const ESCAPE_NO_ADMITIDO = /(?:^|[^\\])(?:\\\\)*\\u(?:0000|d[89a-f][0-9a-f]{2})/i

type Preparado = { ok: true; documento: ProcesoDoc } | { ok: false; motivo: 'estructura' | 'caracteres' }
/** El documento exactamente como quedaría guardado, o por qué no se puede guardar.
 *  - Pasa por JSON primero: es lo que viaja a PostgREST. Así la guardia de §5.4 compara lo que se
 *    ESCRIBIRÍA y no lo que llegó (`[undefined]` y `[]` dan el mismo JSON canónico, pero se guarda `[null]`).
 *  - Texto que jsonb no admite (ESCAPE_NO_ADMITIDO) → 'caracteres'.
 *  - `versiones` y `versiones.asis` deben ser objetos: sin ellos, el guardado borraba el As-Is (o
 *    lanzaba un TypeError en vez de responder).
 *  - `versiones.tobe` ausente (undefined) equivale a null y se guarda como null; si está, es un objeto.
 *  - Quita de cada versión número, estado, aprobación e historial (sinInfo).
 *  - Task 4.6c: todo lo demás, con la forma de tipos.ts (`leerDocumento`). Un descarte es 'estructura':
 *    un documento que el editor no puede pintar dejaba el proceso inservible para todos. Lo que solo
 *    falta se completa (datos anteriores a un campo) y se guarda completo. */
export function documentoParaGuardar(entrada: unknown): Preparado {
  let json: string | undefined
  try { json = JSON.stringify(entrada) } catch { return { ok: false, motivo: 'estructura' } }   // BigInt, ciclos
  if (json === undefined) return { ok: false, motivo: 'estructura' }
  if (ESCAPE_NO_ADMITIDO.test(json)) return { ok: false, motivo: 'caracteres' }
  const d: unknown = JSON.parse(json)
  if (!esObjeto(d) || !esObjeto(d.versiones) || !esObjeto(d.versiones.asis)) return { ok: false, motivo: 'estructura' }
  const versiones = d.versiones
  versiones.tobe ??= null
  if (versiones.tobe !== null && !esObjeto(versiones.tobe)) return { ok: false, motivo: 'estructura' }
  for (const v of VERSIONES) versiones[v] = sinInfo(versiones[v])
  const { documento, descartes } = leerDocumento(d)
  if (descartes.length) return { ok: false, motivo: 'estructura' }
  return { ok: true, documento }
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
 *  Reintento propio (se perdió la respuesta): el guardado entró si ultimo_guardado es su guardadoId, y
 *  se responde ok con el rev actual. El reintento puede traer una copia MÁS NUEVA que la que entró (la
 *  cola de lib/captura/guardado.ts reintenta con lo último y el mismo id): lo guardado sigue siendo lo
 *  del primer intento, y lo nuevo sale en el siguiente guardado de la cola, con id nuevo y este rev.
 *  Las funciones SQL que suben el rev ponen ultimo_guardado = null, así que un reintento posterior a
 *  un envío o a una versión nueva da conflicto y trae el documento vigente.
 *
 *  Solo escribe documento, rev, ultimo_guardado y updated_by: nunca numero_asis/numero_tobe (tampoco
 *  podría: no hay grant de UPDATE sobre esas columnas para authenticated). */
export async function guardarProceso(db: DB, userId: string, a: { id: string; documento: ProcesoDoc; revEsperada: number; guardadoId: string }): Promise<ResultadoGuardado> {
  const preparado = documentoParaGuardar(a.documento)
  if (!preparado.ok) return { ok: false, motivo: preparado.motivo }
  const { documento } = preparado
  const leer = async () => {
    const { data, error } = await db.from('procesos').select('rev, documento, numero_asis, numero_tobe, ultimo_guardado').eq('id', a.id).maybeSingle()
    if (error) throw error
    return data
  }
  const actual = await leer()
  if (!actual) return { ok: false, motivo: 'no_existe' }
  if (actual.rev === a.revEsperada) {
    if ((actual.numero_tobe === null) !== (documento.versiones.tobe === null)) return { ok: false, motivo: 'estructura' }
    const e = estados(await solicitudesDe(db, a.id), actual.numero_asis, actual.numero_tobe)
    const guardadas = obj(obj(actual.documento).versiones)
    for (const v of VERSIONES) {
      const est = e[v]
      if (!est || !bloqueada(est)) continue
      // Lo que llega se compara con la versión guardada LEÍDA como al cargar (Task 4.6c): el editor
      // recibió esa lectura, así que si lo guardado tenía basura o le faltaban campos, devolverla sin
      // tocar no es un cambio. Y la lectura es determinista: dos lecturas de lo mismo son iguales.
      const crudo = sinInfo(guardadas[v])
      if (!mismoJson(documento.versiones[v], leerVersion(crudo).version)) return { ok: false, motivo: 'bloqueada', version: v }
      // Una versión bloqueada no se reescribe, ni siquiera para limpiarla: queda exactamente como estaba
      // (si faltaba, sigue faltando; JSON omite el undefined).
      documento.versiones[v] = crudo as Version
    }
    const { data, error } = await db.from('procesos')
      .update({ documento: documento as never, rev: a.revEsperada + 1, ultimo_guardado: a.guardadoId, updated_by: userId })
      .eq('id', a.id).eq('rev', a.revEsperada).select('rev')
    if (error) throw error
    if (data.length === 1) return { ok: true, rev: data[0].rev }
  }
  const ahora = await leer()
  if (!ahora) return { ok: false, motivo: 'no_existe' }
  if (ahora.ultimo_guardado === a.guardadoId) return { ok: true, rev: ahora.rev }
  // El editor reemplaza su copia por este documento sin recargar: va leído como en obtenerProceso.
  return { ok: false, motivo: 'conflicto', rev: ahora.rev, documento: documentoLeido(a.id, ahora.documento, ahora.numero_tobe) }
}

async function exigirA3DelCliente(db: DB, clientId: string, projectId: string) {
  const { data, error } = await db.from('projects').select('client_id').eq('id', projectId).maybeSingle()
  if (error) throw error
  if (!data || data.client_id !== clientId) throw new ErrorDeDominio('El proyecto A3 no es de ese cliente')
}
/** §5.5. El par cliente/A3 se escribe siempre entero. Un projectId ausente (undefined) es «sin A3»,
 *  no «sin cambios»: supabase-js omite del UPDATE las claves undefined, así que el A3 anterior —de
 *  otro cliente, si el cliente cambia— se quedaba vinculado sin pasar por la validación. */
export async function cambiarVinculos(db: DB, id: string, a: { clientId: string; projectId: string | null }) {
  const projectId = a.projectId ?? null
  if (projectId !== null) await exigirA3DelCliente(db, a.clientId, projectId)
  const { data, error } = await db.from('procesos').update({ client_id: a.clientId, project_id: projectId }).eq('id', id).select('id')
  if (error) throw error
  if (!data.length) throw new ErrorDeDominio('El proceso no existe')
}

async function exigirSinEnvios(db: DB, id: string) {
  const { count, error } = await db.from('aprobacion_solicitudes').select('id', { count: 'exact', head: true }).eq('proceso_id', id)
  if (error) throw error
  if (count) throw new ErrorDeDominio('El prefijo ya no se puede cambiar: los códigos salieron en un envío')
}
export type ResultadoPrefijo = { ok: true; rev: number } | { ok: false; motivo: 'conflicto'; rev: number }
/** §5.6. El prefijo se cambia hasta el primer envío, y el cambio sube el rev: así un envío y un cambio
 *  de prefijo no se cruzan. aprobacion_enviar bloquea el proceso y exige su rev, y este UPDATE exige
 *  el rev esperado: si el envío entró entre la comprobación y el UPDATE, el UPDATE no toca filas y la
 *  relectura encuentra la solicitud; si el cambio entró antes, el envío con el rev viejo responde 'rev'.
 *  Formato inválido, proceso inexistente o ya enviado → lanza (mensajes para la interfaz). Otro rev sin
 *  envíos (p. ej. un autoguardado) → conflicto con el rev actual. El editor vacía antes su cola de
 *  guardado (`cola.ahoraMismo()`), pasa `cola.rev` y con la respuesta hace `cola.fijarRev(rev)`. */
export async function cambiarPrefijo(db: DB, id: string, prefijo: string, revEsperada: number): Promise<ResultadoPrefijo> {
  const p = prefijo.trim().toUpperCase()
  if (!/^[A-Z0-9]{2,4}$/.test(p)) throw new ErrorDeDominio('El prefijo lleva de 2 a 4 letras o números')
  await exigirSinEnvios(db, id)
  const { data, error } = await db.from('procesos').update({ prefijo: p, rev: revEsperada + 1 }).eq('id', id).eq('rev', revEsperada).select('rev')
  if (error) throw error
  if (data.length === 1) return { ok: true, rev: data[0].rev }
  const { data: ahora, error: e2 } = await db.from('procesos').select('rev').eq('id', id).maybeSingle()
  if (e2) throw e2
  if (!ahora) throw new ErrorDeDominio('El proceso no existe')
  await exigirSinEnvios(db, id)
  return { ok: false, motivo: 'conflicto', rev: ahora.rev }
}
/** Decisión 2026-09-26 (revisión de la 2.1): `aprobacion_solicitudes.proceso_id` es `on delete restrict`:
 *  un proceso que pasó por aprobación se conserva como evidencia. El 23503 se traduce a un mensaje. */
export async function eliminarProceso(db: DB, id: string) {
  const { error } = await db.from('procesos').delete().eq('id', id)
  if (error?.code === '23503') throw new ErrorDeDominio('Este proceso ya pasó por aprobación: se conserva como evidencia y no se puede eliminar.')
  if (error) throw error
}
