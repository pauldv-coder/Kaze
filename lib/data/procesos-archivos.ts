import type { SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import { nombreArchivo } from '@/lib/captura/zip'

/** Adjuntos de formatos (§4.4): bucket privado `kaze-captura`, solo URLs firmadas.
 *
 *  Rutas: `procesos/<procesoId>/<uuid>/<base>[.<ext>]`. El uuid por subida evita colisiones entre
 *  nombres parecidos; `base` sale de `nombreArchivo` (solo ASCII, minúsculas) cortada a 100.
 *  La MISMA forma la exige la base de datos en las policies de storage.objects
 *  (migración `*_kaze_captura_storage.sql`, `kaze_captura_insert`/`_update`): si se cambia aquí,
 *  se cambia allí. Esta capa valida antes de llamar a Storage; la base es la que manda.
 *
 *  Capa de datos: lanza. Las server actions (Task 6.2) convierten el error en `{ ok: false, error }`. */

const BUCKET = 'kaze-captura'
export const MAX_ARCHIVO = 25 * 1024 * 1024   // = file_size_limit del bucket
const MAX_NOMBRE = 200
const SEGUNDOS_DESCARGA = 300

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const RE_UUID = new RegExp(`^${UUID}$`)
/** = la expresión de las policies. Sin bandera `m`: `$` es el final de la cadena, no de una línea. */
const RE_RUTA = new RegExp(`^procesos/${UUID}/${UUID}/[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?(?:\\.[a-z0-9]{1,10})?$`)
const RE_EXT = /\.([A-Za-z0-9]{1,10})$/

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

/** URL firmada para un PUT directo del navegador al bucket (el archivo no pasa por el servidor).
 *  Storage comprueba al firmar que el usuario puede insertar esa ruta (policy `kaze_captura_insert`). */
export async function urlSubida(db: ConStorage, procesoId: string, nombre: string): Promise<{ path: string; signedUrl: string }> {
  if (typeof procesoId !== 'string' || !RE_UUID.test(procesoId) || !nombreValido(nombre)) throw new Error('Datos inválidos')
  const path = rutaArchivo(procesoId, nombre)
  if (!RE_RUTA.test(path)) throw new Error('Datos inválidos')
  const { data, error } = await db.storage.from(BUCKET).createSignedUploadUrl(path)
  if (error) throw error
  return { path, signedUrl: data.signedUrl }
}

/** URL firmada de descarga, 5 minutos, con `Content-Disposition: attachment` y el nombre original.
 *  Solo rutas con la forma exacta de `urlSubida`: nada de `..`, ni otro prefijo, ni otro bucket.
 *
 *  `download` se pone aquí y NO con la opción `{ download }` de createSignedUrl: storage-js (2.110)
 *  arma la query con URLSearchParams y después pasa la URL entera por `encodeURI`, que vuelve a
 *  codificar los `%`. Storage recibía `conciliaci%C3%B3n` literal y el navegador guardaba el archivo
 *  con ese nombre. El parámetro no entra en el token (que firma solo bucket y ruta), y Storage lo
 *  codifica él mismo en `filename*=UTF-8''…`, así que comillas, `;` o saltos de línea del nombre no
 *  llegan crudos a la cabecera. */
export async function urlDescarga(db: ConStorage, path: string, nombre: string): Promise<string> {
  if (typeof path !== 'string' || !RE_RUTA.test(path) || !nombreValido(nombre)) throw new Error('Datos inválidos')
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, SEGUNDOS_DESCARGA)
  if (error) throw error
  const url = new URL(data.signedUrl)
  url.searchParams.set('download', nombre)
  return url.toString()
}
