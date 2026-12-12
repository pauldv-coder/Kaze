import 'server-only'
import { randomUUID } from 'node:crypto'
import { appendFile, readFile } from 'node:fs/promises'
import { limpiarAsunto } from './plantillas'
import { esErrorCorreo, type ErrorCorreo } from './estado'

/* Correos automáticos de la aprobación (§6.8, Task 7.6b) · el transporte. Solo del servidor (RESEND_API_KEY).
   Selección, en este orden:
   · KAZE_CORREO_BUZON (la ruta de un archivo): el buzón de prueba. Gana aunque haya clave: ningún entorno local ni de
     pruebas manda un correo de verdad. NUNCA se define en Vercel, y si se definiera, no cuenta: en un despliegue de
     Vercel (VERCEL_ENV production o preview; Vercel la define en build y en ejecución) el buzón se ignora y se elige como
     si no estuviera (fix round 1, A-M3). No VERCEL a secas: `vercel env pull` y `vercel dev` la ponen también en local,
     y entonces el buzón dejaba de contar y una prueba local podía mandar por Resend (Task 7.8, 7.6b-N1).
   · RESEND_API_KEY: Resend, por fetch (sin SDK).
   · ninguno: `config` (en producción sin clave se ve como un fallo, nunca como enviado).
   Hechos de Resend que esto usa (verificados en su documentación, ver el informe de la Task 7.6b):
   POST https://api.resend.com/emails con Authorization: Bearer; `to` admite un arreglo; `bcc`, `reply_to`, `subject`,
   `text`, `html`; responde { id }. Exige User-Agent (sin él, 403). Idempotency-Key (1–256 caracteres, 24 h): la misma
   clave con el mismo cuerpo devuelve la respuesta original sin mandar otra vez; con OTRO cuerpo, 409
   `invalid_idempotent_request`; mientras la original sigue en curso, 409 `concurrent_idempotent_requests` (nombres de su
   referencia de errores, verificados en la Task 7.8). Límite: 10 peticiones por segundo por equipo (429; también las
   cuotas diarias y mensuales). */

export type { ErrorCorreo } from './estado'
export interface Mensaje {
  para: string[]
  /** Copia oculta (los informados). */
  cco?: string[]
  /** Responder a (quien envió la solicitud). */
  responderA?: string
  asunto: string; texto: string; html: string
}
export type ResultadoEnvio = { ok: true; id: string | null } | { ok: false; error: ErrorCorreo }

const ENDPOINT = 'https://api.resend.com/emails'
const REMITENTE = 'Kaze <info@ventosolutions.ca>'
/** El tope de una petición: el despachador corre dentro de una acción y no espera más que esto por un correo. */
const TOPE_PETICION_MS = 8000
/** El piso de una petición: con menos, se cortaría aunque Resend la recibiera (un «no respondió» que sí salió). El
 *  despachador no empieza un envío con menos tiempo que esto por delante (fix round 1, C-M1/A-M1). */
export const MINIMO_PETICION_MS = 5000
/** Entre envíos a Resend: 5 por segundo, la mitad del límite del equipo (otras aplicaciones pueden compartirlo). */
const ESPACIADO_RESEND_MS = 200

const env = (k: string): string => (process.env[k] ?? '').trim()
/** Si esto corre en un despliegue de Vercel (producción o preview). */
const enVercel = (): boolean => ['production', 'preview'].includes(env('VERCEL_ENV'))
/** El buzón de prueba, salvo en Vercel. */
const buzonDePrueba = (): string => (enVercel() ? '' : env('KAZE_CORREO_BUZON'))

export function espaciadoMs(): number {
  if (buzonDePrueba()) return 0
  return env('RESEND_API_KEY') ? ESPACIADO_RESEND_MS : 0
}

/** Manda un correo. `clave` es la clave de idempotencia (solicitud/clave/intento). Nunca lanza. */
export async function enviar(m: Mensaje, op: { clave: string; plazoMs?: number }): Promise<ResultadoEnvio> {
  const remitente = env('KAZE_CORREO_REMITENTE') || REMITENTE
  if (/[\u0000-\u001f\u007f]/.test(remitente)) return { ok: false, error: 'config' }
  if (!m.para.length) return { ok: false, error: 'rechazado' }
  const buzon = buzonDePrueba()
  if (buzon) return alBuzon(buzon, remitente, m, op.clave)
  const clave = env('RESEND_API_KEY')
  if (clave) return aResend(clave, remitente, m, op)
  return { ok: false, error: 'config' }
}

