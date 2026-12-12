/* Aprobación, lado público (§6.3–6.5): la capa de datos de /aprobar/[token].

   Quien aprueba no tiene cuenta y la página no tiene sesión: cada función recibe `admin`, el cliente
   con la clave de servicio, que salta la RLS. Por eso TODA la seguridad está aquí, en qué se consulta
   y qué se devuelve, y no depende de que el llamador (la página y sus acciones) haga su parte:
   - Se valida la forma de todo lo que llega (token, código, decisión, comentario) ANTES de tocar la
     base: lo que no tiene forma válida no llega a ella.
   - El código hace falta también para LEER. paginaAprobar y responderConAcceso reciben el valor de la
     cookie de acceso y la verifican aquí (firma, vencimiento, que sea de la solicitud de ESTE token y
     de una persona de ella): la identidad sale solo de esa cookie, nunca de un id que mande el cliente.
     aprobacion_registrar revalida estado, etapa y `pendiente` bajo bloqueo.
   - Se devuelve solo lo que se pinta, armado campo a campo: ni filas, ni ids, ni correos, ni códigos,
     ni hashes, ni el `enlace_token`, ni la fotografía cruda (el contenido se calcula aquí).
   - Una solicitud retirada se ve como un enlace que no existe: no se distingue una de otra.
   - Las respuestas de las funciones SQL (20260924000002) y los valores de columnas con `check` se
     traducen con listas cerradas: uno que no está en la lista lanza (sería un desacuerdo con la
     migración, no algo que la página sepa mostrar).
   - `secreto` es KAZE_APROBAR_SECRETO: ausente o corto, las tres funciones lanzan con cualquier entrada
     (es un error de configuración del servidor, no algo del usuario).

   identificar devuelve la solicitud y la persona para que el servidor firme la cookie; la acción no
   debe mandarlas al navegador. Sin `server-only`: la importan la página y sus acciones (que sí lo son)
   y los tests. Los topes (MAX_CODIGO, MAX_COMENTARIO) viven en lib/captura/aprobacion.ts, que es lógica
   pura: así los comparten los componentes de cliente sin arrastrar node:crypto. */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/database.types'
import type { VersionId } from '@/lib/captura/tipos'
import { TOKEN_RE, hashCodigo, hashIp } from '@/lib/aprobar/hash'
import { exigirSecreto, leerAcceso, mismoTestigo, testigoDe, MAX_COOKIES_ACCESO, TESTIGO_RE } from '@/lib/aprobar/firma'
import {
  etapaAbierta, normalizarCodigo, MAX_CODIGO, MAX_COMENTARIO, type Decision, type Etapa, type EstadoSolicitud,
} from '@/lib/captura/aprobacion'
import { contenidoPublico, leerFotografia, type ContenidoPublico } from '@/lib/captura/fotografia'
import { selectAllRows } from '@/lib/data/query'

type DB = SupabaseClient<Database>

/* ---------- forma de lo que llega ---------- */

/** Un uuid como lo escribe Postgres (minúsculas), igual que el que acepta la cookie de acceso. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
const esToken = (v: unknown): v is string => typeof v === 'string' && TOKEN_RE.test(v)

/** `length` de Postgres cuenta caracteres (puntos de código), no unidades UTF-16: aquí se cuentan
 *  igual (un emoji es 1, no 2). La primera comparación evita recorrer el texto en el caso común. */
const largoMayorQue = (s: string, max: number): boolean => s.length > max && [...s].length > max
/** U+0000, que un `text` de Postgres no guarda. */
const NUL = String.fromCharCode(0)

/* ---------- traducción con listas cerradas ---------- */

const VERSIONES = ['asis', 'tobe'] as const
const ESTADOS = ['revision', 'aprobada', 'cambios', 'retirada'] as const
const ESTADOS_CERRADOS = ['aprobada', 'cambios', 'retirada'] as const
const ETAPAS = ['vobo', 'final'] as const
const DECISIONES = ['pendiente', 'aprobado', 'cambios'] as const

