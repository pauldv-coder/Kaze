/* Correos automáticos de la aprobación (§6.8, Task 7.6b) · lo que el panel dice de cada correo. Puro: sin la base ni el
   transporte (lo importan el panel, del lado del cliente, y el despachador). */
import { fechaCorta } from '@/lib/captura/modelo'

/** Por qué no salió un correo: solo el código, nunca el cuerpo de la respuesta del proveedor.
 *  config: falta configuración (sin transporte, sin KAZE_URL, una clave de Resend inválida o un dominio sin verificar);
 *  limite: el proveedor pidió esperar (429); rechazado: no aceptó el mensaje (400/422, o un 409 por reusar la clave de
 *  idempotencia con otro cuerpo); red: no respondió, se agotó el tiempo o devolvió otro error (otro 409, 5xx). */
export type ErrorCorreo = 'config' | 'limite' | 'rechazado' | 'red'
export const ERRORES_CORREO: readonly ErrorCorreo[] = ['config', 'limite', 'rechazado', 'red']
export const esErrorCorreo = (x: unknown): x is ErrorCorreo => typeof x === 'string' && (ERRORES_CORREO as readonly string[]).includes(x)

export type EstadoCorreo = 'reclamado' | 'enviado' | 'error'

/** Un reclamo más viejo que esto se da por muerto (el proceso que lo tomó no anotó el resultado): se puede reclamar otra
 *  vez. El mismo valor que `aprobacion_correo_reclamar` (20261207120000). */
export const RECLAMO_VENCE_MS = 5 * 60_000

/** Lo que el panel necesita de una fila de kaze.aprobacion_correos. */
export interface FilaCorreo { estado: EstadoCorreo; error: ErrorCorreo | null; reclamado_at: string; enviado_at: string | null }

export type LineaCorreo = { tipo: 'enviado' | 'error' | 'enviando' | 'sin_enviar'; texto: string; reenviar: boolean }

export const MOTIVO_ERROR: Record<ErrorCorreo, string> = {
  config: 'el envío de correos no está configurado',
  limite: 'se alcanzó el límite de envíos; inténtalo en unos minutos',
  rechazado: 'el servicio de correo no aceptó el mensaje',
  red: 'el servicio de correo no respondió',
}

/** La línea de un correo en el panel. Sin fila (todavía no se intentó) o con un reclamo vencido: «sin enviar», con
 *  «Reenviar». Un reclamo reciente: «Enviando…» (alguien lo está mandando; reenviar ahora no haría nada). */
export function lineaCorreo(fila: FilaCorreo | null, ahora: Date = new Date()): LineaCorreo {
  if (fila?.estado === 'enviado') return { tipo: 'enviado', texto: 'Correo enviado · ' + fechaCorta(fila.enviado_at), reenviar: false }
  if (fila?.estado === 'error') {
    return { tipo: 'error', texto: 'No se pudo enviar el correo: ' + MOTIVO_ERROR[esErrorCorreo(fila.error) ? fila.error : 'red'] + '.', reenviar: true }
  }
  if (fila?.estado === 'reclamado' && ahora.getTime() - new Date(fila.reclamado_at).getTime() < RECLAMO_VENCE_MS) {
    return { tipo: 'enviando', texto: 'Enviando…', reenviar: false }
  }
  return { tipo: 'sin_enviar', texto: 'Correo sin enviar.', reenviar: true }
}
