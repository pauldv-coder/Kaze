import { tamanoLegible } from './ficha'

/* Formatos con archivo (Task 6.2, §4.4): lo que el navegador y el servidor comparten sobre los adjuntos, en
   lógica pura (sin `window` ni `node:crypto`, para que la ficha lo importe). Sale de lib/data/procesos-archivos.ts
   (Task 6.1), que lo re-exporta: MAX_ARCHIVO, TIPOS_PERMITIDOS y tipoDeSubida siguen siendo los mismos que la
   migración `*_kaze_captura_storage.sql` (un test compara la lista con la migración y con el bucket vivo).

   El copy del límite es el del prototipo (reference/captura/prototipo/src/actividades.jsx:469). Los demás
   mensajes son nuevos: el prototipo guardaba en IndexedDB y no tenía red que fallara. */

export const MAX_ARCHIVO = 25 * 1024 * 1024   // = file_size_limit del bucket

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

/** actividades.jsx:469, tal cual. */
export const avisoTamano = (nombre: string, tamano: number): string =>
  '«' + nombre + '» pesa ' + tamanoLegible(tamano) + ': el límite es 25 MB.'

/** El código de un error de Storage. Por la puerta de enlace, Storage puede responder 400 con el código real en
 *  el `statusCode` del cuerpo ('413', '415', '409', '404'); si el cuerpo no lo trae, vale el HTTP. */
export function codigoDeStorage(status: number, cuerpo: unknown): number {
  const c = cuerpo !== null && typeof cuerpo === 'object' ? Number((cuerpo as { statusCode?: unknown }).statusCode) : NaN
  return Number.isInteger(c) && c >= 400 && c < 600 ? c : status
}

/** Lo que dice la ficha cuando el PUT a la URL firmada no entra (Task 6.1, «Lo que la 6.2 debe saber»):
 *  413 → el tamaño (el copy del prototipo); 415 → el tipo (no debería pasar: el PUT lleva `tipoDeSubida`);
 *  lo demás (409: la URL ya se usó; 5xx; sin red) → que lo intente otra vez, que pide una URL nueva. */
export function errorDeSubida(codigo: number | null, nombre: string, tamano: number): string {
  if (codigo === 413) return avisoTamano(nombre, tamano)
  if (codigo === 415) return 'No se pudo subir «' + nombre + '»: ese tipo de archivo no se admite.'
  return 'No se pudo subir «' + nombre + '». Vuelve a intentarlo.'
}

/** Lo que dice la ficha cuando no baja el archivo: si el objeto ya no está, lo dice (el prototipo decía «no está
 *  en este navegador»); lo demás, el genérico de `descargar` del prototipo (util.js:69). */
export function errorDeDescarga(codigo: number | null, nombreArchivo: string): string {
  if (codigo === 404) return 'El archivo «' + nombreArchivo + '» ya no está guardado.'
  return 'No se pudo descargar. Vuelve a intentarlo.'
}
