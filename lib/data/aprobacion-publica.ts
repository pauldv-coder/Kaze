/* Aprobación, lado público (§6.3–6.5): la capa de datos de /aprobar/[token].

   Quien aprueba no tiene cuenta y la página no tiene sesión: cada función recibe `admin`, el cliente
   con la clave de servicio, que salta la RLS. Por eso TODA la seguridad está aquí, en qué se consulta
   y qué se devuelve:
   - Se valida la forma de todo lo que llega (token, código, ids, decisión, comentario) ANTES de tocar
     la base: lo que no tiene forma válida no llega a ella.
   - Se devuelven objetos armados campo a campo, nunca filas: ni correos, ni códigos, ni hashes, ni el
     `enlace_token`, ni `via`, ni ids de otras personas.
   - Las respuestas de las funciones SQL (20260924000002) y los valores de columnas con `check` se
     traducen con listas cerradas: uno que no está en la lista lanza (sería un desacuerdo con la
     migración, no algo que la página sepa mostrar).

   La identidad (solicitud, persona) la pone el llamador desde la cookie firmada (lib/aprobar/firma.ts),
   nunca desde el cuerpo de la petición; aprobacion_registrar revalida estado, etapa y `pendiente` bajo
   bloqueo. Sin `server-only`: la importan la página y sus acciones (que sí lo son) y los tests. */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'
import type { VersionId } from '@/lib/captura/tipos'
import { TOKEN_RE, hashCodigo, hashIp } from '@/lib/aprobar/hash'
import {
  etapaAbierta, normalizarCodigo, type Decision, type Etapa, type EstadoSolicitud,
} from '@/lib/captura/aprobacion'
import { leerFotografia, type Fotografia } from '@/lib/captura/fotografia'
import { selectAllRows } from '@/lib/data/query'

type DB = SupabaseClient<Database>

/* ---------- forma de lo que llega ---------- */

/** Un uuid como lo escribe Postgres (minúsculas), igual que el que acepta la cookie de acceso. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
const esToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v)

/** Largo máximo de un código (el tope de aprobacion_enviar). */
export const MAX_CODIGO = 40
/** Largo máximo del comentario (el `check` de aprobacion_personas y aprobacion_registrar). */
export const MAX_COMENTARIO = 4000
/** `length` de Postgres cuenta caracteres (puntos de código), no unidades UTF-16: aquí se cuentan
 *  igual (un emoji es 1, no 2). La primera comparación evita recorrer el texto en el caso común. */
const largoMayorQue = (s: string, max: number): boolean => s.length > max && [...s].length > max

/* ---------- traducción con listas cerradas ---------- */

const VERSIONES = ['asis', 'tobe'] as const
const ESTADOS = ['revision', 'aprobada', 'cambios', 'retirada'] as const
const ESTADOS_CERRADOS = ['aprobada', 'cambios', 'retirada'] as const
const ETAPAS = ['vobo', 'final'] as const
const DECISIONES = ['pendiente', 'aprobado', 'cambios'] as const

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

/* ---------- la solicitud del enlace ---------- */

export type SolicitudPublica = { id: string; estado: EstadoSolicitud; version: VersionId; numero: number; conVobo: boolean }

/** La solicitud del token, o null si el token no tiene forma de token (sin tocar la base) o no existe.
 *  Con cualquier estado: la página decide qué mensaje mostrar para una cerrada. */
export async function leerSolicitudPublica(admin: DB, token: string): Promise<SolicitudPublica | null> {
  if (!esToken(token)) return null
  const { data, error } = await admin.from('aprobacion_solicitudes')
    .select('id, estado, version, numero, con_vobo').eq('enlace_token', token).maybeSingle()
  if (error) throw error
  if (!data) return null
  const fn = 'leerSolicitudPublica'
  return {
    id: data.id, estado: codigoDe(data.estado, ESTADOS, fn), version: codigoDe(data.version, VERSIONES, fn),
    numero: data.numero, conVobo: data.con_vobo,
  }
}

/* ---------- identificarse con el código ---------- */

const ERRORES_IDENTIFICAR = ['enlace', 'cerrada', 'intentos', 'codigo', 'invalido'] as const
/** - `enlace`: el token no tiene forma de token o no existe.
 *  - `cerrada`: la solicitud ya no está en revisión; `estado` dice por qué (retirada, cambios, aprobada).
 *  - `intentos`: demasiados códigos fallidos en 15 min (10 desde esa IP o 50 en total, por proceso).
 *  - `codigo`: el código no es de esta solicitud, o no tiene forma de código.
 *  - `invalido`: la función recibió algo mal formado (un bug del servidor, no algo del usuario). */
