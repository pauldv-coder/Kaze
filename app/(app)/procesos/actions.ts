'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireMiembro } from '@/lib/auth/guards'
import {
  crearProceso, eliminarProceso, esErrorDeDominio, guardarProceso, obtenerProceso, cambiarVinculos, cambiarPrefijo,
  type ProcesoCargado, type ResultadoGuardado, type ResultadoPrefijo,
} from '@/lib/data/procesos'
import {
  crearTobe, crearVersionSiguiente, enviarARevision, leerAprobaciones, leerFotografiaSolicitud, registrarManual, retirar,
  solicitudVisible, type ResultadoEnvio, type ResultadoVersion, type SolicitudVista,
} from '@/lib/data/aprobaciones'
import { createAdminClient } from '@/lib/supabase/admin'
import { urlDescarga, urlSubida, nombreDeDescarga } from '@/lib/data/procesos-archivos'
import { avisoTamano, errorDeDescarga, errorDeSubida, MAX_ARCHIVO } from '@/lib/captura/archivos'
import { TOPES } from '@/lib/captura/documento'
import { MAX_COMENTARIO, type Seleccion } from '@/lib/captura/aprobacion'
import { DIA } from '@/lib/captura/formato'
import { NO_SE_PUDO_REENVIAR, NO_SE_PUDO_REGISTRAR, NO_SE_PUDO_RETIRAR } from '@/lib/captura/seguimiento'
import { despacharCorreos } from '@/lib/correo/despachar'
import { esClaveCorreo } from '@/lib/correo/debidos'
import type { ProcesoDoc } from '@/lib/captura/tipos'
import type { Fotografia } from '@/lib/captura/fotografia'

// Una server action es un endpoint POST público: el gate de la página no la protege.
// requireMiembro() (sesión + fila en kaze.profiles) va DENTRO de cada acción.
// Las acciones del editor (F4–F7) se agregan a este mismo archivo.

// Un uuid canónico en minúsculas, como los escribe Postgres. La forma laxa [0-9a-f-]{36} deja
// pasar '-'.repeat(36), que la base rechaza con 22P02: un 500 en vez de un mensaje.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const esObjeto = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object'

/**
 * Lo esperable se DEVUELVE; solo `redirect()` lanza.
 *
 * Dos razones, las dos aprendidas rompiéndolo (y en
 * node_modules/next/dist/docs/01-app/01-getting-started/10-error-handling.md:25):
 *
 * 1. Un error LANZADO por una acción viaja por Flight y en producción React lo sustituye por
 *    «An error occurred in the Server Components render. The specific message is omitted…».
 *    El usuario de kaze.ventosolutions.ca vería un párrafo en inglés sobre Server Components
 *    donde debería leer «El proyecto A3 no es de ese cliente».
 * 2. `redirect()` lanza NEXT_REDIRECT y el reducer de Next RECHAZA la promesa de la acción antes
 *    de navegar: en el camino de ÉXITO el `await` de quien llama siempre rechaza. Por eso el
 *    try/catch va solo alrededor de la llamada a la capa de datos, nunca del `redirect()`, y
 *    quien llama desde el cliente NO envuelve la acción en try/catch: lee este valor de retorno
 *    y deja propagar la excepción de navegación.
 */
export type ErrorAccion = { ok: false; error: string }

