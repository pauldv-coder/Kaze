/* Aprobación, lado del miembro (§6.1, §6.6, §5.7). La usan las server actions del editor.

   Cada función recibe DOS clientes:
   - `db`: la sesión del miembro. Con él se lee (RLS): lo que el miembro no puede leer no existe para
     esta capa. Un autenticado sin perfil en kaze.profiles (CMS, HUB) no lee nada y recibe 'no_existe'.
     La atribución (remitente de un envío, registrador de una respuesta a mano) también sale de esta
     sesión (auth.getUser() y su fila de profiles), nunca de un parámetro.
   - `admin`: la clave de servicio. Solo para las funciones SQL de 20260924000002, que ejecuta
     únicamente service_role. Se llama a una función SOLO después de comprobar con `db` que el miembro
     puede leer lo que va a tocar: la clave de servicio salta la RLS y sin esa comprobación bastaría
     un id para registrar, retirar o versionar lo ajeno.

   Las funciones SQL son la autoridad (validan bajo bloqueo); lo que se comprueba aquí antes es para
   no llegar a ellas con algo que ya se sabe rechazado, o para devolver un código más útil. Sus
   respuestas se traducen a tipos cerrados: un código que no está en la lista lanza (sería un
   desacuerdo entre esta capa y la migración, no algo que la interfaz sepa mostrar). */
