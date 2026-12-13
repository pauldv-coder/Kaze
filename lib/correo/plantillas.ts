/* Correos automáticos de la aprobación (§6.8, Task 7.6b) · las plantillas. Puro.
   La invitación es `correoInvitacion` tal cual (el mismo texto que el menú «Enviar correo»); los avisos del cierre son
   nuevos. Cada correo sale en texto y en HTML: el HTML es el MISMO texto, todo escapado, con párrafos y con los enlaces
   que arma el servidor como <a> (ningún otro: una dirección escrita en un nombre queda como texto). */
import { etiquetaVersion, type Correo } from '@/lib/captura/aprobacion'
import { tieneValor } from '@/lib/captura/modelo'
import type { VersionId } from '@/lib/captura/tipos'

export interface CorreoAuto { asunto: string; texto: string; html: string }

/** El asunto en una línea: los caracteres de control (C0, DEL, C1) y los separadores de línea de Unicode se vuelven un
 *  espacio, y los blancos seguidos, uno. Resend recibe JSON (no hay cabeceras que inyectar), pero un asunto con saltos
 *  se ve roto y el buzón de prueba lo escribe tal cual: se limpia siempre. */
export const limpiarAsunto = (s: string): string =>
  String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim()

const escapar = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
/** Solo http(s), sin blancos, comillas ni ángulos: lo único que se vuelve <a>. */
const enlaceSeguro = (u: string): boolean => /^https?:\/\/[^\s"'<>\\]+$/i.test(u)
const paraRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** El texto como HTML: escapado entero, un <p> por párrafo (línea en blanco), <br> por salto de línea y cada enlace de
 *  `enlaces` (los que arma el servidor) como <a>. */
export function htmlDeTexto(texto: string, enlaces: string[]): string {
  let h = escapar(String(texto ?? ''))
  const validos = [...new Set(enlaces.filter(enlaceSeguro).map(escapar))].sort((a, b) => b.length - a.length)
  if (validos.length) {
    h = h.replace(new RegExp(validos.map(paraRegex).join('|'), 'g'), e => '<a href="' + e + '">' + e + '</a>')
  }
  const parrafos = h.split(/\n{2,}/).map(p => '<p style="margin:0 0 14px">' + p.split('\n').join('<br>') + '</p>')
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#1f2937">' + parrafos.join('') + '</div>'
}

/** Un correo del menú (la invitación) como correo automático. */
export const correoAuto = (c: Correo, enlaces: string[]): CorreoAuto =>
  ({ asunto: limpiarAsunto(c.asunto), texto: c.cuerpo, html: htmlDeTexto(c.cuerpo, enlaces) })

interface Base { proceso: string; codigoDoc: string | null; version: VersionId; numero: number }
const nombreProceso = (b: Base): string => b.proceso || 'Proceso'
/** «Nombre» (código · As-Is v1), como en la invitación. */
const referencia = (b: Base): string =>
  '«' + nombreProceso(b) + '» (' + [tieneValor(b.codigoDoc) ? b.codigoDoc : null, etiquetaVersion(b.version, b.numero)].filter(Boolean).join(' · ') + ')'
const asunto = (prefijo: string, b: Base): string => limpiarAsunto(prefijo + ': ' + nombreProceso(b) + ' (' + etiquetaVersion(b.version, b.numero) + ')')
const saludo = (nombre: string): string => { const n = String(nombre || '').trim().split(/\s+/)[0] || ''; return 'Hola' + (n ? ' ' + n : '') + ':' }
const enLista = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' y ' + xs[xs.length - 1])
const PIE = 'Este es un aviso automático de Kaze.'

/** Los puntos que pueden separar las etiquetas de un dominio (IDNA toma también 。．｡ como punto). */
const PUNTOS = '.\u3002\uFF0E\uFF61'
/** Los caracteres de formato invisibles (\p{Cf}: U+200B, U+FEFF, U+2060, U+00AD…) no cuentan a ningún lado del punto ni
 *  dentro de `://`: el cliente de correo y el parser de URL los ignoran (Task 7.8, re-revisión R-1). Ojo: JS cuenta U+FEFF
 *  como blanco (`\s`), por eso se excluye `\p{Cf}` de lo que tiene que haber antes del punto y se salta aparte. */