export async function crearProcesoAction(input: unknown): Promise<ErrorAccion> {
  const { user, supabase } = await requireMiembro()
  if (!esObjeto(input) || typeof input.clientId !== 'string' || !UUID.test(input.clientId)
      || typeof input.nombre !== 'string'
      || (input.projectId !== null && (typeof input.projectId !== 'string' || !UUID.test(input.projectId)))) {
    return { ok: false, error: 'Datos inválidos' }
  }
  let id: string
  try {
    id = await crearProceso(supabase, user.id, { clientId: input.clientId, projectId: input.projectId, nombre: input.nombre })
  } catch (e) {
    // Sin esto, un fallo de RLS o de FK sale como el genérico y no deja NADA en los logs de Vercel.
    console.error('[procesos] crearProceso falló', e)
    // Solo lo marcado como del dominio («El proyecto A3 no es de ese cliente») se le enseña al
    // usuario. `instanceof Error` NO vale de filtro: PostgrestError también extiende Error, así que
    // bastaría con que supabase-js devolviera instancias para pintar tablas y constraints aquí.
    return { ok: false, error: esErrorDeDominio(e) ? e.message : 'No se pudo crear el proceso' }
  }
  // El destino es /procesos/<id>, no la lista: este revalidatePath es para cuando el usuario
  // vuelva a ella (evacúa también el prefetch cache, que el redirect por sí solo no toca).
  revalidatePath('/procesos')
  redirect(`/procesos/${id}`)          // lanza NEXT_REDIRECT: va FUERA del try
}

export async function eliminarProcesoAction(id: unknown): Promise<ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, error: 'Datos inválidos' }
  try {
    await eliminarProceso(supabase, id)
  } catch (e) {
    console.error('[procesos] eliminarProceso falló', e)
    // 23503 (le entró una solicitud entre el render y el clic) llega marcado como del dominio y con
    // el mensaje ya en español; cualquier otra cosa sale como genérico. Ver el comentario de arriba.
    return { ok: false, error: esErrorDeDominio(e) ? e.message : 'No se pudo eliminar el proceso' }
  }
  revalidatePath('/procesos')          // evacúa el prefetch cache; el redirect solo no basta
  redirect('/procesos')                // lanza NEXT_REDIRECT: va FUERA del try
}

/* ---------- editor (Task 4.6) ---------- */

const esRevValido = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0

/**
 * El `enviar` de la cola de guardado (lib/captura/guardado.ts). Devuelve un `ResultadoGuardado` —la
 * lista cerrada que la cola entiende— o, si la capa de datos lanza, el `ErrorAccion` de siempre, que la
 * cola documenta como su error `respuesta` (para, no reintenta y no se toma por éxito).
 *
 * La validación de entrada NO inventa un motivo (la cola leería `invalido` como `respuesta`, sin decir
 * nada): cada caso cae en el motivo de la lista que dice lo mismo.
 * - `id` que no es un uuid → `no_existe`: con ese id no hay ni puede haber proceso (la página da 404).
 * - `revEsperada` o `guardadoId` malos → `estructura`: la petición no tiene la forma de un guardado, y
 *   reenviar lo mismo no lo arregla. (Sin esta guardia, un `guardadoId` que no es uuid llegaba a la
 *   columna `uuid` y Postgres lanzaba 22P02.)
 * - El documento no se valida aquí: `guardarProceso` ya responde `estructura`/`caracteres` a cualquier
 *   entrada (pasa por `documentoParaGuardar`, que acepta `unknown`).
 */
export async function guardarProcesoAction(id: unknown, documento: unknown, revEsperada: unknown, guardadoId: unknown): Promise<ResultadoGuardado | ErrorAccion> {
  const { user, supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, motivo: 'no_existe' }
  if (!esRevValido(revEsperada) || typeof guardadoId !== 'string' || !UUID.test(guardadoId)) return { ok: false, motivo: 'estructura' }
  try {
    return await guardarProceso(supabase, user.id, { id, documento: documento as ProcesoDoc, revEsperada, guardadoId })
  } catch (e) {
    console.error('[procesos] guardarProceso falló', e)
    return { ok: false, error: 'No se pudo guardar' }
  }
}

export type ProcesoRecargado = { ok: true; proceso: ProcesoCargado; solicitudes: SolicitudVista[] }

/** Lo que el editor necesita para reemplazar su copia (tras un bloqueo o un conflicto). Solo lee: no
 *  sube el rev, así que no va por `cola.exclusivo`. */
