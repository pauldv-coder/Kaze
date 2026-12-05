/* Firma de la cookie de acceso a /aprobar/[token] (§6.5). El código hace falta también para LEER
   la página: tras un código válido, el servidor pone una cookie httpOnly cuyo valor es
   `solicitud.persona.vence.mac`, con mac = HMAC-SHA256(subclave, 'solicitud.persona.vence').
   La firma usa una subclave derivada del secreto, no el secreto raíz directamente: así una
   filtración de la mac de esta cookie no ayuda a falsificar el hash de IP (u otro uso futuro)
   que derive de la misma `KAZE_APROBAR_SECRETO`. Ver también lib/aprobar/hash.ts. */
import { createHmac, timingSafeEqual } from 'node:crypto'

export const DURACION_ACCESO_MS = 8 * 3600_000
/** Nombre de la cookie de acceso (Task 7.6). Vive aquí y no en app/aprobar/[token]/actions.ts porque la
 *  comparten la página y las acciones, y un archivo 'use server' solo puede exportar funciones async. */
export const COOKIE_ACCESO = 'kz_aprobar'
/** Un uuid canónico en minúsculas (8-4-4-4-12), como los escribe Postgres y los valida la capa de
 *  datos. Una forma laxa ([0-9a-f-]{36}) dejaba pasar ids que no son un uuid: unos hacen fallar el
 *  cast de Postgres y otros (aaaa-aaaa-…) los acepta como OTRO uuid distinto del firmado. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Exige un instante en milisegundos. `Number(vence) < NaN` es false: con un `ahora` NaN (o null, que
 *  el `= Date.now()` por defecto no sustituye) el vencimiento no se comprobaría y una cookie vencida
 *  entraría. Se prefiere fallar ruidosamente a firmar o verificar sin reloj. */
function exigirInstante(ahora: number): number {
  if (!Number.isFinite(ahora)) throw new Error('ahora debe ser un instante en milisegundos')
  return ahora
}

/** Exige un secreto de servidor de al menos 32 caracteres (256 bits en ASCII/utf8). Un
 *  `KAZE_APROBAR_SECRETO` ausente o corto volvería trivial de adivinar o de forjar cualquier
 *  firma u hash que dependiera de él: se prefiere fallar ruidosamente a firmar/verificar con una
 *  clave débil. */
export function exigirSecreto(s: string | undefined): string {
  if (!s || s.length < 32) throw new Error('KAZE_APROBAR_SECRETO ausente o corto')
  return s
}

/** Subclave derivada por HMAC del secreto raíz, con separación de dominio por `uso`: la subclave
 *  de un uso ('acceso' vs 'ip') no sirve para el otro, aunque ambas partan del mismo secreto. */
export const subclave = (k: string, uso: 'acceso' | 'ip'): Buffer =>
  createHmac('sha256', exigirSecreto(k)).update('kaze/aprobar/' + uso + '/v1').digest()

const mac = (secreto: string, datos: string) => createHmac('sha256', subclave(secreto, 'acceso')).update(datos).digest('base64url')

/** Valor de la cookie de acceso a /aprobar/[token]: solicitud.persona.vence.mac */
export function firmarAcceso(secreto: string, a: { solicitud: string; persona: string }, ahora = Date.now()) {
  exigirSecreto(secreto)
  exigirInstante(ahora)
  const datos = `${a.solicitud}.${a.persona}.${ahora + DURACION_ACCESO_MS}`
  return `${datos}.${mac(secreto, datos)}`
}
/** `esperada.solicitud` ata la cookie a la solicitud de la URL (/aprobar/[token]): una cookie de
 *  acceso válida para otra solicitud no debe servir aquí, aunque la persona coincida. */
export function leerAcceso(secreto: string, valor: string | undefined, esperada: { solicitud: string }, ahora = Date.now()) {
  exigirSecreto(secreto)
  exigirInstante(ahora)
  if (!valor) return null
  const partes = valor.split('.')
  if (partes.length !== 4) return null
  const [solicitud, persona, vence, firma] = partes
  if (!UUID.test(solicitud) || !UUID.test(persona) || !/^\d+$/.test(vence)) return null
  const macEsperado = Buffer.from(mac(secreto, `${solicitud}.${persona}.${vence}`))
  const recibida = Buffer.from(firma)
  if (macEsperado.length !== recibida.length || !timingSafeEqual(macEsperado, recibida)) return null
  if (Number(vence) < ahora) return null
  if (solicitud !== esperada.solicitud) return null
  return { solicitud, persona }
}