const PUNTO_DE_DOMINIO = new RegExp('(?<=[^\\s' + PUNTOS + '\\p{Cf}]\\p{Cf}*)[' + PUNTOS + '](?=[\\p{Cf}\\p{M}]*\\p{L})', 'gu')
const SEPARADOR = /:\p{Cf}*\/\p{Cf}*\//gu

/** Un texto que escribió quien aprueba, con los enlaces desactivados (§6.8; Task 7.8, 7.8-M1, decisión del usuario): llega
 *  al analista desde el remitente de Kaze (SPF/DKIM alineados) y un enlace en él sería phishing «de Kaze». Queda completo y
 *  legible, pero nada se puede pulsar ni lo convierte en enlace el cliente de correo (Gmail y Outlook enlazan también
 *  `www.x.co` y un dominio suelto): `http(s)` → `hxxp(s)`, `://` → `[://]` y cada punto (también 。．｡) pegado a algo que no
 *  es un blanco ni otro punto y seguido de una letra —aunque medien, a cualquier lado, caracteres invisibles (o marcas
 *  después)— → `[.]`. Los números (1.500.000, v1.2) no cambian: ningún dominio termina en una etiqueta que empiece por
 *  cifra. */
export const sinEnlaces = (s: string): string =>
  String(s ?? '')
    .replace(/\b(h)(tt)(ps?)(?=\p{Cf}*:)/giu, (_, h: string, tt: string, p: string) => h + (tt === 'TT' ? 'XX' : 'xx') + p)
    .replace(SEPARADOR, '[://]')
    .replace(PUNTO_DE_DOMINIO, '[.]')

/** Aviso a quien envió: alguien pidió cambios por el enlace. Lo normal es una persona (la primera que pide cambios
 *  cierra la ronda); con más, cada una con lo suyo. El comentario va completo, con los enlaces desactivados (`sinEnlaces`)
 *  y seguido de quién lo escribió (§6.8, Task 7.8). */
export function correoCambios(a: Base & { analista: string; pidieron: { nombre: string; comentario: string | null }[]; enlace: string }): CorreoAuto {
  const uno = a.pidieron.length === 1
  const quienes = enLista(a.pidieron.map(p => p.nombre))
  const comentario = (c: string | null) => '«' + sinEnlaces(c ?? '') + '»'
  const texto = [
    saludo(a.analista), '',
    quienes + (uno ? ' pidió' : ' pidieron') + ' cambios en el proceso ' + referencia(a) + ':', '',
    ...(uno ? [comentario(a.pidieron[0].comentario)] : a.pidieron.map(p => '- ' + p.nombre + ': ' + comentario(p.comentario))),
    'Texto escrito por ' + quienes + '; Kaze no revisa los enlaces que contenga.', '',
    'Edita la versión y vuelve a enviarla a revisión: ' + a.enlace, '',
    PIE,
  ].join('\n')
  return { asunto: asunto('Cambios pedidos', a), texto, html: htmlDeTexto(texto, [a.enlace]) }
}

/** Aviso a quien envió: la versión quedó aprobada (la última respuesta llegó por el enlace). Con informados, que les
 *  comparta el Word (el aviso a ellos va sin adjunto). No dice que ya les llegó: ese aviso sale después y puede fallar
 *  (fix round 1, C-M4); el panel dice si salió. */
export function correoAprobada(a: Base & { analista: string; ultima: string; hayInformados: boolean; enlace: string }): CorreoAuto {
  const texto = [
    saludo(a.analista), '',
    'El proceso ' + referencia(a) + ' quedó aprobado. La última respuesta fue de ' + a.ultima + '.', '',
    a.hayInformados
      ? 'Kaze les avisa a los informados por correo (en la pestaña Aprobación ves si salió). Compárteles el documento Word desde allí: ' + a.enlace
      : 'Míralo en Kaze: ' + a.enlace, '',
    PIE,
  ].join('\n')
  return { asunto: asunto('Aprobado', a), texto, html: htmlDeTexto(texto, [a.enlace]) }
}

/** Aviso a los informados (en copia oculta): sin adjunto y sin enlace; quien envió les comparte el documento. */
export function correoAvisoInformados(a: Base & { remitente: string }): CorreoAuto {
  const texto = [
    'Hola:', '',
    'Se aprobó el proceso ' + referencia(a) + '. ' + (String(a.remitente || '').trim() || 'Quien lo envió a aprobación') + ' te compartirá el documento.', '',
    PIE,
  ].join('\n')
  return { asunto: asunto('Proceso aprobado', a), texto, html: htmlDeTexto(texto, []) }
}