export async function recargarProcesoAction(id: unknown): Promise<ProcesoRecargado | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, error: 'Datos inválidos' }
  try {
    const [proceso, solicitudes] = await Promise.all([obtenerProceso(supabase, id), leerAprobaciones(supabase, id)])
    if (!proceso) return { ok: false, error: 'El proceso no existe' }
    return { ok: true, proceso, solicitudes }
  } catch (e) {
    console.error('[procesos] recargarProceso falló', e)
    return { ok: false, error: 'No se pudo recargar el proceso' }
  }
}

/** Solo el rev vigente: el editor lo consulta al montar para conciliar una página restaurada por
 *  Atrás/Adelante (spec §5.2) sin bajar el documento entero cada vez que se abre. Query en línea porque
 *  lib/data/procesos.ts no tiene una lectura solo del rev; si se agrega, esto pasa a usarla. */
export async function revisionProcesoAction(id: unknown): Promise<{ ok: true; rev: number } | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id)) return { ok: false, error: 'Datos inválidos' }
  const { data, error } = await supabase.from('procesos').select('rev').eq('id', id).maybeSingle()
  if (error) {
    console.error('[procesos] revisionProceso falló', error)
    return { ok: false, error: 'No se pudo leer el proceso' }
  }
  if (!data) return { ok: false, error: 'El proceso no existe' }
  return { ok: true, rev: data.rev }
}

/** §5.5. No toca el rev (los vínculos son columnas, no el documento): no va por `cola.exclusivo`. */
export async function cambiarVinculosAction(id: unknown, clientId: unknown, projectId: unknown): Promise<{ ok: true } | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id) || typeof clientId !== 'string' || !UUID.test(clientId)
      || (projectId !== null && (typeof projectId !== 'string' || !UUID.test(projectId)))) {
    return { ok: false, error: 'Datos inválidos' }
  }
  try {
    await cambiarVinculos(supabase, id, { clientId, projectId })
  } catch (e) {
    console.error('[procesos] cambiarVinculos falló', e)
    return { ok: false, error: esErrorDeDominio(e) ? e.message : 'No se pudieron cambiar los vínculos' }
  }
  revalidatePath('/procesos')          // la lista muestra el cliente y el A3
  return { ok: true }
}

/**
 * §5.6. Sube el rev: el editor (4.7) la llama SIEMPRE dentro de `cola.exclusivo(rev => …)`, nunca
 * leyendo `cola.rev` a mano (spec §5.2). `ok` y `conflicto` traen el rev vigente, del servidor.
 */
export async function cambiarPrefijoAction(id: unknown, prefijo: unknown, revEsperada: unknown): Promise<ResultadoPrefijo | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id) || typeof prefijo !== 'string' || !esRevValido(revEsperada)) {
    return { ok: false, error: 'Datos inválidos' }
  }
  let r: ResultadoPrefijo
  try {
    r = await cambiarPrefijo(supabase, id, prefijo, revEsperada)
  } catch (e) {
    console.error('[procesos] cambiarPrefijo falló', e)
    return { ok: false, error: esErrorDeDominio(e) ? e.message : 'No se pudo cambiar el prefijo' }
  }
  if (r.ok) revalidatePath('/procesos')   // la lista muestra el código
  return r
}

/* ---------- versiones (Task 4.12, §5.7) ---------- */

/**
 * «+ Crear To-Be desde el As-Is». Sube el rev: el editor la llama SIEMPRE dentro de
 * `cola.exclusivo(rev => …)`. `crearTobe` comprueba con la sesión que el proceso es visible antes de
 * usar la clave de servicio (las funciones de 20260924000002 solo las ejecuta service_role). Sus códigos
 * (`rev`, `ya_existe`, `documento`, `no_existe`, `invalido`) se devuelven tal cual; si la capa de datos
 * lanza, el genérico de siempre.
 */