async function aResend(clave: string, de: string, m: Mensaje, op: { clave: string; plazoMs?: number }): Promise<ResultadoEnvio> {
  const cuerpo = {
    from: de, to: m.para,
    ...(m.cco?.length ? { bcc: m.cco } : {}),
    ...(m.responderA ? { reply_to: m.responderA } : {}),
    subject: limpiarAsunto(m.asunto), text: m.texto, html: m.html,
  }
  let r: Response
  try {
    r = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + clave, 'Content-Type': 'application/json',
        'Idempotency-Key': op.clave, 'User-Agent': 'kaze/1.0',
      },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(Math.max(MINIMO_PETICION_MS, Math.min(op.plazoMs ?? TOPE_PETICION_MS, TOPE_PETICION_MS))),
    })
  } catch {
    return { ok: false, error: 'red' }        // corte de red o tiempo agotado
  }
  if (r.ok) {
    try {
      const j = (await r.json()) as { id?: unknown }
      return { ok: true, id: typeof j?.id === 'string' ? j.id : null }
    } catch {
      return { ok: true, id: null }           // lo aceptó: se envió aunque la respuesta no se pueda leer
    }
  }
  // Del proveedor se guarda el código, nunca el cuerpo de la respuesta (de un 409 se mira solo el nombre del error).
  if (r.status === 409) return { ok: false, error: (await nombreDeError(r)) === 'invalid_idempotent_request' ? 'rechazado' : 'red' }
  await r.body?.cancel().catch(() => {})
  if (r.status === 429) return { ok: false, error: 'limite' }
  if (r.status === 401 || r.status === 403) return { ok: false, error: 'config' }
  if (r.status === 400 || r.status === 422) return { ok: false, error: 'rechazado' }
  return { ok: false, error: 'red' }            // 5xx y lo demás
}

/** El `name` del error que devolvió Resend ({ statusCode, name, message }), o null. Solo para decidir el código: no se
 *  guarda ni se anota nada del cuerpo. Un 409 `invalid_idempotent_request` (la misma clave con OTRO cuerpo: tras un error
 *  dudoso cambió la plantilla, KAZE_URL o los informados) es un rechazo seguro: `rechazado` hace que el reclamo suba el
 *  intento y la vuelta siguiente (o «Reenviar») use una clave nueva. Como `red` reusaba la misma y fallaba igual hasta que
 *  Resend la olvidara, unas 24 h (Task 7.8, 7.8-M2). `concurrent_idempotent_requests` (la original sigue en curso) y lo
 *  demás siguen siendo `red`: la misma clave, más tarde. */
async function nombreDeError(r: Response): Promise<string | null> {
  try {
    const texto = await r.text()
    if (texto.length > 10_000) return null
    const j = JSON.parse(texto) as unknown
    const nombre = j && typeof j === 'object' && !Array.isArray(j) ? (j as { name?: unknown }).name : undefined
    return typeof nombre === 'string' ? nombre : null
  } catch {
    return null
  }
}

/** El buzón de prueba: una línea JSON por correo. Como Resend, la misma clave de idempotencia devuelve el mismo id sin
 *  escribir otra línea. Gancho de las pruebas: mientras exista `<buzón>.fallo`, falla con el código que contiene
 *  (config, limite, rechazado o red; otra cosa, red) y no escribe nada. */
async function alBuzon(buzon: string, de: string, m: Mensaje, clave: string): Promise<ResultadoEnvio> {
  try {
    const fallo = await leer(buzon + '.fallo')
    if (fallo !== null) {
      const codigo = fallo.trim()
      return { ok: false, error: esErrorCorreo(codigo) ? codigo : 'red' }
    }
    const previo = (await leer(buzon) ?? '').split('\n').filter(Boolean)
      .map(l => { try { return JSON.parse(l) as { id?: unknown; idempotencia?: unknown } } catch { return null } })
      .find(l => l?.idempotencia === clave)
    if (previo && typeof previo.id === 'string') return { ok: true, id: previo.id }
    const id = 'buzon_' + randomUUID()
    const linea = {
      id, idempotencia: clave, de, para: m.para,
      ...(m.cco?.length ? { cco: m.cco } : {}),
      ...(m.responderA ? { responderA: m.responderA } : {}),
      asunto: limpiarAsunto(m.asunto), texto: m.texto, html: m.html, en: new Date().toISOString(),
    }
    await appendFile(buzon, JSON.stringify(linea) + '\n', 'utf8')
    return { ok: true, id }
  } catch {
    return { ok: false, error: 'red' }
  }
}

async function leer(ruta: string): Promise<string | null> {
  try {
    return await readFile(ruta, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}
