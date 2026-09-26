/* Firma de la cookie de acceso a /aprobar/[token] (§6.5). El código hace falta también para LEER
   la página: tras un código válido, el servidor pone una cookie httpOnly cuyo valor es
   `solicitud.persona.vence.mac`, con mac = HMAC-SHA256(secreto, 'solicitud.persona.vence'). */
import { createHmac, timingSafeEqual } from 'node:crypto'

export const DURACION_ACCESO_MS = 8 * 3600_000
const UUID = /^[0-9a-f-]{36}$/
const mac = (secreto: string, datos: string) => createHmac('sha256', secreto).update(datos).digest('base64url')

/** Valor de la cookie de acceso a /aprobar/[token]: solicitud.persona.vence.mac */
export function firmarAcceso(secreto: string, a: { solicitud: string; persona: string }, ahora = Date.now()) {
  const datos = `${a.solicitud}.${a.persona}.${ahora + DURACION_ACCESO_MS}`
  return `${datos}.${mac(secreto, datos)}`
}
export function leerAcceso(secreto: string, valor: string | undefined, ahora = Date.now()) {
  if (!valor) return null
  const partes = valor.split('.')
  if (partes.length !== 4) return null
  const [solicitud, persona, vence, firma] = partes
  if (!UUID.test(solicitud) || !UUID.test(persona) || !/^\d+$/.test(vence)) return null
  const esperada = Buffer.from(mac(secreto, `${solicitud}.${persona}.${vence}`))
  const recibida = Buffer.from(firma)
  if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) return null
  if (Number(vence) < ahora) return null
  return { solicitud, persona }
}