export async function crearTobeAction(id: unknown, revEsperada: unknown): Promise<ResultadoVersion | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id) || !esRevValido(revEsperada)) return { ok: false, error: 'Datos inválidos' }
  let r: ResultadoVersion
  try {
    r = await crearTobe(supabase, createAdminClient(), { procesoId: id, rev: revEsperada })
  } catch (e) {
    console.error('[procesos] crearTobe falló', e)
    return { ok: false, error: 'No se pudo crear el To-Be' }
  }
  if (r.ok) revalidatePath('/procesos')   // la lista muestra las versiones
  return r
}

/**
 * «Crear As-Is v2 para editar» (o To-Be vN+1): desde revisión o aprobado; una solicitud abierta queda
 * retirada. Sube el rev: SIEMPRE dentro de `cola.exclusivo`. Códigos de `crearVersionSiguiente`: `rev`,
 * `estado`, `no_existe`, `invalido`, `documento`.
 */
export async function crearVersionSiguienteAction(id: unknown, version: unknown, revEsperada: unknown): Promise<ResultadoVersion | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof id !== 'string' || !UUID.test(id) || (version !== 'asis' && version !== 'tobe') || !esRevValido(revEsperada)) {
    return { ok: false, error: 'Datos inválidos' }
  }
  let r: ResultadoVersion
  try {
    r = await crearVersionSiguiente(supabase, createAdminClient(), { procesoId: id, version, rev: revEsperada })
  } catch (e) {
    console.error('[procesos] crearVersionSiguiente falló', e)
    return { ok: false, error: 'No se pudo crear la versión nueva' }
  }
  if (r.ok) revalidatePath('/procesos')
  return r
}

/* ---------- enviar a revisión (Task 7.1, §6.1) ---------- */

/** Personas por etapa que la acción deja pasar. La capa de datos corta en MAX_PERSONAS (100) entre las dos
 *  etapas con un bloqueo `demasiadas_personas` que el editor sabe decir; esto solo evita listas enormes. */
const MAX_LISTA_SELECCION = 150
const esIdContacto = (x: unknown): x is string => typeof x === 'string' && x !== '' && x.length <= TOPES.id
const esListaIds = (x: unknown): x is string[] => Array.isArray(x) && x.length <= MAX_LISTA_SELECCION && x.every(esIdContacto)

/** La selección tal como llega (no confiable): la misma forma, reconstruida sin campos de más; o null. Los ids
 *  miden lo que el documento admite (`TOPES.id`): uno más corto haría imposible enviar un documento válido. */
function seleccionDe(x: unknown): Seleccion | null {
  if (!esObjeto(x) || Array.isArray(x) || typeof x.conVobo !== 'boolean' || !esListaIds(x.vobo) || !esListaIds(x.final)) return null
  return { conVobo: x.conVobo, vobo: [...x.vobo], final: [...x.final] }
}

/**
 * «Enviar As-Is vN a revisión»: crea la solicitud y sube el rev en una transacción. Sube el rev: SIEMPRE dentro de
 * `cola.exclusivo` (lib/captura/envio.ts, `enviarCopia`). `svg`: el diagrama dibujado en el navegador (se sanea en
 * la capa de datos; null o vacío es `diagrama`: no se envía sin él). Los bloqueos y los códigos de `enviarARevision` se devuelven tal cual; si la capa de
 * datos lanza, el genérico de siempre.
 */
export async function enviarARevisionAction(id: unknown, version: unknown, revEsperada: unknown, seleccion: unknown, svg: unknown): Promise<ResultadoEnvio | ErrorAccion> {
  const { supabase } = await requireMiembro()
  const sel = seleccionDe(seleccion)
  if (typeof id !== 'string' || !UUID.test(id) || (version !== 'asis' && version !== 'tobe') || !esRevValido(revEsperada)
      || !sel || (svg !== null && typeof svg !== 'string')) {
    return { ok: false, error: 'Datos inválidos' }
  }
  let r: ResultadoEnvio
  try {
    r = await enviarARevision(supabase, createAdminClient(), { procesoId: id, version, rev: revEsperada, seleccion: sel, svg })
  } catch (e) {
    console.error('[procesos] enviarARevision falló', e)
    return { ok: false, error: 'No se pudo enviar a revisión' }
  }
  if (r.ok) {
    revalidatePath('/procesos')   // la lista muestra el estado de cada versión
    await correosTras(r.solicitudId)
  }
  return r
}

