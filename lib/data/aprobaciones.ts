/* Aprobación, lado del miembro (§6.1, §6.6, §5.7). La usan las server actions del editor.

   Cada función recibe DOS clientes:
   - `db`: la sesión del miembro. Con él se lee (RLS): lo que el miembro no puede leer no existe para
     esta capa. Un autenticado sin perfil en kaze.profiles (CMS, HUB) no lee nada y recibe 'no_existe'.
   - `admin`: la clave de servicio. Solo para las funciones SQL de 20260924000002, que ejecuta
     únicamente service_role. Se llama a una función SOLO después de comprobar con `db` que el miembro
     puede leer lo que va a tocar: la clave de servicio salta la RLS y sin esa comprobación bastaría
     un id para registrar, retirar o versionar lo ajeno.

   Las funciones SQL son la autoridad (validan bajo bloqueo); lo que se comprueba aquí antes es para
   no llegar a ellas con algo que ya se sabe rechazado, o para devolver un código más útil. Sus
   respuestas se traducen a tipos cerrados: un código que no está en la lista lanza (sería un
   desacuerdo entre esta capa y la migración, no algo que la interfaz sepa mostrar). */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'
import type { VersionId } from '@/lib/captura/tipos'
import { selectAllRows } from '@/lib/data/query'
import { obtenerProceso } from '@/lib/data/procesos'
import {
  reglasEnvio, personasDeSeleccion,
  type Bloqueo, type Decision as DecisionPersona, type Etapa, type EstadoSolicitud, type Seleccion,
} from '@/lib/captura/aprobacion'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { crearTobe as crearTobeModelo } from '@/lib/captura/modelo'
import { armarFotografia } from '@/lib/captura/fotografia'
import { sanearSvg } from '@/lib/captura/svg'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'

type DB = SupabaseClient<Database>
export type { Bloqueo, Seleccion }

/* ---------- lectura de las respuestas de las funciones ---------- */

type ObjetoJson = { [clave: string]: Json | undefined }
function objetoDe(data: Json, fn: string): ObjetoJson {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error(`${fn}: respuesta inesperada`)
  return data
}
/** `v` si es uno de `codigos`; si no, lanza (desacuerdo con la migración). */
function codigoDe<T extends string>(v: unknown, codigos: readonly T[], fn: string): T {
  const c = codigos.find(x => x === v)
  if (c === undefined) throw new Error(`${fn}: código inesperado ${JSON.stringify(v)}`)
  return c
}

async function puedeLeer(db: DB, tabla: 'procesos' | 'aprobacion_solicitudes', id: string): Promise<boolean> {
  const { data, error } = await db.from(tabla).select('id').eq('id', id).maybeSingle()
  if (error) throw error
  return data !== null
}

/* ---------- enviar a revisión (§6.1 paso 2) ---------- */

/** Lo que devuelve aprobacion_enviar como error. */
const ERRORES_ENVIO_SQL = ['invalido', 'no_existe', 'sin_version', 'rev', 'abierta', 'aprobada', 'sin_final', 'vobo_vacio', 'repetidos'] as const
/** - `rev`: el proceso cambió desde el rev que mandó el editor (recargar).
 *  - `sin_version`: la versión no existe (To-Be sin crear).
 *  - `abierta`: ya hay una solicitud en revisión de esa versión. `aprobada`: esa versión y número ya
 *    están aprobados (hay que crear la siguiente, §5.7).
 *  - `sin_final`, `vobo_vacio`, `repetidos`: la función los vuelve a comprobar bajo bloqueo; aquí
 *    normalmente llegan antes como `bloqueos`.
 *  - `diagrama`: el SVG del cliente no se pudo sanear (decisión 2026-09-25: error visible, no un envío
 *    silencioso sin diagrama).
 *  - `invalido`: entrada mal formada (una persona de la selección que no está en el documento, un
 *    remitente sin nombre o sin correo, un contacto con más de 200 caracteres de nombre, más de 100
 *    personas, una fotografía de más de 2 MB…). */
export type ErrorEnvio = typeof ERRORES_ENVIO_SQL[number] | 'diagrama'
export type ResultadoEnvio =
  | { ok: true; solicitudId: string; rev: number }
  | { ok: false; bloqueos: Bloqueo[] }
  | { ok: false; error: ErrorEnvio }

export type DatosEnvio = {
  procesoId: string; version: VersionId
  /** El rev que tiene el editor tras terminar su guardado pendiente. */
  rev: number
  seleccion: Seleccion
  /** Lo que renderizó bpmn.io en el navegador (no confiable: se sanea aquí). null = sin diagrama. */
  svg: string | null
  /** El usuario de la sesión: su id de perfil, el nombre del perfil y el correo de su cuenta. */
  remitente: { id: string; nombre: string; correo: string }
}

