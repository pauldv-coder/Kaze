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
 *  de un uso ('acceso', 'ip' o 'testigo') no sirve para otro, aunque todas partan del mismo secreto. */
export const subclave = (k: string, uso: 'acceso' | 'ip' | 'testigo'): Buffer =>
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
 *  acceso válida para otra solicitud no debe servir aquí, aunque la persona coincida. Devuelve también `vence`
 *  (el instante firmado, en ms): entre varias que valen, la página se queda con la que vence más tarde, la última
 *  que firmó el servidor (Task 7.8, 7.6-N1). */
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
  return { solicitud, persona, vence: Number(vence) }
}

/* ---------- una sola cookie por enlace (fix round 1 de la 7.6, §6.5) ----------
   La cookie de acceso tiene el mismo nombre y la misma ruta para todas las personas de la solicitud: otro código
   escrito en otra pestaña la reemplaza. Por eso la página entrega un TESTIGO de la cookie con la que se pintó y la
   respuesta lo devuelve: si ya no casa con la cookie que llega, no se registra nada. El testigo es opaco (HMAC con
   su propia subclave, truncado a 128 bits): no lleva ids ni sirve de acceso; la identidad sigue saliendo solo de la
   cookie, y el valor que manda el cliente solo se compara. */

/** El testigo tiene esta forma: 22 caracteres base64url (128 bits). */
export const TESTIGO_RE = /^[A-Za-z0-9_-]{22}$/

/** El testigo de la cookie de acceso cuyo valor es `valor`. */
export function testigoDe(secreto: string, valor: string): string {
  return createHmac('sha256', subclave(secreto, 'testigo')).update(valor).digest('base64url').slice(0, 22)
}

/** true si `recibido` es el testigo `esperado`, comparando en tiempo constante. */
export function mismoTestigo(esperado: string, recibido: unknown): boolean {
  if (typeof recibido !== 'string') return false
  const a = Buffer.from(esperado), b = Buffer.from(recibido)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Cuántos valores de la cookie de acceso se miran como mucho. El navegador manda primero las de ruta más larga
 *  (la nuestra, /aprobar/<token>); las que se planten desde otro subdominio con una ruta más corta van detrás, y
 *  las de la misma ruta y el dominio del apex pueden ir delante: en Chromium, como mucho dos (la normal y su gemela
 *  Partitioned); Firefox y Safari no están comprobados. Con 16 sobra sitio para la nuestra; cada valor de más cuesta
 *  un HMAC, y Node ya acota el tamaño de la cabecera (Task 7.8, 7.6-N2). */
export const MAX_COOKIES_ACCESO = 16

/** Todos los valores de la cookie de acceso de la cabecera `cookie` cruda, en el orden en que llegan (como mucho
 *  MAX_COOKIES_ACCESO). `cookies().get()` de Next se queda con UNA (la última repetida): una cookie plantada con
 *  una ruta más corta desde un subdominio hermano taparía la buena para siempre. */
export function valoresDeAcceso(cabecera: string | null | undefined): string[] {
  const valores: string[] = []
  if (!cabecera) return valores
  for (const parte of cabecera.split(';')) {
    const i = parte.indexOf('=')
    if (i < 0 || parte.slice(0, i).trim() !== COOKIE_ACCESO) continue
    valores.push(parte.slice(i + 1).trim())
    if (valores.length === MAX_COOKIES_ACCESO) break
  }
  return valores
}