/* ---------- correos automáticos (Task 7.6b, §6.8) ---------- */

/** El tope de la vuelta de correos dentro de una acción del analista. */
const PLAZO_CORREOS_MS = 10_000
/** De un error, solo su código (PostgREST/Postgres) o su nombre: nunca el mensaje (fix round 1, C-M8). */
const causa = (e: unknown): string => {
  const x = e as { code?: unknown; name?: unknown } | null
  return String((typeof x?.code === 'string' && x.code) || (typeof x?.name === 'string' && x.name) || 'error').slice(0, 40)
}

/**
 * Los correos que el estado nuevo debe (invitaciones de la etapa que se abre, avisos del cierre), ya confirmada la
 * transacción. La acción los ESPERA (con su tope): al volver, la recarga del editor ya trae su estado al panel. Un
 * fallo nunca cambia el resultado de la acción: el despachador no lanza, y si lanzara, se anota y sigue. A la consola,
 * sin el mensaje del error (podría llevar datos): solo que pasó y su código o su nombre (`causa`).
 */
async function correosTras(solicitudId: string): Promise<void> {
  try {
    await despacharCorreos(solicitudId, { plazoMs: PLAZO_CORREOS_MS })
  } catch (e) {
    console.error('[procesos] el despacho de los correos lanzó', solicitudId, causa(e))
  }
}

/**
 * «Reenviar» un correo de la solicitud (el panel de la pestaña Aprobación): fuerza ESA clave (el intento siguiente,
 * aunque ya hubiera salido) y, en la misma vuelta, lo demás que se deba. Antes comprueba con la sesión que la solicitud
 * es visible (la clave de servicio no se usa a ciegas). Códigos: `no_existe` (la sesión no la ve), `no_debido` (el
 * estado ya no debe esa clave: el panel estaba viejo), `espera` (salió hace menos de un minuto: no se manda otra vez),
 * `fallo` (el despachador falló por dentro antes de intentarlo; fix round 1), `agotado` (la vuelta se quedó sin plazo
 * antes de llegar a ella) y `enviando` (otro la está mandando; Task 7.8, 7.6b-N3: antes respondía ok y el aviso leía la
 * fila vieja). Que el correo no salga al intentarlo NO es un error de la acción: responde ok y el panel dice el motivo.
 * Si algo lanza, el genérico `NO_SE_PUDO_REENVIAR`.
 */
export async function reenviarCorreoAction(solicitudId: unknown, clave: unknown): Promise<{ ok: true } | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof solicitudId !== 'string' || !UUID.test(solicitudId) || !esClaveCorreo(clave)) return { ok: false, error: 'Datos inválidos' }
  try {
    if (!(await solicitudVisible(supabase, solicitudId))) return { ok: false, error: 'no_existe' }
    const r = await despacharCorreos(solicitudId, { forzar: clave, plazoMs: PLAZO_CORREOS_MS })
    if (r.fallo) return { ok: false, error: 'fallo' }
    if (!r.forzado) return { ok: false, error: 'no_debido' }
    if (r.espera) return { ok: false, error: 'espera' }
    if (!r.forzadaIntentada) return { ok: false, error: r.agotado ? 'agotado' : 'enviando' }
  } catch (e) {
    console.error('[procesos] reenviarCorreo lanzó', solicitudId, causa(e))
    return { ok: false, error: NO_SE_PUDO_REENVIAR }
  }
  return { ok: true }
}

/* ---------- seguimiento: registro a mano y retiro (Task 7.3, §6.6) ---------- */