/** 55P03 (lock_not_available): se agotó el `lock_timeout` de 2 s esperando a otra escritura de la misma
 *  solicitud. No es un fallo del usuario ni un bug: nada cambió y reintentar suele funcionar, así que sale
 *  como un código más («ocupado») en vez de una excepción, que en Next sería la página de error. */
const esOcupado = (error: { code?: string } | null): boolean => error?.code === '55P03'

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

/* ---------- lecturas internas ---------- */

type SolicitudDelEnlace = { id: string; estado: EstadoSolicitud; version: VersionId; numero: number }

/** La solicitud del token (sin las columnas pesadas), o null si no existe. Con cualquier estado. */
async function leerSolicitudPublica(admin: DB, token: string): Promise<SolicitudDelEnlace | null> {
  const { data, error } = await admin.from('aprobacion_solicitudes')
    .select('id, estado, version, numero').eq('enlace_token', token).maybeSingle()
  if (error) throw error
  if (!data) return null
  const fn = 'leerSolicitudPublica'
  return { id: data.id, estado: codigoDe(data.estado, ESTADOS, fn), version: codigoDe(data.version, VERSIONES, fn), numero: data.numero }
}

/** Lo que la página muestra de quien responde: su nombre y cargo («Hola, Marta Ríos (Analista
 *  contable)»), su etapa, su respuesta si ya respondió y si su etapa está abierta. Sin correo, código,
 *  hash, `via` ni ids. */
export type PersonaPublica = {
  nombre: string; cargo: string | null; etapa: Etapa; decision: Decision
  comentario: string | null; respondidaAt: string | null
  /** false solo para la etapa final mientras falten vistos buenos (§6.5, orden de etapas). */
  etapaAbierta: boolean
}

/** La persona `persona` de la solicitud `solicitud`, o null si no es de ella. Lo que se muestra se lee
 *  solo de ella (consulta acotada a su id Y a la solicitud); de las demás, solo etapa y decisión, que es
 *  lo que decide si su etapa está abierta. */
async function personaPublica(admin: DB, solicitud: string, persona: string): Promise<PersonaPublica | null> {
  // La cookie ya se verificó, pero su uuid se valida igual: uno mal formado no debe llegar a un cast.
  if (!esUuid(solicitud) || !esUuid(persona)) return null
  const { data: yo, error } = await admin.from('aprobacion_personas')
    .select('nombre, cargo, etapa, decision, comentario, respondida_at')
    .eq('id', persona).eq('solicitud_id', solicitud).maybeSingle()
  if (error) throw error
  if (!yo) return null
  const todas = await selectAllRows('aprobacion_personas', admin.from('aprobacion_personas')
    .select('etapa, decision', { count: 'exact' }).eq('solicitud_id', solicitud))
  const fn = 'personaPublica'
  const etapa = codigoDe(yo.etapa, ETAPAS, fn)
  const vistas = todas.map(p => ({ etapa: codigoDe(p.etapa, ETAPAS, fn), decision: codigoDe(p.decision, DECISIONES, fn) }))
  return {
    nombre: yo.nombre, cargo: yo.cargo, etapa, decision: codigoDe(yo.decision, DECISIONES, fn),
    comentario: yo.comentario, respondidaAt: yo.respondida_at, etapaAbierta: etapaAbierta(vistas, etapa),
  }
}

const PREFIJO_SVG = 'data:image/svg+xml;base64,'

/* ---------- el contenido, calculado una vez por solicitud (Task 7.6, nota de la 4.6c) ----------
   contenidoPublico narra el proceso entero: con un documento hostil tarda ~1,2 s, y la página lo pedía en
   CADA vista. La fotografía de una solicitud es inmutable (solo la escribe aprobacion_enviar, y solo
   service_role escribe la tabla), así que su contenido se calcula una vez y se guarda aquí, en memoria del
   proceso del servidor, por id de solicitud (un uuid: no se reutiliza).
   - Solo guarda lo CALCULADO. No decide nada: se consulta después de leer la solicitud por su token y de
     verificar la cookie, y el estado, la persona y el SVG se siguen leyendo en cada vista.
   - Lo guardado se congela (Object.freeze en profundidad): lo comparten las vistas de todos, y una que lo
     cambiara cambiaría las de los demás.
   - Dos primeras vistas a la vez esperan el mismo cálculo (una sola lectura de la fotografía).
   - Acotado (TOPES_CONTENIDOS): 64 solicitudes y ~16 M caracteres en total, estimados al congelar (el heap
     real es ~4,5× la estimación: ~70 MB). Se descarta la usada hace más tiempo; un contenido de más de 4 M
     no se guarda (cada vista lo recalcula: así uno enorme no echa a todos los demás).
   - Se suelta el de una solicitud en cuanto la página la ve cerrada o retirada: ya nadie lo va a leer.
   En un despliegue con varias instancias (Vercel), cada una tiene la suya y la primera vista de cada una lo
   calcula: es una caché, no un almacén. */