/** Relee el documento GUARDADO (no confía en el del cliente), vuelve a aplicar las reglas de envío con
 *  los errores del diagrama calculados aquí, arma la fotografía, sanea el SVG, calcula códigos y
 *  hashes y llama a aprobacion_enviar, que crea la solicitud y sube el rev en una transacción. */
export async function enviarARevision(db: DB, admin: DB, a: DatosEnvio): Promise<ResultadoEnvio> {
  const p = await obtenerProceso(db, a.procesoId)
  if (!p) return { ok: false, error: 'no_existe' }
  // El documento que se revisa y se fotografía es el de ESTE rev; la función exige el mismo bajo
  // bloqueo, así que lo que se envía es exactamente lo que se revisó aquí.
  if (p.rev !== a.rev) return { ok: false, error: 'rev' }
  const numero = a.version === 'asis' ? p.numeros.asis : p.numeros.tobe
  const m = p.documento.versiones[a.version]
  if (!m || numero === null) return { ok: false, error: 'sin_version' }
  // Solo se envía desde borrador o cambios (§6.1): antes que los bloqueos, que no dirían nada útil.
  const estado = p.estados[a.version]
  if (estado === 'revision') return { ok: false, error: 'abierta' }
  if (estado === 'aprobado') return { ok: false, error: 'aprobada' }
  // personasDeSeleccion descarta en silencio un id que no está en el documento: se enviaría a menos
  // personas de las que el analista eligió (o a nadie de una etapa). Con el rev al día, el editor
  // tiene este mismo documento, así que un id desconocido es una selección mal armada.
  const elegidos = a.seleccion.final.concat(a.seleccion.conVobo ? a.seleccion.vobo : [])
  const ids = new Set(p.documento.participantes.map(c => c.id))
  if (!elegidos.every(id => ids.has(id))) return { ok: false, error: 'invalido' }

  const errores = revisarDiagrama(p.documento, m, generarBPMN(p.documento, m, {})).errores.length
  const { bloqueos } = reglasEnvio(p.documento, m, a.seleccion, errores)
  if (bloqueos.length) return { ok: false, bloqueos }
  let svg: string | null = null
  try { svg = a.svg ? sanearSvg(a.svg) : null } catch { return { ok: false, error: 'diagrama' } }

  // La función rechaza un nombre que quede vacío tras trim; personasDeSeleccion solo cambia por
  // «Sin nombre» el que está vacío del todo (tieneValor('  ') es true).
  const personas = personasDeSeleccion(p.documento, p.prefijo, a.seleccion)
    .map(x => ({ ...x, nombre: x.nombre.trim() || 'Sin nombre', codigo_hash: hashCodigo(x.codigo) }))
  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: a.procesoId, p_version: a.version, p_rev: a.rev, p_con_vobo: a.seleccion.conVobo, p_token: nuevoToken(),
    p_fotografia: armarFotografia(p.documento, a.version, numero) as never, p_svg: svg as never,
    p_remitente_nombre: a.remitente.nombre, p_remitente_correo: a.remitente.correo, p_enviada_por: a.remitente.id,
    p_personas: personas as never,
  })
  if (error) throw error
  const r = objetoDe(data, 'aprobacion_enviar')
  if (r.error !== undefined) return { ok: false, error: codigoDe(r.error, ERRORES_ENVIO_SQL, 'aprobacion_enviar') }
  if (typeof r.solicitud !== 'string' || typeof r.rev !== 'number') throw new Error('aprobacion_enviar: respuesta inesperada')
  return { ok: true, solicitudId: r.solicitud, rev: r.rev }
}

/* ---------- seguimiento ---------- */

export type PersonaVista = {
  id: string; etapa: Etapa; orden: number; contacto_num: number; nombre: string
  cargo: string | null; area: string | null; correo: string | null
  /** El código tal como se envió: el correo se rearma con él (§6.8). El hash nunca sale de la base. */
  codigo: string
  decision: DecisionPersona; comentario: string | null; respondida_at: string | null; via: 'enlace' | 'manual' | null
}
export type SolicitudVista = {
  id: string; version: VersionId; numero: number; ronda: number
  /** Para rearmar el enlace del correo (§6.8). */
  enlace_token: string
  estado: EstadoSolicitud; con_vobo: boolean; remitente_nombre: string; enviada_at: string; cerrada_at: string | null
  personas: PersonaVista[]
}