/** U+0000, que un `text` de Postgres no guarda (la RPC lanzaría en vez de responder). */
const NUL = String.fromCharCode(0)
/** Un comentario que la base admite: texto bien formado (sin medio par sustituto), sin U+0000 y de hasta MAX_COMENTARIO
 *  caracteres contados como la base (puntos de código, no unidades UTF-16); o null. */
const esComentario = (x: unknown): x is string | null =>
  x === null || (typeof x === 'string' && x.isWellFormed() && !x.includes(NUL) && (x.length <= MAX_COMENTARIO || [...x].length <= MAX_COMENTARIO))

/**
 * Registra a mano la respuesta de una persona pendiente (via 'manual'). No sube el rev (no toca el documento): no va por
 * la cola. `registrarManual` comprueba con la sesión que la solicitud es visible y que la persona es suya, y toma de la
 * sesión quién registra. Sus códigos (`no_existe`, `cerrada`, `persona`, `ya_respondio`, `etapa`, `fecha`,
 * `comentario`, `comentario_largo`, `invalido`) se devuelven en `error`; si la capa lanza (también un bloqueo que no se
 * suelta en 2 s), el genérico `NO_SE_PUDO_REGISTRAR`: pudo lanzar DESPUÉS de que el RPC entrara, así que el cliente no
 * lo lee como un «no» (fix round 1 de la 7.2–7.4, A-M1). Pedir cambios sin decir cuáles es `comentario` también con blancos que el trim de
 * Postgres no quita (saltos de línea, tabuladores), como en la página pública.
 */
export async function registrarManualAction(solicitudId: unknown, personaId: unknown, decision: unknown, comentario: unknown, fecha: unknown): Promise<{ ok: true } | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof solicitudId !== 'string' || !UUID.test(solicitudId) || typeof personaId !== 'string' || !UUID.test(personaId)
      || (decision !== 'aprobado' && decision !== 'cambios') || !esComentario(comentario) || typeof fecha !== 'string' || !DIA.test(fecha)) {
    return { ok: false, error: 'Datos inválidos' }
  }
  if (decision === 'cambios' && !comentario?.trim()) return { ok: false, error: 'comentario' }
  let r: Awaited<ReturnType<typeof registrarManual>>
  try {
    r = await registrarManual(supabase, createAdminClient(), { solicitudId, personaId, decision, comentario, fecha })
  } catch (e) {
    console.error('[procesos] registrarManual falló', e)
    return { ok: false, error: NO_SE_PUDO_REGISTRAR }
  }
  if (r !== 'ok') return { ok: false, error: r }
  revalidatePath('/procesos')   // la lista muestra el estado de cada versión
  await correosTras(solicitudId)
  return { ok: true }
}

/**
 * Retira de revisión: la solicitud queda `retirada` y la versión vuelve a borrador (§6.2). No sube el rev. `retirar`
 * comprueba con la sesión que la solicitud es visible. Códigos: `no_existe`, `no_abierta`; si la capa lanza (también un
 * bloqueo que no se suelta en 2 s), el genérico `NO_SE_PUDO_RETIRAR`, que el cliente no lee como un «no» (A-M1).
 */
export async function retirarAction(solicitudId: unknown): Promise<{ ok: true } | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof solicitudId !== 'string' || !UUID.test(solicitudId)) return { ok: false, error: 'Datos inválidos' }
  let r: Awaited<ReturnType<typeof retirar>>
  try {
    r = await retirar(supabase, createAdminClient(), solicitudId)
  } catch (e) {
    console.error('[procesos] retirar falló', e)
    return { ok: false, error: NO_SE_PUDO_RETIRAR }
  }
  if (r !== 'ok') return { ok: false, error: r }
  revalidatePath('/procesos')
  return { ok: true }
}

/* ---------- formatos con archivo (Task 6.2, §4.4) ---------- */