/** Los topes de la caché. Constantes en la práctica: solo los tests los cambian (y los devuelven). */
export const TOPES_CONTENIDOS = { solicitudes: 64, caracteres: 16_000_000, porEntrada: 4_000_000 }
const contenidos = new Map<string, { contenido: ContenidoPublico; tamano: number }>()
let contenidosTamano = 0
const calculando = new Map<string, Promise<ContenidoPublico>>()

/** Congela `x` en profundidad y devuelve su tamaño aproximado (caracteres de sus textos y claves, más 8 por
 *  valor). El contenido es JSON puro (objetos, arrays, textos, números, booleanos y null): sin ciclos. */
function congelar(x: unknown): number {
  if (typeof x === 'string') return x.length + 8
  if (x === null || typeof x !== 'object') return 8
  let n = 8
  for (const [k, v] of Object.entries(x)) n += k.length + congelar(v)
  Object.freeze(x)
  return n
}

function guardarContenido(solicitud: string, contenido: ContenidoPublico) {
  const tamano = congelar(contenido)
  if (tamano > TOPES_CONTENIDOS.porEntrada || contenidos.has(solicitud)) return
  contenidos.set(solicitud, { contenido, tamano })
  contenidosTamano += tamano
  // Un Map recorre en orden de inserción: el primero es el usado hace más tiempo.
  for (const [k, v] of contenidos) {
    if (contenidos.size <= TOPES_CONTENIDOS.solicitudes && contenidosTamano <= TOPES_CONTENIDOS.caracteres) break
    contenidos.delete(k)
    contenidosTamano -= v.tamano
  }
}

/** Suelta el contenido guardado de `solicitud`, si lo hay. */
function soltarContenido(solicitud: string) {
  const g = contenidos.get(solicitud)
  if (!g) return
  contenidos.delete(solicitud)
  contenidosTamano -= g.tamano
}

/** true si el contenido de `solicitud` está guardado (para los tests y para diagnosticar). */
export function contenidoGuardado(solicitud: string): boolean {
  return contenidos.has(solicitud)
}

/** El contenido de la solicitud `solicitud` (con el acceso ya comprobado): el guardado o, la primera vez,
 *  calculado desde su fotografía (leída por lista blanca). */
function contenidoDe(admin: DB, solicitud: string): Promise<ContenidoPublico> {
  const guardado = contenidos.get(solicitud)
  if (guardado) {
    contenidos.delete(solicitud)          // al final: es el usado más recientemente
    contenidos.set(solicitud, guardado)
    return Promise.resolve(guardado.contenido)
  }
  const enCurso = calculando.get(solicitud)
  if (enCurso) return enCurso
  const p = (async () => {
    const { data, error } = await admin.from('aprobacion_solicitudes').select('fotografia').eq('id', solicitud).single()
    if (error) throw error
    const contenido = contenidoPublico(leerFotografia(data.fotografia))
    guardarContenido(solicitud, contenido)
    return contenido
  })()
  calculando.set(solicitud, p)
  // Se quita al terminar, bien o mal (un error no se guarda: la siguiente vista lo vuelve a intentar).
  p.then(() => calculando.delete(solicitud), () => calculando.delete(solicitud))
  return p
}

/** Lo que se pinta de la solicitud `solicitud` (ya leída por su token, con el acceso comprobado): el
 *  contenido calculado de su fotografía y, leídos en cada vista, el SVG, el remitente y la fecha. */