import { isAuthApiError, isAuthSessionMissingError, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'
import type { VersionId } from '@/lib/captura/tipos'
import { selectAllRows } from '@/lib/data/query'
import { obtenerProceso } from '@/lib/data/procesos'
import {
  reglasEnvio, personasDeSeleccion, MAX_PERSONAS,
  type Bloqueo, type Decision as DecisionPersona, type Etapa, type EstadoSolicitud, type Seleccion,
} from '@/lib/captura/aprobacion'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { crearTobe as crearTobeModelo } from '@/lib/captura/modelo'
import { armarFotografia, leerFotografia, type Fotografia } from '@/lib/captura/fotografia'
import { sanearSvg } from '@/lib/captura/svg'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { ERRORES_CORREO, type ErrorCorreo, type EstadoCorreo } from '@/lib/correo/estado'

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
/** Si la sesión de `db` ve la solicitud (RLS): lo que se comprueba antes de usar la clave de servicio sobre ella. */
export const solicitudVisible = (db: DB, solicitudId: string): Promise<boolean> => puedeLeer(db, 'aprobacion_solicitudes', solicitudId)

/** El usuario de la sesión de `db`, o null si no hay sesión válida. Un fallo que no sea «sin sesión»
 *  o un rechazo del servidor de auth (p. ej. la red) lanza: no es lo mismo que no tener sesión. */
async function usuarioDeSesion(db: DB): Promise<User | null> {
  const { data, error } = await db.auth.getUser()
  if (error && !isAuthSessionMissingError(error) && !isAuthApiError(error)) throw error
  return data.user
}

/* ---------- límites de aprobacion_enviar (20260924000002) ---------- */

/** Personas por solicitud (`jsonb_array_length(p_personas) not between 1 and 100`). Definido en
 *  lib/captura/aprobacion.ts: la pestaña Aprobación lo usa en el navegador (Task 7.1). */
export { MAX_PERSONAS }
/** Caracteres por campo de cada persona (`length(x->>'nombre') <= 200`…). `length` de Postgres cuenta
 *  caracteres (puntos de código), no unidades UTF-16: aquí se cuentan igual. */
export const MAX_CAMPO_PERSONA = { nombre: 200, cargo: 200, area: 200, correo: 320 } as const
export type CampoPersona = keyof typeof MAX_CAMPO_PERSONA
/** Tope de la función para la fotografía: `pg_column_size(p_fotografia) > 2097152` (§6.5, 2 MB). */
export const MAX_FOTOGRAFIA_SQL = 2 * 1024 * 1024
/** pg_column_size mide el jsonb binario, que no es el texto JSON: cada valor lleva una cabecera de
 *  4 bytes (JEntry) y los números van como numeric, pero sin comillas, comas ni dos puntos. Medido
 *  (2026-09-26) contra `JSON.stringify` en UTF-8: semilla 1,110; grande 1,096; 3000 actividades
 *  vacías 1,067; 3000 con tiempos numéricos 1,113. Con 1,25 queda holgura para contenido más
 *  «estructural»; solo algo patológico (miles de cadenas vacías en listas, ~1,33) podría pasar este
 *  tope y aun así chocar con el de la función, que sigue siendo la autoridad ('invalido'). */
const HOLGURA_JSONB = 1.25
/** Bytes UTF-8 de `JSON.stringify(fotografia)` que se admiten (≈ 1,6 MB). */
export const MAX_FOTOGRAFIA_JSON = Math.floor(MAX_FOTOGRAFIA_SQL / HOLGURA_JSONB)

const largoMayorQue = (s: string, max: number): boolean => s.length > max && [...s].length > max
const recortar = (s: string, n: number): string => [...s].slice(0, n).join('')
const bytesJson = (x: unknown): number => new TextEncoder().encode(JSON.stringify(x)).byteLength

/* ---------- enviar a revisión (§6.1 paso 2) ---------- */

/** Lo que devuelve aprobacion_enviar como error. */
const ERRORES_ENVIO_SQL = ['invalido', 'no_existe', 'sin_version', 'rev', 'abierta', 'aprobada', 'sin_final', 'vobo_vacio', 'repetidos'] as const
/** - `no_existe`: el proceso no existe o el miembro no lo puede leer; también sin sesión o sin perfil.
 *  - `rev`: el proceso cambió desde el rev que mandó el editor (recargar).
 *  - `sin_version`: la versión no existe (To-Be sin crear).
 *  - `abierta`: ya hay una solicitud en revisión de esa versión. `aprobada`: esa versión y número ya
 *    están aprobados (hay que crear la siguiente, §5.7).
 *  - `sin_final`, `vobo_vacio`, `repetidos`: la función los vuelve a comprobar bajo bloqueo; aquí
 *    normalmente llegan antes como `bloqueos`.
 *  - `diagrama`: el SVG del cliente falta (null o vacío) o no se pudo sanear (decisión 2026-09-25: error
 *    visible, no un envío silencioso sin diagrama; spec §6.5, revisión de la 7.1: sin SVG no se envía).
 *  - `documento_grande`: la fotografía pasa de MAX_FOTOGRAFIA_JSON.
 *  - `ocupado`: otra escritura del mismo proceso retuvo el bloqueo hasta agotar el lock_timeout de 2 s (55P03). Reintentable.
 *  - `invalido`: entrada mal formada que el analista no provoca: una persona de la selección que no
 *    está en el documento, un remitente sin nombre o sin correo (o que pasa de 200/320)… */
export type ErrorEnvio = typeof ERRORES_ENVIO_SQL[number] | 'diagrama' | 'documento_grande' | 'ocupado'
/** Los bloqueos de reglasEnvio (§6.1) y `demasiadas_personas` (más de MAX_PERSONAS elegidas). */
export type BloqueoEnvio = Bloqueo | 'demasiadas_personas'
/** Un dato de una persona elegida pasa del máximo de la función. `contacto`: su nombre, recortado
 *  a 60 caracteres; `campo`: el primero que pasa (nombre, cargo, área, correo); `maximo`: su tope. */
export type ErrorDatosPersona = { ok: false; error: 'datos_persona'; contacto: string; campo: CampoPersona; maximo: number }
export type ResultadoEnvio =
  | { ok: true; solicitudId: string; rev: number }
  | { ok: false; bloqueos: BloqueoEnvio[] }
  | { ok: false; error: ErrorEnvio }
  | ErrorDatosPersona

export type DatosEnvio = {
  procesoId: string; version: VersionId
  /** El rev que tiene el editor tras terminar su guardado pendiente. */
  rev: number
  seleccion: Seleccion
  /** Lo que renderizó bpmn.io en el navegador (no confiable: se sanea aquí). null o vacío: `diagrama` (no se envía
   *  sin diagrama). */
  svg: string | null
}

/** 55P03 (lock_not_available): se agotó el `lock_timeout` de 2 s de la función esperando a otra escritura del
 *  mismo proceso. Es esperable y reintentable: sale como un código (`ocupado`), no como excepción (que en la
 *  acción sería el mensaje genérico). Mismo patrón que lib/data/aprobacion-publica.ts. */
const esOcupado = (error: { code?: string } | null): boolean => error?.code === '55P03'

/** Remitente = el usuario de la sesión: su id, el nombre de su perfil (leído con la misma sesión) y
 *  el correo de su cuenta (§6.1: desaparecen «tus datos para las respuestas»). null sin sesión o sin
 *  perfil: sin perfil no es miembro de Kaze. */
async function remitenteDeSesion(db: DB): Promise<{ id: string; nombre: string; correo: string } | null> {
  const user = await usuarioDeSesion(db)
  if (!user) return null
  const { data: perfil, error } = await db.from('profiles').select('nombre').eq('id', user.id).maybeSingle()
  if (error) throw error
  if (!perfil) return null
  return { id: user.id, nombre: perfil.nombre, correo: user.email ?? '' }
}

/** Relee el documento GUARDADO (no confía en el del cliente), vuelve a aplicar las reglas de envío con
 *  los errores del diagrama calculados aquí, comprueba los límites de la función que el analista sí
 *  puede provocar, arma la fotografía, sanea el SVG, calcula códigos y hashes y llama a
 *  aprobacion_enviar, que crea la solicitud y sube el rev en una transacción. */
export async function enviarARevision(db: DB, admin: DB, a: DatosEnvio): Promise<ResultadoEnvio> {
  const remitente = await remitenteDeSesion(db)
  if (!remitente) return { ok: false, error: 'no_existe' }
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
  const bloqueos: BloqueoEnvio[] = reglasEnvio(p.documento, m, a.seleccion, errores).bloqueos
  if (elegidos.length > MAX_PERSONAS) bloqueos.push('demasiadas_personas')
  if (bloqueos.length) return { ok: false, bloqueos }

  // La función rechaza un nombre que quede vacío tras trim; personasDeSeleccion solo cambia por
  // «Sin nombre» el que está vacío del todo (tieneValor('  ') es true).
  const personas = personasDeSeleccion(p.documento, p.prefijo, a.seleccion)
    .map(x => ({ ...x, nombre: x.nombre.trim() || 'Sin nombre', codigo_hash: hashCodigo(x.codigo) }))
  // Lo que la función rechazaría como 'invalido' y sale de los contactos que escribió el analista:
  // se mide lo que viaja, en el orden del envío (visto bueno primero, como personasDeSeleccion).
  for (const x of personas) {
    const campo = (Object.keys(MAX_CAMPO_PERSONA) as CampoPersona[]).find(c => largoMayorQue(x[c], MAX_CAMPO_PERSONA[c]))
    if (campo) return { ok: false, error: 'datos_persona', contacto: recortar(x.nombre, 60), campo, maximo: MAX_CAMPO_PERSONA[campo] }
  }
  const fotografia = armarFotografia(p.documento, a.version, numero)
  if (bytesJson(fotografia) > MAX_FOTOGRAFIA_JSON) return { ok: false, error: 'documento_grande' }
  if (!a.svg) return { ok: false, error: 'diagrama' }
  let svg: string
  try { svg = sanearSvg(a.svg) } catch { return { ok: false, error: 'diagrama' } }

  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: a.procesoId, p_version: a.version, p_rev: a.rev, p_con_vobo: a.seleccion.conVobo, p_token: nuevoToken(),
    p_fotografia: fotografia as never, p_svg: svg as never,
    p_remitente_nombre: remitente.nombre, p_remitente_correo: remitente.correo, p_enviada_por: remitente.id,
    p_personas: personas as never,
  })
  if (esOcupado(error)) return { ok: false, error: 'ocupado' }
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
  /** Cuándo se cargó la respuesta (ordena quién cerró la ronda; respondida_at puede ser un día declarado). */
  registrada_at: string | null
}
/** Un correo automático de la solicitud (Task 7.6b): la fila de kaze.aprobacion_correos, sin el id del proveedor. */
export type CorreoVista = {
  clave: string; persona_id: string | null; estado: EstadoCorreo; error: ErrorCorreo | null
  reclamado_at: string; enviado_at: string | null; intentos: number
}
export type SolicitudVista = {
  id: string; version: VersionId; numero: number; ronda: number
  /** Para rearmar el enlace del correo (§6.8). */
  enlace_token: string
  estado: EstadoSolicitud; con_vobo: boolean; remitente_nombre: string
  /** A quien van los avisos del cierre (Task 7.6b): el panel lo nombra. */
  remitente_correo: string
  enviada_at: string; cerrada_at: string | null
  personas: PersonaVista[]
  correos: CorreoVista[]
}

