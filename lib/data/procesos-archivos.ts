import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { nombreArchivo } from '@/lib/captura/zip'

/** Adjuntos de formatos (§4.4): bucket privado `kaze-captura`, solo URLs firmadas.
 *
 *  Rutas: `procesos/<procesoId>/<uuid>/<base>[.<ext>]`. El uuid por subida evita colisiones entre
 *  nombres parecidos; `base` sale de `nombreArchivo` (solo ASCII, minúsculas) cortada a 100.
 *  La MISMA forma (PATRON_RUTA, texto idéntico) la exige la base en la policy `kaze_captura_insert`
 *  (migración `*_kaze_captura_storage.sql`); un test compara los dos. Esta capa valida antes de llamar
 *  a Storage; la base es la que manda.
 *
 *  Escritura única: un miembro solo puede subir a una ruta nueva. No hay policies de update ni de
 *  delete, así que nadie con sesión reemplaza, mueve ni borra un objeto; quitar un formato del
 *  documento no borra su archivo (§4.4) y los huérfanos los limpia el servidor (service_role).
 *
 *  Capa de datos: lanza. Las server actions (Task 6.2) convierten el error en `{ ok: false, error }`. */

const BUCKET = 'kaze-captura'
export const MAX_ARCHIVO = 25 * 1024 * 1024   // = file_size_limit del bucket
const MAX_NOMBRE = 200
const SEGUNDOS_DESCARGA = 300

/** = allowed_mime_types del bucket, en el mismo orden (un test compara la migración y el bucket vivo).
 *  Fuera, a propósito, todo lo que un navegador ejecuta o pinta como documento activo: SVG, HTML,
 *  XHTML, XML genérico, JavaScript. Storage rechaza (415) cualquier otro content-type, también un
 *  permitido con parámetros (`text/plain;charset=UTF-8`): el PUT debe llevar `tipoDeSubida(file.type)`. */
export const TIPOS_PERMITIDOS = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'text/csv',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/zip',
  'application/octet-stream',
] as const
const OCTETOS = 'application/octet-stream'

/** El content-type con que el navegador debe subir un archivo de tipo `tipo` (`File.type`): el mismo,
 *  sin parámetros y en minúsculas, si está permitido; si no (o viene vacío), `application/octet-stream`,
 *  que el bucket acepta y que ningún navegador pinta. */