async function contenidoDeSolicitud(admin: DB, solicitud: string) {
  const [contenido, { data, error }] = await Promise.all([
    contenidoDe(admin, solicitud),
    admin.from('aprobacion_solicitudes').select('diagrama_svg, remitente_nombre, enviada_at').eq('id', solicitud).single(),
  ])
  if (error) throw error
  return {
    contenido,
    // El SVG saneado, para un <img> (§6.5: nunca servido como image/svg+xml ni insertado en el DOM).
    svgDataUrl: data.diagrama_svg ? PREFIJO_SVG + Buffer.from(data.diagrama_svg, 'utf8').toString('base64') : null,
    // Nombre de quien envió (nunca su correo).
    remitente: data.remitente_nombre, enviadaAt: data.enviada_at,
  }
}

/* ---------- la página ---------- */

/** Lo que la página pinta de /aprobar/[token]:
 *  - `enlace`: el token no tiene forma de token, no existe o su solicitud fue retirada (a propósito
 *    iguales: «el enlace no es válido o fue retirado»);
 *  - `cerrada`: la ronda se cerró porque alguien pidió cambios, o el proceso quedó aprobado;
 *  - `pideCodigo`: no hay cookie de acceso que valga para ESTA solicitud y una persona de ella;
 *  - `abierta`: quien se identificó y lo que revisa. */
export type PaginaAprobar =
  | { tipo: 'enlace' }
  | { tipo: 'cerrada'; estado: 'cambios' | 'aprobada' }
  | { tipo: 'pideCodigo' }
  | {
      tipo: 'abierta'; persona: PersonaPublica; version: VersionId; numero: number
      /** El relato, el SIPOC y los anexos, calculados en el servidor desde la fotografía (§6.4). */
      contenido: ContenidoPublico
      /** `data:image/svg+xml;base64,…` para un `<img>`; null si la solicitud no lleva diagrama. */
      svgDataUrl: string | null
      /** Quién envió (su nombre) y cuándo. */
      remitente: string; enviadaAt: string
      /** El testigo de la cookie con la que se pintó (testigoDe): «Tu respuesta» lo devuelve al responder, y si la
       *  cookie del navegador ya es otra (otro código en otra pestaña), no se registra nada. Opaco: sin ids. */
      testigo: string
    }
/** El valor de la cookie de acceso, o todos los que llegaron en el orden de la cabecera (valoresDeAcceso, de
 *  lib/aprobar/firma.ts); undefined si no vino ninguno. Se miran como mucho MAX_COOKIES_ACCESO. */
export type ValoresCookie = string | readonly string[] | undefined
const valoresDe = (c: ValoresCookie): readonly string[] => (typeof c === 'string' ? [c] : c ?? []).slice(0, MAX_COOKIES_ACCESO)

export type DatosPagina = {
  /** El segmento de la URL /aprobar/[token]. */
  token: string
  /** Los valores de la cookie de acceso (lib/aprobar/firma.ts). */
  cookie: ValoresCookie
  /** KAZE_APROBAR_SECRETO, tal cual del entorno. */
  secreto: string | undefined
  /** El instante con el que se juzga el vencimiento de la cookie (por defecto, ahora). */
  ahora?: number
}

/** La página de /aprobar/[token]. Sin cookie válida no se lee más que el estado de la solicitud: la
 *  persona, la fotografía y el SVG, solo después de verificar el acceso. Con varias cookies, vale, de las que
 *  verifican para esta solicitud y son de una persona de ella, la que vence más tarde (la última que firmó el
 *  servidor); con el mismo vencimiento, la primera en el orden de la cabecera. Las demás no cuentan. No «la primera»
 *  a secas (Task 7.8, 7.6-N1): una plantada desde un subdominio hermano con el dominio del apex y la misma ruta
 *  ANTES de que la víctima se identifique le llega al servidor delante de la suya, también tras re-identificarse (el
 *  navegador conserva la fecha de creación de la cookie que reemplaza), y la página saludaría al plantador. */