export type ErrorIdentificar = typeof ERRORES_IDENTIFICAR[number]
export type EstadoCerrada = typeof ESTADOS_CERRADOS[number]
export type ResultadoIdentificar =
  | { ok: true; solicitud: string; persona: string }
  | { ok: false; error: 'cerrada'; estado: EstadoCerrada }
  | { ok: false; error: Exclude<ErrorIdentificar, 'cerrada'> }
export type DatosIdentificar = {
  token: string; codigo: string
  /** La IP de quien intenta, tal como la vio el servidor. Solo viaja su hash. */
  ip: string
  /** El secreto del servidor (KAZE_APROBAR_SECRETO), ≥ 32 caracteres. */
  sal: string
}

/** Busca la persona del código en la solicitud del token (aprobacion_identificar). Los intentos
 *  fallidos se cuentan en la base, por proceso. Devuelve la solicitud y la persona para que el
 *  llamador firme la cookie de acceso; nada más de la persona. */
export async function identificar(admin: DB, a: DatosIdentificar): Promise<ResultadoIdentificar> {
  // Lo primero: una sal ausente o corta es un error de configuración del servidor y lanza con
  // cualquier entrada, no solo cuando llega un código bien formado.
  const ipHash = hashIp(a.ip, a.sal)
  if (!esToken(a.token)) return { ok: false, error: 'enlace' }
  if (typeof a.codigo !== 'string') return { ok: false, error: 'codigo' }
  const codigo = a.codigo.trim()
  // Un código que se normaliza a vacío no es de nadie (aprobacion_enviar los rechaza).
  if (codigo.length > MAX_CODIGO || normalizarCodigo(codigo) === '') return { ok: false, error: 'codigo' }
  const { data, error } = await admin.rpc('aprobacion_identificar', {
    p_token: a.token, p_codigo_hash: hashCodigo(codigo), p_ip_hash: ipHash,
  })
  if (error) throw error
  const fn = 'aprobacion_identificar'
  const r = objetoDe(data, fn)
  if (r.error !== undefined) {
    const e = codigoDe(r.error, ERRORES_IDENTIFICAR, fn)
    if (e === 'cerrada') return { ok: false, error: e, estado: codigoDe(r.estado, ESTADOS_CERRADOS, fn) }
    return { ok: false, error: e }
  }
  const { solicitud, persona } = r
  if (!esUuid(solicitud) || !esUuid(persona)) throw new Error(`${fn}: respuesta inesperada`)
  return { ok: true, solicitud, persona }
}

/* ---------- la persona identificada ---------- */

/** Lo que la página muestra de quien responde: su nombre y cargo («Hola, Marta Ríos (Analista
 *  contable)»), su etapa, su respuesta si ya respondió y si su etapa está abierta. Sin correo, código,
 *  hash, `via` ni ids. */
export type PersonaPublica = {
  nombre: string; cargo: string | null; etapa: Etapa; decision: Decision
  comentario: string | null; respondidaAt: string | null
  /** false solo para la etapa final mientras falten vistos buenos (§6.5, orden de etapas). */
  etapaAbierta: boolean
}

/** La persona `persona` de la solicitud `solicitud`, o null si no es de ella (o los ids no tienen
 *  forma de uuid, sin tocar la base). Una sola consulta: las personas de la solicitud, para calcular
 *  si la etapa está abierta; de las demás no sale nada. */
export async function personaPublica(admin: DB, solicitud: string, persona: string): Promise<PersonaPublica | null> {
  if (!esUuid(solicitud) || !esUuid(persona)) return null
  const filas = await selectAllRows('aprobacion_personas', admin.from('aprobacion_personas')
    .select('id, etapa, decision, nombre, cargo, comentario, respondida_at', { count: 'exact' })
    .eq('solicitud_id', solicitud))
  const yo = filas.find(p => p.id === persona)
  if (!yo) return null
  const fn = 'personaPublica'
  const todas = filas.map(p => ({ etapa: codigoDe(p.etapa, ETAPAS, fn), decision: codigoDe(p.decision, DECISIONES, fn) }))
  const etapa = codigoDe(yo.etapa, ETAPAS, fn)
  return {
    nombre: yo.nombre, cargo: yo.cargo, etapa, decision: codigoDe(yo.decision, DECISIONES, fn),
    comentario: yo.comentario, respondidaAt: yo.respondida_at, etapaAbierta: etapaAbierta(todas, etapa),
  }
}