/** = MAX_NOMBRE de lib/data/procesos-archivos.ts: un nombre más largo, `urlSubida` lo rechaza. */
const MAX_NOMBRE_ARCHIVO = 200
const esNombre = (x: unknown): x is string => typeof x === 'string' && x.trim() !== ''
/** El código de un StorageApiError (`statusCode` es una cadena: '404'), o null. */
const codigoDe = (e: unknown): number | null => {
  const c = esObjeto(e) ? Number(e.statusCode ?? e.status) : NaN
  return Number.isInteger(c) ? c : null
}

export type UrlSubida = { ok: true; path: string; signedUrl: string }

/**
 * URL firmada para que el navegador suba un archivo directo al bucket (no pasa por el servidor). El navegador
 * ya comprueba el tamaño, pero esto es un endpoint público: más de `MAX_ARCHIVO` se rechaza aquí también, con
 * el copy del prototipo (el bucket lo rechazaría igual, después de subir). Cada intento pide una URL nueva: la
 * URL sirve una vez (Task 6.1). Si Storage no firma (RLS: el proceso no existe o no es visible), el genérico.
 */
export async function urlSubidaAction(procesoId: unknown, nombre: unknown, tamano: unknown): Promise<UrlSubida | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof procesoId !== 'string' || !UUID.test(procesoId) || !esNombre(nombre)
      || typeof tamano !== 'number' || !Number.isSafeInteger(tamano) || tamano < 0) {
    return { ok: false, error: 'Datos inválidos' }
  }
  if (tamano > MAX_ARCHIVO) return { ok: false, error: avisoTamano(nombre, tamano) }
  if (nombre.length > MAX_NOMBRE_ARCHIVO) return { ok: false, error: 'El nombre del archivo es demasiado largo: hasta ' + MAX_NOMBRE_ARCHIVO + ' caracteres.' }
  try {
    const r = await urlSubida(supabase, procesoId, nombre)
    return { ok: true, path: r.path, signedUrl: r.signedUrl }
  } catch (e) {
    console.error('[procesos] urlSubida falló', e)
    return { ok: false, error: errorDeSubida(null, nombre, tamano) }
  }
}

export type UrlDescarga = { ok: true; url: string; nombre: string }

/**
 * URL firmada de descarga (5 minutos) y el nombre con que se guarda (`nombreDeDescarga`: el original sin
 * invisibles, con la extensión de la ruta guardada). `nombre` va tal cual lo guardó el documento: la capa de
 * datos lo sanea. Solo lee: también en una versión bloqueada.
 */
export async function urlDescargaAction(path: unknown, nombre: unknown): Promise<UrlDescarga | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof path !== 'string' || !esNombre(nombre) || nombre.length > MAX_NOMBRE_ARCHIVO) return { ok: false, error: 'Datos inválidos' }
  try {
    return { ok: true, url: await urlDescarga(supabase, path, nombre), nombre: nombreDeDescarga(nombre, path) }
  } catch (e) {
    console.error('[procesos] urlDescarga falló', e)
    return { ok: false, error: errorDeDescarga(codigoDe(e), nombre) }
  }
}

export type FotografiaLeida = { ok: true; fotografia: Fotografia }

/**
 * La fotografía de una solicitud (§6.4): de ella sale la ficha del Word de una versión en revisión o aprobada
 * (Task 6.3), porque la ficha del documento vivo se sigue editando con la versión bloqueada (§5.4). Solo lee.
 */
export async function fotografiaSolicitudAction(solicitudId: unknown): Promise<FotografiaLeida | ErrorAccion> {
  const { supabase } = await requireMiembro()
  if (typeof solicitudId !== 'string' || !UUID.test(solicitudId)) return { ok: false, error: 'Datos inválidos' }
  try {
    const fotografia = await leerFotografiaSolicitud(supabase, solicitudId)
    return fotografia ? { ok: true, fotografia } : { ok: false, error: 'La versión enviada ya no está' }
  } catch (e) {
    console.error('[procesos] leerFotografiaSolicitud falló', e)
    return { ok: false, error: 'No se pudo leer la versión enviada' }
  }
}