const ETAPAS = ['vobo', 'final'] as const
const DECISIONES = ['pendiente', 'aprobado', 'cambios'] as const
const VIAS = ['enlace', 'manual'] as const
const VERSIONES = ['asis', 'tobe'] as const
const ESTADOS = ['revision', 'aprobada', 'cambios', 'retirada'] as const

/** Las solicitudes del proceso con sus personas. Orden: As-Is antes que To-Be y, en cada versión, de
 *  la más nueva a la más vieja (número desc, ronda desc): así la primera de una versión es la última
 *  enviada, también cuando hay más de un número. Las personas, visto bueno primero y por `orden`. */
export async function leerAprobaciones(db: DB, procesoId: string): Promise<SolicitudVista[]> {
  const sols = await selectAllRows('aprobacion_solicitudes', db.from('aprobacion_solicitudes')
    .select('id, version, numero, ronda, enlace_token, estado, con_vobo, remitente_nombre, enviada_at, cerrada_at', { count: 'exact' })
    .eq('proceso_id', procesoId)
    .order('version').order('numero', { ascending: false }).order('ronda', { ascending: false }).order('id'))
  if (!sols.length) return []
  const pers = await selectAllRows('aprobacion_personas', db.from('aprobacion_personas')
    .select('id, solicitud_id, etapa, orden, contacto_num, nombre, cargo, area, correo, codigo, decision, comentario, respondida_at, via', { count: 'exact' })
    .in('solicitud_id', sols.map(s => s.id))
    .order('etapa', { ascending: false }).order('orden').order('id'))
  const fn = 'leerAprobaciones'
  return sols.map(s => ({
    id: s.id, version: codigoDe(s.version, VERSIONES, fn), numero: s.numero, ronda: s.ronda, enlace_token: s.enlace_token,
    estado: codigoDe(s.estado, ESTADOS, fn), con_vobo: s.con_vobo, remitente_nombre: s.remitente_nombre,
    enviada_at: s.enviada_at, cerrada_at: s.cerrada_at,
    personas: pers.filter(x => x.solicitud_id === s.id).map(x => ({
      id: x.id, etapa: codigoDe(x.etapa, ETAPAS, fn), orden: x.orden, contacto_num: x.contacto_num, nombre: x.nombre,
      cargo: x.cargo, area: x.area, correo: x.correo, codigo: x.codigo, decision: codigoDe(x.decision, DECISIONES, fn),
      comentario: x.comentario, respondida_at: x.respondida_at, via: x.via === null ? null : codigoDe(x.via, VIAS, fn),
    })),
  }))
}

/* ---------- registro a mano y retiro (§6.6) ---------- */

const RESULTADOS_REGISTRO = ['ok', 'no_existe', 'cerrada', 'persona', 'ya_respondio', 'invalido', 'comentario', 'comentario_largo', 'etapa', 'fecha'] as const
/** El texto de aprobacion_registrar. `fecha`: día mal formado, anterior al día del envío, posterior a
 *  hoy o, en la etapa final, anterior al día del último visto bueno (días de Bogotá). */
export type ResultadoRegistro = typeof RESULTADOS_REGISTRO[number]

/** 'AAAA-MM-DD' → mediodía de ese día en Bogotá (UTC−5 todo el año: sin horario de verano desde
 *  1993), como instante ISO. null si no es un día real del calendario: sin esta guardia, un
 *  '2026-02-30' rompería con una excepción del cast a timestamptz en vez de responder 'fecha'. */
function mediodiaEnBogota(dia: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia)
  if (!m) return null
  const [anio, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const f = new Date(Date.UTC(anio, mes - 1, d, 12 + 5))
  if (f.getUTCFullYear() !== anio || f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== d) return null
  return f.toISOString()
}

export type DatosRegistro = {
  solicitudId: string; personaId: string; decision: 'aprobado' | 'cambios'; comentario?: string | null
  /** Día declarado de la respuesta, 'AAAA-MM-DD' (día de Bogotá). */
  fecha: string
  /** Quién lo registra (perfil de la sesión): queda en registrada_por. */
  userId: string
}

/** Registra a mano la respuesta de una persona pendiente (via 'manual'). Antes comprueba con la
 *  sesión que la solicitud se puede leer y que la persona es de ella. */