/* ---------- responder ---------- */

const RESULTADOS_RESPUESTA = ['ok', 'no_existe', 'cerrada', 'persona', 'ya_respondio', 'invalido', 'comentario', 'comentario_largo', 'etapa'] as const
/** El texto de aprobacion_registrar por el enlace. `invalido`: decisión desconocida, comentario que no
 *  es texto o ids sin forma de uuid. `comentario`: pidió cambios sin decir cuáles. `comentario_largo`:
 *  más de MAX_COMENTARIO caracteres. `etapa`: etapa final con vistos buenos pendientes. `cerrada`: la
 *  solicitud ya no está en revisión. `persona`: la persona no es de esa solicitud. */
export type ResultadoRespuesta = typeof RESULTADOS_RESPUESTA[number]
/** `decision` y `comentario` llegan tal cual del formulario (no confiables); `solicitud` y `persona`,
 *  de la cookie firmada. */
export type DatosRespuesta = { solicitud: string; persona: string; decision: unknown; comentario: unknown }

/** Registra la respuesta de la persona por el enlace (via 'enlace', sin registrador ni fecha declarada:
 *  la fecha es ahora). Es definitiva: una segunda respuesta devuelve `ya_respondio`. */
export async function responder(admin: DB, a: DatosRespuesta): Promise<ResultadoRespuesta> {
  if (!esUuid(a.solicitud) || !esUuid(a.persona)) return 'invalido'
  if (a.decision !== 'aprobado' && a.decision !== 'cambios') return 'invalido'
  if (a.comentario !== undefined && a.comentario !== null && typeof a.comentario !== 'string') return 'invalido'
  const comentario = typeof a.comentario === 'string' ? a.comentario : ''
  if (largoMayorQue(comentario, MAX_COMENTARIO)) return 'comentario_largo'
  // trim de JS quita también saltos de línea y tabuladores (el de Postgres solo espacios): un comentario
  // hecho solo de blancos no dice qué cambiar.
  if (a.decision === 'cambios' && !comentario.trim()) return 'comentario'
  const { data, error } = await admin.rpc('aprobacion_registrar', {
    p_solicitud: a.solicitud, p_persona: a.persona, p_decision: a.decision, p_comentario: (comentario || null) as never,
    p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never,
  })
  if (error) throw error
  return codigoDe(data, RESULTADOS_RESPUESTA, 'aprobacion_registrar')
}

/* ---------- el contenido que se revisa ---------- */

export type ContenidoSolicitud = {
  /** La fotografía congelada al enviar, leída con lista blanca (§6.4). La página la pasa por
   *  contenidoPublico para pintarla. */
  fotografia: Fotografia
  /** Nombre de quien envió (nunca su correo). */
  remitente: string
  enviadaAt: string
  /** El SVG saneado del diagrama como `data:image/svg+xml;base64,…`, para un `<img>` (§6.5: nunca
   *  servido como image/svg+xml ni insertado en el DOM). null si la solicitud no lleva diagrama. */
  svgDataUrl: string | null
}

const PREFIJO_SVG = 'data:image/svg+xml;base64,'

/** Lo que se muestra de la solicitud `solicitud`. El llamador ya la leyó por su token y comprobó el
 *  acceso: un id mal formado o que no existe lanza. */
export async function contenidoDeSolicitud(admin: DB, solicitud: string): Promise<ContenidoSolicitud> {
  if (!esUuid(solicitud)) throw new Error('contenidoDeSolicitud: id de solicitud mal formado')
  const { data, error } = await admin.from('aprobacion_solicitudes')
    .select('fotografia, diagrama_svg, remitente_nombre, enviada_at').eq('id', solicitud).single()
  if (error) throw error
  return {
    fotografia: leerFotografia(data.fotografia), remitente: data.remitente_nombre, enviadaAt: data.enviada_at,
    svgDataUrl: data.diagrama_svg ? PREFIJO_SVG + Buffer.from(data.diagrama_svg, 'utf8').toString('base64') : null,
  }
}