const ETAPAS = ['vobo', 'final'] as const
const DECISIONES = ['pendiente', 'aprobado', 'cambios'] as const
const VIAS = ['enlace', 'manual'] as const
const VERSIONES = ['asis', 'tobe'] as const
const ESTADOS = ['revision', 'aprobada', 'cambios', 'retirada'] as const
const ESTADOS_CORREO = ['reclamado', 'enviado', 'error'] as const

/** Las solicitudes del proceso con sus personas. Orden: As-Is antes que To-Be y, en cada versión, de
 *  la más nueva a la más vieja (número desc, ronda desc): así la primera de una versión es la última
 *  enviada, también cuando hay más de un número. Las personas, visto bueno primero y por `orden`. */
export async function leerAprobaciones(db: DB, procesoId: string): Promise<SolicitudVista[]> {
  const sols = await selectAllRows('aprobacion_solicitudes', db.from('aprobacion_solicitudes')
    .select('id, version, numero, ronda, enlace_token, estado, con_vobo, remitente_nombre, remitente_correo, enviada_at, cerrada_at', { count: 'exact' })
    .eq('proceso_id', procesoId)
    .order('version').order('numero', { ascending: false }).order('ronda', { ascending: false }).order('id'))
  if (!sols.length) return []
  const pers = await selectAllRows('aprobacion_personas', db.from('aprobacion_personas')
    .select('id, solicitud_id, etapa, orden, contacto_num, nombre, cargo, area, correo, codigo, decision, comentario, respondida_at, via, registrada_at', { count: 'exact' })
    .in('solicitud_id', sols.map(s => s.id))
    .order('etapa', { ascending: false }).order('orden').order('id'))
  const cors = await selectAllRows('aprobacion_correos', db.from('aprobacion_correos')
    .select('solicitud_id, clave, persona_id, estado, error, reclamado_at, enviado_at, intentos', { count: 'exact' })
    .in('solicitud_id', sols.map(s => s.id))
    .order('clave').order('id'))
  const fn = 'leerAprobaciones'
  return sols.map(s => ({
    id: s.id, version: codigoDe(s.version, VERSIONES, fn), numero: s.numero, ronda: s.ronda, enlace_token: s.enlace_token,
    estado: codigoDe(s.estado, ESTADOS, fn), con_vobo: s.con_vobo, remitente_nombre: s.remitente_nombre,
    remitente_correo: s.remitente_correo, enviada_at: s.enviada_at, cerrada_at: s.cerrada_at,
    personas: pers.filter(x => x.solicitud_id === s.id).map(x => ({
      id: x.id, etapa: codigoDe(x.etapa, ETAPAS, fn), orden: x.orden, contacto_num: x.contacto_num, nombre: x.nombre,
      cargo: x.cargo, area: x.area, correo: x.correo, codigo: x.codigo, decision: codigoDe(x.decision, DECISIONES, fn),
      comentario: x.comentario, respondida_at: x.respondida_at, via: x.via === null ? null : codigoDe(x.via, VIAS, fn),
      registrada_at: x.registrada_at,
    })),
    correos: cors.filter(c => c.solicitud_id === s.id).map(c => ({
      clave: c.clave, persona_id: c.persona_id, estado: codigoDe(c.estado, ESTADOS_CORREO, fn),
      error: c.error === null ? null : codigoDe(c.error, ERRORES_CORREO, fn),
      reclamado_at: c.reclamado_at, enviado_at: c.enviado_at, intentos: c.intentos,
    })),
  }))
}