export function tipoDeSubida(tipo: string | null | undefined): string {
  const t = String(tipo ?? '').split(';')[0].trim().toLowerCase()
  return (TIPOS_PERMITIDOS as readonly string[]).includes(t) ? t : OCTETOS
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const RE_UUID = new RegExp(`^${UUID}$`)
/** Texto idéntico al de la policy (sintaxis común a JS y a las regex de Postgres). Sin bandera `m`:
 *  `$` es el final de la cadena, no de una línea. */
export const PATRON_RUTA = `^procesos/${UUID}/${UUID}/[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?([.][a-z0-9]{1,10})?$`
const RE_RUTA = new RegExp(PATRON_RUTA)
const RE_EXT = /\.([A-Za-z0-9]{1,10})$/
/** Controles (Cc: nulos, saltos de línea, tabuladores…) y de formato (Cf: marcas y overrides bidi
 *  U+200E/F, U+202A–202E, U+2066–2069, espacios de ancho cero, BOM…). */
const INVISIBLES = /[\p{Cc}\p{Cf}]/gu

type ConStorage = Pick<SupabaseClient, 'storage'>

const nombreValido = (nombre: unknown): nombre is string =>
  typeof nombre === 'string' && nombre.trim() !== '' && nombre.length <= MAX_NOMBRE

/** `nombreArchivo` sin su respaldo 'proceso': un nombre sin nada ASCII (o solo extensión) queda 'archivo'.
 *  nombreArchivo da vacío (y cae a 'proceso') solo si tras NFD no queda ninguna letra o cifra ASCII;
 *  quitar las marcas combinantes no cambia eso, así que basta mirar la forma NFD. */
function base(sinExt: string): string {
  if (!/[A-Za-z0-9]/.test(sinExt.normalize('NFD'))) return 'archivo'
  return nombreArchivo(sinExt).slice(0, 100).replace(/-+$/, '')
}

function rutaArchivo(procesoId: string, nombre: string): string {
  const m = RE_EXT.exec(nombre)
  const sinExt = m ? nombre.slice(0, -m[0].length) : nombre
  return `procesos/${procesoId}/${randomUUID()}/${base(sinExt)}${m ? '.' + m[1].toLowerCase() : ''}`
}

/** El nombre con que se descarga el objeto de `path`: el original sin controles ni caracteres de
 *  formato (un override bidi haría pasar `fdp.exe` por `exe.pdf`), con la extensión de la RUTA
 *  GUARDADA y no la que traiga `nombre`: lo que se guardó como .exe no baja como informe.pdf, ni al
 *  revés. Si no queda nada, 'archivo'. */
export function nombreDeDescarga(nombre: string, path: string): string {
  const ext = RE_EXT.exec(path.slice(path.lastIndexOf('/') + 1))?.[1] ?? ''
  const limpio = nombre.replace(INVISIBLES, '')
  const m = RE_EXT.exec(limpio)
  const sinExt = (m ? limpio.slice(0, -m[0].length) : limpio).trim() || 'archivo'
  return ext ? `${sinExt}.${ext}` : sinExt
}

/** URL firmada para un PUT directo del navegador al bucket (el archivo no pasa por el servidor).
 *  Storage comprueba al firmar que el usuario puede insertar esa ruta (policy `kaze_captura_insert`).
 *  El PUT debe llevar `content-type: tipoDeSubida(file.type)` (ver TIPOS_PERMITIDOS). La URL sirve
 *  una sola vez: repetirla, aun con `x-upsert`, da 409. */
export async function urlSubida(db: ConStorage, procesoId: string, nombre: string): Promise<{ path: string; signedUrl: string }> {
  if (typeof procesoId !== 'string' || !RE_UUID.test(procesoId) || !nombreValido(nombre)) throw new Error('Datos inválidos')
  const path = rutaArchivo(procesoId, nombre)
  if (!RE_RUTA.test(path)) throw new Error('Datos inválidos')
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path)
  if (error) throw error
  return { path, signedUrl: data.signedUrl }
}

/** URL firmada de descarga, 5 minutos, con `Content-Disposition: attachment` y `nombreDeDescarga`.
 *  Solo rutas con la forma exacta de `urlSubida`: nada de `..`, ni otro prefijo, ni otro bucket.
 *
 *  `download` se pone aquí y NO con la opción `{ download }` de createSignedUrl: storage-js (2.110)
 *  arma la query con URLSearchParams y después pasa la URL entera por `encodeURI`, que vuelve a
 *  codificar los `%`. Storage recibía `conciliaci%C3%B3n` literal y el navegador guardaba el archivo
 *  con ese nombre. El parámetro no entra en el token (que firma solo bucket y ruta), y Storage lo
 *  codifica él mismo en `filename*=UTF-8''…`, así que comillas o `;` del nombre no llegan crudos a la
 *  cabecera. Como no está en el token, quien tenga la URL puede quitarlo: por eso además el bucket
 *  solo admite tipos que el navegador no ejecuta (TIPOS_PERMITIDOS). */
export async function urlDescarga(db: ConStorage, path: string, nombre: string): Promise<string> {
  if (typeof path !== 'string' || !RE_RUTA.test(path) || !nombreValido(nombre)) throw new Error('Datos inválidos')
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, SEGUNDOS_DESCARGA)
  if (error) throw error
  const url = new URL(data.signedUrl)
  url.searchParams.set('download', nombreDeDescarga(nombre, path))
  return url.toString()
}
