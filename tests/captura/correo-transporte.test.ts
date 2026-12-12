import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

// lib/correo/transporte.ts importa server-only, que fuera de un Server Component lanza al importarse.
vi.mock('server-only', () => ({}))
import * as T from '@/lib/correo/transporte'

/* Task 7.6b · El transporte de los correos automáticos (§6.8 enmendado; diseño en la Task 7.6b del plan). Sin el stack y
   SIN red: `fetch` es un doble en todo el archivo (ninguna prueba llega a api.resend.com) y el buzón de prueba escribe en
   un directorio temporal.
   - Selección: KAZE_CORREO_BUZON (un archivo) gana aunque haya clave; si no, RESEND_API_KEY; si no, `config` (en
     producción sin clave se ve como fallo, nunca como enviado).
   - Resend por fetch: la forma de la petición (endpoint, Bearer, Idempotency-Key, User-Agent, reply_to…) y el mapeo de
     sus respuestas a un código: 429 → limite; 401/403 → config; 400/422 y el 409 de la misma clave con otro cuerpo →
     rechazado; red, tiempo agotado, otro 409 y 5xx → red.
     Del proveedor se guarda el código, nunca el cuerpo de la respuesta. */

const MENSAJE: T.Mensaje = {
  para: ['marta@ejemplo.co'], responderA: 'carmen@cota.test', asunto: 'Visto bueno: Conciliación (As-Is v1)',
  texto: 'Hola Marta:\n\n1. Abre este enlace: https://k.co/aprobar/x', html: '<p>Hola Marta:</p>',
}
const CLAVE = '0f1e2d3c-4b5a-4978-8796-a5b4c3d2e1f0/invitacion:11111111-1111-4111-8111-111111111111/1'

let dir: string
let llamadas: { url: string; init: RequestInit }[]
/** El `fetch` de todo el archivo: responde `respuesta` (o lanza `lanza`) y anota lo que se le pidió. */
let respuesta: () => Response
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'kaze-transporte-'))
  llamadas = []
  respuesta = () => new Response(JSON.stringify({ id: 're_123' }), { status: 200, headers: { 'content-type': 'application/json' } })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { llamadas.push({ url: String(url), init }); return respuesta() }))
  vi.stubEnv('KAZE_CORREO_BUZON', '')
  vi.stubEnv('RESEND_API_KEY', '')
  vi.stubEnv('KAZE_CORREO_REMITENTE', '')
  vi.stubEnv('VERCEL', '')
  vi.stubEnv('VERCEL_ENV', '')
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