export async function paginaAprobar(admin: DB, a: DatosPagina): Promise<PaginaAprobar> {
  const secreto = exigirSecreto(a.secreto)
  if (!esToken(a.token)) return { tipo: 'enlace' }
  const sol = await leerSolicitudPublica(admin, a.token)
  // Cerrada o retirada: su contenido ya no lo va a leer nadie.
  if (sol && sol.estado !== 'revision') soltarContenido(sol.id)
  if (!sol || sol.estado === 'retirada') return { tipo: 'enlace' }
  if (sol.estado !== 'revision') return { tipo: 'cerrada', estado: sol.estado }
  // El sort es estable: con el mismo vencimiento queda el orden de la cabecera.
  const candidatas = valoresDe(a.cookie).flatMap(valor => {
    const acceso = leerAcceso(secreto, valor, { solicitud: sol.id }, a.ahora)
    return acceso ? [{ valor, acceso }] : []
  }).sort((x, y) => y.acceso.vence - x.acceso.vence)
  for (const { valor, acceso } of candidatas) {
    const persona = await personaPublica(admin, sol.id, acceso.persona)
    if (!persona) continue
    const c = await contenidoDeSolicitud(admin, sol.id)
    return {
      tipo: 'abierta', persona, version: sol.version, numero: sol.numero,
      contenido: c.contenido, svgDataUrl: c.svgDataUrl, remitente: c.remitente, enviadaAt: c.enviadaAt,
      testigo: testigoDe(secreto, valor),
    }
  }
  return { tipo: 'pideCodigo' }
}

/* ---------- identificarse con el código ---------- */

const ERRORES_IDENTIFICAR = ['enlace', 'cerrada', 'intentos', 'codigo', 'invalido'] as const
/** - `enlace`: el token no tiene forma de token, no existe o su solicitud fue retirada.
 *  - `cerrada`: la ronda ya no está en revisión (pidieron cambios o quedó aprobada); cuál, lo dice la
 *    página al recargarse.
 *  - `intentos`: demasiados códigos fallidos en 15 min (10 desde esa IP o 50 en total, por proceso).
 *  - `codigo`: el código no es de esta solicitud, o no tiene forma de código.
 *  - `ocupado`: se agotó el lock_timeout esperando a otra escritura de la misma solicitud. Es
 *    REINTENTABLE: no cambió nada y volver a intentarlo suele funcionar.
 *  - `invalido`: la función recibió algo mal formado (un bug del servidor, no algo del usuario). */
export type ErrorIdentificar = typeof ERRORES_IDENTIFICAR[number] | 'ocupado'
export type ResultadoIdentificar =
  | { ok: true; solicitud: string; persona: string }
  | { ok: false; error: ErrorIdentificar }
export type DatosIdentificar = {
  /** Llegan tal cual del formulario (no confiables). */
  token: unknown; codigo: unknown
  /** La IP de quien intenta (ipDelCliente, lib/aprobar/ip.ts). Solo viaja su hash. */
  ip: string
  /** KAZE_APROBAR_SECRETO, tal cual del entorno. */
  secreto: string | undefined
}

/** Busca la persona del código en la solicitud del token (aprobacion_identificar). Los intentos
 *  fallidos se cuentan en la base, por proceso. En ok devuelve la solicitud y la persona para que el
 *  servidor firme la cookie de acceso: no son para el navegador. */