export async function registrarManual(db: DB, admin: DB, a: DatosRegistro): Promise<ResultadoRegistro> {
  if (!(await puedeLeer(db, 'aprobacion_solicitudes', a.solicitudId))) return 'no_existe'
  const { data: per, error: e } = await db.from('aprobacion_personas').select('id')
    .eq('id', a.personaId).eq('solicitud_id', a.solicitudId).maybeSingle()
  if (e) throw e
  if (!per) return 'persona'
  const fecha = mediodiaEnBogota(a.fecha)
  if (fecha === null) return 'fecha'
  const { data, error } = await admin.rpc('aprobacion_registrar', {
    p_solicitud: a.solicitudId, p_persona: a.personaId, p_decision: a.decision, p_comentario: (a.comentario ?? null) as never,
    p_via: 'manual', p_registrada_por: a.userId, p_fecha: fecha,
  })
  if (error) throw error
  return codigoDe(data, RESULTADOS_REGISTRO, 'aprobacion_registrar')
}

const RESULTADOS_RETIRO = ['ok', 'no_existe', 'no_abierta'] as const
export type ResultadoRetiro = typeof RESULTADOS_RETIRO[number]

/** Retira de revisión: la solicitud queda `retirada` y la versión vuelve a borrador (§6.2). */
export async function retirar(db: DB, admin: DB, solicitudId: string): Promise<ResultadoRetiro> {
  if (!(await puedeLeer(db, 'aprobacion_solicitudes', solicitudId))) return 'no_existe'
  const { data, error } = await admin.rpc('aprobacion_retirar', { p_solicitud: solicitudId })
  if (error) throw error
  return codigoDe(data, RESULTADOS_RETIRO, 'aprobacion_retirar')
}

/* ---------- To-Be y versión siguiente (§5.7) ---------- */

const ERRORES_VERSION_SQL = ['invalido', 'no_existe', 'rev', 'estado', 'documento'] as const
/** - `rev`: el proceso cambió desde el rev del editor (recargar).
 *  - `estado`: la versión siguiente solo se crea desde revisión o aprobado.
 *  - `ya_existe`: el To-Be ya estaba creado.
 *  - `documento`: el documento guardado no tiene `versiones` (no se puede poner el To-Be).
 *  El editor recarga el proceso tras un ok (el documento ya no viaja en la respuesta). */
export type ErrorVersion = typeof ERRORES_VERSION_SQL[number] | 'ya_existe'
export type ResultadoVersion = { ok: true; numero: number; rev: number } | { ok: false; error: ErrorVersion }

function resultadoVersion(data: Json): ResultadoVersion {
  const fn = 'crear_version_siguiente'
  const r = objetoDe(data, fn)
  if (r.error !== undefined) return { ok: false, error: codigoDe(r.error, ERRORES_VERSION_SQL, fn) }
  if (typeof r.numero !== 'number' || typeof r.rev !== 'number') throw new Error(`${fn}: respuesta inesperada`)
  return { ok: true, numero: r.numero, rev: r.rev }
}

/** «Crear As-Is v2 para editar» (o To-Be vN+1): desde revisión o aprobado; una solicitud abierta queda
 *  retirada. No toca el documento (p_tobe null). */
export async function crearVersionSiguiente(db: DB, admin: DB, a: { procesoId: string; version: VersionId; rev: number }): Promise<ResultadoVersion> {
  if (!(await puedeLeer(db, 'procesos', a.procesoId))) return { ok: false, error: 'no_existe' }
  const { data, error } = await admin.rpc('crear_version_siguiente', {
    p_proceso: a.procesoId, p_version: a.version, p_rev: a.rev, p_tobe: null as never,
  })
  if (error) throw error
  return resultadoVersion(data)
}

/** «+ Crear To-Be desde el As-Is»: arma el modelo To-Be con crearTobe() sobre el As-Is GUARDADO en
 *  este rev y lo pasa como p_tobe. La función, bajo bloqueo y con el mismo rev, lo escribe solo en
 *  versiones.tobe (jsonb_set): nunca reescribe el As-Is ni el resumen. */
export async function crearTobe(db: DB, admin: DB, a: { procesoId: string; rev: number }): Promise<ResultadoVersion> {
  const p = await obtenerProceso(db, a.procesoId)
  if (!p) return { ok: false, error: 'no_existe' }
  // El To-Be se copia del As-Is de ESTE rev; la función exige el mismo rev bajo bloqueo.
  if (p.rev !== a.rev) return { ok: false, error: 'rev' }
  // Con numero_tobe puesto, la función tomaría la llamada por «To-Be siguiente». La columna manda
  // (§4.1: null = no hay To-Be).
  if (p.numeros.tobe !== null) return { ok: false, error: 'ya_existe' }
  const { data, error } = await admin.rpc('crear_version_siguiente', {
    p_proceso: a.procesoId, p_version: 'tobe', p_rev: a.rev, p_tobe: crearTobeModelo(p.documento.versiones.asis) as never,
  })
  if (error) throw error
  return resultadoVersion(data)
}