describe('selección del transporte', () => {
  it('sin buzón ni clave: config, y no se llama a nadie', async () => {
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'config' })
    expect(llamadas).toHaveLength(0)
  })

  it('con el buzón, gana aunque haya clave: escribe una línea JSON y no llama a Resend', async () => {
    const buzon = path.join(dir, 'buzon.jsonl')
    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    vi.stubEnv('RESEND_API_KEY', 're_de_verdad_no')
    const r = await T.enviar(MENSAJE, { clave: CLAVE })
    expect(r.ok).toBe(true)
    expect(llamadas).toHaveLength(0)
    const lineas = readFileSync(buzon, 'utf8').trim().split('\n').map(l => JSON.parse(l))
    expect(lineas).toHaveLength(1)
    expect(lineas[0]).toMatchObject({
      idempotencia: CLAVE, de: 'Kaze <info@ventosolutions.ca>', para: ['marta@ejemplo.co'], responderA: 'carmen@cota.test',
      asunto: MENSAJE.asunto, texto: MENSAJE.texto, html: MENSAJE.html,
    })
    expect(r.ok && r.id).toBe(lineas[0].id)
  })

  it('el buzón respeta la clave de idempotencia como Resend: la misma clave devuelve el mismo id y no escribe otra línea', async () => {
    const buzon = path.join(dir, 'buzon.jsonl')
    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    const a = await T.enviar(MENSAJE, { clave: CLAVE })
    const b = await T.enviar(MENSAJE, { clave: CLAVE })
    const c = await T.enviar(MENSAJE, { clave: CLAVE.replace(/1$/, '2') })
    expect(a).toStrictEqual(b)
    expect(c.ok && a.ok && c.id !== a.id).toBe(true)
    expect(readFileSync(buzon, 'utf8').trim().split('\n')).toHaveLength(2)
  })

  it('el gancho de prueba del buzón: con <buzón>.fallo, falla con ese código y no escribe nada', async () => {
    const buzon = path.join(dir, 'buzon.jsonl')
    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    writeFileSync(buzon + '.fallo', 'limite\n')
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'limite' })
    writeFileSync(buzon + '.fallo', 'cualquier cosa')
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'red' })
    expect(existsSync(buzon)).toBe(false)
  })

  // Fix round 1 (A-M3): el buzón no puede quedar vivo en Vercel (marcaría «enviado» sin mandar nada). Task 7.8 (7.6b-N1):
  // «en Vercel» es VERCEL_ENV production o preview, no VERCEL (que `vercel env pull` y `vercel dev` ponen en local).
  it.each(['production', 'preview'])('en Vercel (VERCEL_ENV=%s) el buzón no cuenta: con la clave, Resend; sin ella, config; no se escribe nada', async entorno => {
    const buzon = path.join(dir, 'buzon.jsonl')
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('VERCEL_ENV', entorno)
    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'config' })
    expect(T.espaciadoMs()).toBe(0)
    vi.stubEnv('RESEND_API_KEY', 're_prueba')
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: true, id: 're_123' })
    expect(llamadas).toHaveLength(1)
    expect(T.espaciadoMs()).toBe(200)
    expect(existsSync(buzon)).toBe(false)
  })

  it('con VERCEL=1 pero VERCEL_ENV=development (vercel dev, vercel env pull) el buzón sí cuenta: gana aunque haya clave', async () => {
    const buzon = path.join(dir, 'buzon.jsonl')
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('VERCEL_ENV', 'development')
    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    vi.stubEnv('RESEND_API_KEY', 're_de_verdad_no')
    expect((await T.enviar(MENSAJE, { clave: CLAVE })).ok).toBe(true)
    expect(llamadas).toHaveLength(0)
    expect(readFileSync(buzon, 'utf8').trim().split('\n')).toHaveLength(1)
    expect(T.espaciadoMs()).toBe(0)
  })

  it('con la clave y sin buzón: Resend', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_prueba')
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: true, id: 're_123' })
    expect(llamadas).toHaveLength(1)
  })

  it('el remitente sale de KAZE_CORREO_REMITENTE; con saltos de línea, es config (no se manda)', async () => {
    vi.stubEnv('RESEND_API_KEY', 're_prueba')
    vi.stubEnv('KAZE_CORREO_REMITENTE', 'Pruebas <otra@ventosolutions.ca>')
    await T.enviar(MENSAJE, { clave: CLAVE })
    expect(JSON.parse(String(llamadas[0].init.body)).from).toBe('Pruebas <otra@ventosolutions.ca>')
    vi.stubEnv('KAZE_CORREO_REMITENTE', 'Kaze <a@b.co>\r\nBcc: x@y.co')
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'config' })
    expect(llamadas).toHaveLength(1)
  })
})