export async function identificar(admin: DB, a: DatosIdentificar): Promise<ResultadoIdentificar> {
  // Lo primero: un secreto ausente o corto es un error de configuración del servidor y lanza con
  // cualquier entrada, no solo cuando llega un código bien formado.
  const ipHash = hashIp(a.ip, exigirSecreto(a.secreto))
  if (!esToken(a.token)) return { ok: false, error: 'enlace' }
  if (typeof a.codigo !== 'string') return { ok: false, error: 'codigo' }
  const codigo = a.codigo.trim()
  // Un código que se normaliza a vacío no es de nadie (aprobacion_enviar los rechaza).
  if (codigo.length > MAX_CODIGO || normalizarCodigo(codigo) === '') return { ok: false, error: 'codigo' }
  const { data, error } = await admin.rpc('aprobacion_identificar', {
    p_token: a.token, p_codigo_hash: hashCodigo(codigo), p_ip_hash: ipHash,
  })
  if (esOcupado(error)) return { ok: false, error: 'ocupado' }
  if (error) throw error
  const fn = 'aprobacion_identificar'
  const r = objetoDe(data, fn)
  if (r.error !== undefined) {
    const e = codigoDe(r.error, ERRORES_IDENTIFICAR, fn)
    if (e !== 'cerrada') return { ok: false, error: e }
    // La SQL dice el estado; aquí se valida con lista cerrada y no sale: una retirada es un enlace que
    // no existe, y de las otras basta con que están cerradas.
    return codigoDe(r.estado, ESTADOS_CERRADOS, fn) === 'retirada' ? { ok: false, error: 'enlace' } : { ok: false, error: 'cerrada' }
  }
  const { solicitud, persona } = r
  if (!esUuid(solicitud) || !esUuid(persona)) throw new Error(`${fn}: respuesta inesperada`)
  return { ok: true, solicitud, persona }
}

/* ---------- responder ---------- */

/** - `enlace`: el token no tiene forma de token, no existe o su solicitud fue retirada.
 *  - `cerrada`: la ronda ya no está en revisión.
 *  - `sesion`: no hay cookie de acceso que valga para esta solicitud y una persona de ella (hay que
 *    volver a escribir el código).
 *  - `otro_codigo`: hay una cookie que vale, pero no es la de la página que responde (el testigo no casa):
 *    en este navegador se escribió otro código, quizá en otra pestaña. No se registró nada; hay que recargar.
 *  - `ya_respondio`: la respuesta es definitiva; `etapa`: etapa final con vistos buenos pendientes.
 *  - `comentario`: pidió cambios sin decir cuáles; `comentario_largo`: más de MAX_COMENTARIO caracteres.
 *  - `ocupado`: se agotó el lock_timeout esperando a otra escritura de la misma solicitud. Es
 *    REINTENTABLE: no se registró nada y volver a enviar la respuesta suele funcionar.
 *  - `invalido`: decisión desconocida o comentario que no es texto o que Postgres no admite. */
export type ResultadoRespuesta =
  | 'ok' | 'enlace' | 'cerrada' | 'sesion' | 'otro_codigo' | 'ya_respondio' | 'etapa' | 'comentario' | 'comentario_largo' | 'ocupado' | 'invalido'
export type DatosRespuesta = {
  /** Llegan tal cual de la acción (no confiables). `testigo` es el que entregó la página (PaginaAprobar). */
  token: unknown; decision: unknown; comentario: unknown; testigo: unknown
  /** Los valores de la cookie de acceso. */
  cookie: ValoresCookie
  /** KAZE_APROBAR_SECRETO, tal cual del entorno. */
  secreto: string | undefined
  /** El instante con el que se juzga el vencimiento de la cookie (por defecto, ahora). */
  ahora?: number
  /** Task 7.6b · Se llama solo si la respuesta quedó registrada ('ok'), con el id de la solicitud de la cookie
   *  verificada (nunca con algo de la petición): la acción deja con él los correos para después de responder. */
  alResponder?: (solicitud: string) => void
}

type FormaRespuesta =
  | { ok: true; decision: 'aprobado' | 'cambios'; comentario: string }
  | { ok: false; error: 'invalido' | 'comentario' | 'comentario_largo' }

/** La forma de la respuesta, sin tocar la base. */
function formaDeRespuesta(decision: unknown, comentario: unknown): FormaRespuesta {
  if (decision !== 'aprobado' && decision !== 'cambios') return { ok: false, error: 'invalido' }
  if (comentario !== undefined && comentario !== null && typeof comentario !== 'string') return { ok: false, error: 'invalido' }
  const texto = typeof comentario === 'string' ? comentario : ''
  // Lo que Postgres no admite: U+0000 en un text, y un surrogate suelto (no es UTF-8 válido). Sin esto,
  // la RPC lanzaría en vez de responder.
  if (texto.includes(NUL) || !texto.isWellFormed()) return { ok: false, error: 'invalido' }
  if (largoMayorQue(texto, MAX_COMENTARIO)) return { ok: false, error: 'comentario_largo' }
  // trim de JS quita también saltos de línea y tabuladores (el de Postgres solo espacios): un comentario
  // hecho solo de blancos no dice qué cambiar.
  if (decision === 'cambios' && !texto.trim()) return { ok: false, error: 'comentario' }
  return { ok: true, decision, comentario: texto }
}