/** La fotografía de la solicitud (§6.4), leída con la sesión del miembro y por la lista blanca de
 *  `leerFotografia`. De ella sale la ficha del Word de una versión en revisión o aprobada (Task 6.3): la
 *  ficha del documento vivo se sigue editando (§5.4). null si no existe o el miembro no la puede leer. */
export async function leerFotografiaSolicitud(db: DB, solicitudId: string): Promise<Fotografia | null> {
  const { data, error } = await db.from('aprobacion_solicitudes').select('fotografia').eq('id', solicitudId).maybeSingle()
  if (error) throw error
  return data ? leerFotografia(data.fotografia) : null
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
}

/** Registra a mano la respuesta de una persona pendiente (via 'manual'). Antes comprueba con la
 *  sesión que la solicitud se puede leer y que la persona es de ella. Quien registra (registrada_por)
 *  es el usuario de esa misma sesión. */
export async function registrarManual(db: DB, admin: DB, a: DatosRegistro): Promise<ResultadoRegistro> {
  if (!(await puedeLeer(db, 'aprobacion_solicitudes', a.solicitudId))) return 'no_existe'
  const { data: per, error: e } = await db.from('aprobacion_personas').select('id')
    .eq('id', a.personaId).eq('solicitud_id', a.solicitudId).maybeSingle()
  if (e) throw e
  if (!per) return 'persona'
  const fecha = mediodiaEnBogota(a.fecha)
  if (fecha === null) return 'fecha'
  // Quien lee la solicitud con RLS es miembro (tiene perfil), así que existe en profiles.
  const user = await usuarioDeSesion(db)
  if (!user) return 'no_existe'
  const { data, error } = await admin.rpc('aprobacion_registrar', {
    p_solicitud: a.solicitudId, p_persona: a.personaId, p_decision: a.decision, p_comentario: (a.comentario ?? null) as never,
    p_via: 'manual', p_registrada_por: user.id, p_fecha: fecha,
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
 *  - `ocupado`: otra escritura del mismo proceso retuvo el bloqueo hasta agotar el lock_timeout de 2 s (55P03). Reintentable.
 *  El editor recarga el proceso tras un ok (el documento ya no viaja en la respuesta). */
export type ErrorVersion = typeof ERRORES_VERSION_SQL[number] | 'ya_existe' | 'ocupado'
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
  if (esOcupado(error)) return { ok: false, error: 'ocupado' }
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
  if (esOcupado(error)) return { ok: false, error: 'ocupado' }
  if (error) throw error
  return resultadoVersion(data)
}