describe('Resend por fetch', () => {
  beforeEach(() => { vi.stubEnv('RESEND_API_KEY', 're_prueba') })

  it('la petición: POST a /emails, Bearer, Idempotency-Key, User-Agent, JSON con from/to/bcc/reply_to/subject/text/html', async () => {
    await T.enviar({ ...MENSAJE, cco: ['diego@ejemplo.co', 'laura@ejemplo.co'] }, { clave: CLAVE })
    const { url, init } = llamadas[0]
    expect(url).toBe('https://api.resend.com/emails')
    expect(init.method).toBe('POST')
    const h = new Headers(init.headers)
    expect(h.get('authorization')).toBe('Bearer re_prueba')
    expect(h.get('idempotency-key')).toBe(CLAVE)
    expect(h.get('content-type')).toBe('application/json')
    expect(h.get('user-agent')).toMatch(/^kaze\//)
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(init.body))).toStrictEqual({
      from: 'Kaze <info@ventosolutions.ca>', to: ['marta@ejemplo.co'], bcc: ['diego@ejemplo.co', 'laura@ejemplo.co'],
      reply_to: 'carmen@cota.test', subject: MENSAJE.asunto, text: MENSAJE.texto, html: MENSAJE.html,
    })
  })

  it('sin cco ni responder a, esos campos no viajan; el asunto sale limpio aunque llegue con saltos', async () => {
    await T.enviar({ ...MENSAJE, responderA: undefined, asunto: 'A\r\nB' }, { clave: CLAVE })
    const body = JSON.parse(String(llamadas[0].init.body))
    expect(body).not.toHaveProperty('bcc')
    expect(body).not.toHaveProperty('reply_to')
    expect(body.subject).toBe('A B')
  })

  const casos: [number, T.ErrorCorreo][] = [
    [429, 'limite'], [401, 'config'], [403, 'config'], [400, 'rechazado'], [422, 'rechazado'],
    [409, 'red'], [500, 'red'], [502, 'red'], [503, 'red'],
  ]
  for (const [status, error] of casos) {
    it(`${status} → ${error}, sin el cuerpo de la respuesta`, async () => {
      respuesta = () => new Response(JSON.stringify({ statusCode: status, name: 'x', message: 'detalle del proveedor con re_prueba' }), { status })
      const r = await T.enviar(MENSAJE, { clave: CLAVE })
      expect(r).toStrictEqual({ ok: false, error })
    })
  }

  // Task 7.8 (7.8-M2): de un 409 se lee SOLO el nombre del error (nombres de la referencia de errores de Resend). La misma
  // clave con OTRO cuerpo (`invalid_idempotent_request`: tras un error dudoso cambió la plantilla, KAZE_URL o los
  // informados) es un rechazo seguro: el reclamo sube el intento y la vuelta siguiente (o «Reenviar») usa una clave nueva.
  // Como `red`, reusaba la misma clave y fallaba igual hasta que Resend la olvidara (24 h). La misma clave aún en curso
  // (`concurrent_idempotent_requests`) sigue siendo `red`: la misma clave, más tarde.
  it('409 invalid_idempotent_request → rechazado; concurrent_idempotent_requests, otro nombre o sin JSON → red', async () => {
    const r409 = (cuerpo: string) => () => new Response(cuerpo, { status: 409, headers: { 'content-type': 'application/json' } })
    const casos409: [string, T.ErrorCorreo][] = [
      [JSON.stringify({ statusCode: 409, name: 'invalid_idempotent_request', message: 'detalle con re_prueba' }), 'rechazado'],
      [JSON.stringify({ statusCode: 409, name: 'concurrent_idempotent_requests', message: 'x' }), 'red'],
      [JSON.stringify({ statusCode: 409, name: 'resource_locked' }), 'red'],
      [JSON.stringify({ name: ['invalid_idempotent_request'] }), 'red'],
      [JSON.stringify(['invalid_idempotent_request']), 'red'],
      ['invalid_idempotent_request', 'red'],
      ['', 'red'],
    ]
    for (const [cuerpo, error] of casos409) {
      respuesta = r409(cuerpo)
      expect(await T.enviar(MENSAJE, { clave: CLAVE }), cuerpo).toStrictEqual({ ok: false, error })
    }
  })

  it('un corte de red o el tiempo agotado → red', async () => {
    respuesta = () => { throw new TypeError('fetch failed') }
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'red' })
    respuesta = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: false, error: 'red' })
  })

  it('un 200 sin id (o sin JSON) se envió igual: ok, sin id', async () => {
    respuesta = () => new Response('no es json', { status: 200 })
    expect(await T.enviar(MENSAJE, { clave: CLAVE })).toStrictEqual({ ok: true, id: null })
  })

  // Fix round 1 (C-M1/A-M1): con un tiempo diminuto una petición se corta aunque Resend sí la reciba; el piso es 5 s
  // (el despachador no empieza un envío con menos por delante).
  it('el tiempo de una petición es el que se le da, entre 5 s y 8 s', async () => {
    const espia = vi.spyOn(AbortSignal, 'timeout')
    await T.enviar(MENSAJE, { clave: CLAVE, plazoMs: 6000 })
    await T.enviar(MENSAJE, { clave: CLAVE, plazoMs: 3000 })
    await T.enviar(MENSAJE, { clave: CLAVE, plazoMs: 1 })
    await T.enviar(MENSAJE, { clave: CLAVE, plazoMs: 60_000 })
    await T.enviar(MENSAJE, { clave: CLAVE })
    expect(espia.mock.calls.map(c => c[0])).toEqual([6000, 5000, 5000, 8000, 8000])
    expect(T.MINIMO_PETICION_MS).toBe(5000)
    espia.mockRestore()
  })
})

describe('espaciado', () => {
  it('Resend: 200 ms entre envíos (la mitad del límite de 10 por segundo del equipo); el buzón y sin configurar, 0', () => {
    vi.stubEnv('RESEND_API_KEY', 're_prueba')
    expect(T.espaciadoMs()).toBe(200)
    vi.stubEnv('KAZE_CORREO_BUZON', path.join(dir, 'b.jsonl'))
    expect(T.espaciadoMs()).toBe(0)
    vi.stubEnv('KAZE_CORREO_BUZON', '')
    vi.stubEnv('RESEND_API_KEY', '')
    expect(T.espaciadoMs()).toBe(0)
  })
})