/** Los textos de aprobacion_registrar por el enlace, y lo que ve la página de cada uno. */
const RESPUESTA_DE = {
  ok: 'ok', cerrada: 'cerrada', ya_respondio: 'ya_respondio', etapa: 'etapa', invalido: 'invalido',
  comentario: 'comentario', comentario_largo: 'comentario_largo',
  // La solicitud desapareció entre la lectura por token y el registro: como un enlace que no existe.
  no_existe: 'enlace',
  // La persona de la cookie no es de esta solicitud: como sin cookie. No se registró nada.
  persona: 'sesion',
} as const satisfies Record<string, ResultadoRespuesta>
const RESULTADOS_REGISTRAR = Object.keys(RESPUESTA_DE) as (keyof typeof RESPUESTA_DE)[]

/** Registra la respuesta de quien tiene la cookie de acceso de esta solicitud (via 'enlace', sin
 *  registrador ni fecha declarada: la fecha es ahora). Es definitiva: una segunda respuesta devuelve
 *  `ya_respondio`. Orden: la forma (sin tocar la base), la solicitud del token, la cookie, y el registro,
 *  que revalida estado, persona, etapa y `pendiente` bajo bloqueo.
 *  La cookie que cuenta es la que verifica para esta solicitud Y cuyo testigo es el que devolvió la página: la
 *  identidad sale solo de la cookie, y el testigo del cliente solo se compara (en tiempo constante). Con cookies
 *  válidas pero ninguna de esa página → `otro_codigo`, sin registrar nada. */
export async function responderConAcceso(admin: DB, a: DatosRespuesta): Promise<ResultadoRespuesta> {
  const secreto = exigirSecreto(a.secreto)
  if (!esToken(a.token)) return 'enlace'
  const forma = formaDeRespuesta(a.decision, a.comentario)
  if (!forma.ok) return forma.error
  if (typeof a.testigo !== 'string' || !TESTIGO_RE.test(a.testigo)) return 'invalido'
  const sol = await leerSolicitudPublica(admin, a.token)
  if (!sol || sol.estado === 'retirada') return 'enlace'
  if (sol.estado !== 'revision') return 'cerrada'
  const validos = valoresDe(a.cookie).flatMap(valor => {
    const acceso = leerAcceso(secreto, valor, { solicitud: sol.id }, a.ahora)
    return acceso ? [{ valor, acceso }] : []
  })
  if (!validos.length) return 'sesion'
  const acceso = validos.find(v => mismoTestigo(testigoDe(secreto, v.valor), a.testigo))?.acceso
  if (!acceso) return 'otro_codigo'
  if (!esUuid(acceso.persona)) return 'sesion'
  // Que la persona sea de esta solicitud lo comprueba aprobacion_registrar bajo su bloqueo ('persona',
  // que aquí es 'sesion'): no hace falta otra consulta.
  const { data, error } = await admin.rpc('aprobacion_registrar', {
    p_solicitud: sol.id, p_persona: acceso.persona, p_decision: forma.decision,
    p_comentario: (forma.comentario || null) as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never,
  })
  if (esOcupado(error)) return 'ocupado'
  if (error) throw error
  const r = RESPUESTA_DE[codigoDe(data, RESULTADOS_REGISTRAR, 'aprobacion_registrar')]
  if (r === 'ok') a.alResponder?.(sol.id)
  // Si la cerraron entre la lectura por token y el registro, «cerrada» puede ser en realidad un retiro,
  // que no se distingue de un enlace inexistente: se relee el estado para no delatarlo.
  if (r !== 'cerrada') return r
  const ahora = await leerSolicitudPublica(admin, a.token)
  return !ahora || ahora.estado === 'retirada' ? 'enlace' : 'cerrada'
}
