import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { adminDb, crearProcesoPrueba, docSemilla, limpiarProcesos } from './_captura'
import { hashCodigo, hashIp, nuevoToken } from '@/lib/aprobar/hash'
import { DURACION_ACCESO_MS, firmarAcceso, leerAcceso, testigoDe } from '@/lib/aprobar/firma'
import { armarFotografia } from '@/lib/captura/fotografia'

/* Task 7.6 · Las server actions de /aprobar/[token]. Son endpoints POST públicos (quien aprueba no tiene
   cuenta): lo que las protege es la capa (lib/data/aprobacion-publica.ts), que exige el token y la cookie
   firmada. Aquí se prueba lo que ponen ELLAS: qué devuelven al navegador (solo `ok` o el código de error,
   nunca la solicitud ni la persona), la cookie que escribe identificarAction (httpOnly, de host, solo para
   este enlace, 8 h) y que la identidad de responderAction sale SOLO de esa cookie. La capa ya tiene sus
   propios tests; esto prueba el cableado.

   Se moquea el entorno de Next (cookies() y headers() necesitan un request scope que aquí no hay) y el
   cliente de servicio apunta al stack local. Ni la capa ni la base se moquean.
   Fix round 1: las acciones leen la cookie de acceso de la cabecera `cookie` cruda (todas las kz_aprobar, no la
   última que se queda Next), así que la cabecera se arma con las cookies de la petición si el test no pone otra. */
const req = vi.hoisted(() => ({
  /** Las cookies que trae la petición. */
  cookies: new Map<string, string>(),
  /** Lo que la acción escribió con cookies().set / delete. */
  escritas: [] as { nombre: string; valor: string; opciones: Record<string, unknown> }[],
  borradas: [] as string[],
  cabeceras: new Headers(),
  /** true: el cliente de servicio lanza ante cualquier uso (prueba que no se tocó la base). */
  sinBase: false,
  /** Lo que la acción dejó con after() para después de responder (Task 7.6b): aquí no corre solo. */
  despues: [] as (() => unknown)[],
}))
vi.mock('server-only', () => ({}))
vi.mock('next/server', () => ({ after: (fn: () => unknown) => { req.despues.push(fn) } }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (nombre: string) => (req.cookies.has(nombre) ? { name: nombre, value: req.cookies.get(nombre) } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => { req.escritas.push({ nombre, valor, opciones }) },
    delete: (nombre: string) => { req.borradas.push(nombre) },
  }),
  headers: async () => {
    const h = new Headers(req.cabeceras)
    if (!h.has('cookie') && req.cookies.size) h.set('cookie', [...req.cookies].map(([n, v]) => `${n}=${v}`).join('; '))
    return h
  },
}))
// Task 7.8 (7.6b-N2): las llamadas al despachador (con qué solicitud y qué opciones); corre el de verdad.
const despachos = vi.hoisted(() => [] as unknown[][])
vi.mock('@/lib/correo/despachar', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/correo/despachar')>()
  return { ...real, despacharCorreos: (...a: Parameters<typeof real.despacharCorreos>) => { despachos.push(a); return real.despacharCorreos(...a) } }
})
vi.mock('@/lib/supabase/admin', async () => {
  const { adminDb: db } = await import('./_captura')
  const sinBase = new Proxy({}, { get(_, prop) { throw new Error('tocó la base: ' + String(prop)) } })
  return { createAdminClient: () => (req.sinBase ? sinBase : db()) }
})

import { identificarAction, responderAction } from '@/app/aprobar/[token]/actions'
import { COOKIE_ACCESO } from '@/lib/aprobar/firma'

const admin = adminDb()
const SECRETO = process.env.KAZE_APROBAR_SECRETO!
const P = (etapa: string, orden: number, num: number, codigo: string) => ({
  etapa, orden, contacto_num: num, nombre: 'N' + num, cargo: 'Cargo ' + num, area: 'Área ' + num,
  correo: `n${num}@ejemplo.co`, codigo, codigo_hash: hashCodigo(codigo),
})
const PERSONAS = [P('vobo', 1, 1, 'CBM-01-P3GM'), P('final', 1, 3, 'CBM-03-R4TN')]

const solicitudes: string[] = []
beforeEach(() => {
  req.cookies.clear(); req.escritas.length = 0; req.borradas.length = 0; req.cabeceras = new Headers(); req.sinBase = false; req.despues.length = 0
  despachos.length = 0
  vi.unstubAllEnvs()
})
afterEach(async () => {
  vi.unstubAllEnvs()
  if (!solicitudes.length) return
  const { error } = await admin.from('aprobacion_intentos').delete().in('solicitud_id', solicitudes)
  if (error) throw error
})
afterAll(() => limpiarProcesos(admin))

async function enviar(personas: unknown[] = PERSONAS) {
  const p = await crearProcesoPrueba(admin)
  const token = nuevoToken()
  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_con_vobo: true, p_token: token,
    p_fotografia: armarFotografia(docSemilla(), 'asis', 1) as never, p_svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: personas as never,
  })
  if (error) throw error
  const r = data as { solicitud?: string }
  if (!r.solicitud) throw new Error('aprobacion_enviar: ' + JSON.stringify(data))
  solicitudes.push(r.solicitud)
  return { token, solicitud: r.solicitud }
}
async function personaDe(solicitud: string, codigo: string) {
  const { data, error } = await admin.from('aprobacion_personas').select('id').eq('solicitud_id', solicitud).eq('codigo_hash', hashCodigo(codigo)).single()
  if (error) throw error
  return data.id
}
async function fila(solicitud: string, codigo: string) {
  const { data, error } = await admin.from('aprobacion_personas').select('decision, comentario, via')
    .eq('solicitud_id', solicitud).eq('codigo_hash', hashCodigo(codigo)).single()
  if (error) throw error
  return data
}
async function intentos(solicitud: string) {
  const { data, error } = await admin.from('aprobacion_intentos').select('ip_hash, ok').eq('solicitud_id', solicitud)
  if (error) throw error
  return data
}
/** Un testigo con forma, pero de ninguna cookie. */
const TESTIGO_NINGUNO = 'A'.repeat(22)
/** Identifica a `codigo` con la acción y deja su cookie en la petición, como haría el navegador. Devuelve el
 *  valor de la cookie (su testigo es el que la página entregaría al pintarse con ella). */
async function entrar(token: string, codigo: string) {
  expect(await identificarAction(token, codigo)).toStrictEqual({ ok: true })
  const c = req.escritas.find(x => x.nombre === COOKIE_ACCESO)
  if (!c) throw new Error('identificarAction no escribió la cookie')
  req.cookies.set(COOKIE_ACCESO, c.valor)
  req.escritas.length = 0
  return c.valor
}

describe('identificarAction', () => {
  it('el nombre de la cookie es kz_aprobar', () => {
    expect(COOKIE_ACCESO).toBe('kz_aprobar')
  })

  it('código válido → { ok: true } y nada más: ni la solicitud ni la persona llegan al navegador', async () => {
    const { token, solicitud } = await enviar()
    const r = await identificarAction(token, 'cbm-01-p3gm')
    expect(r).toStrictEqual({ ok: true })
    const persona = await personaDe(solicitud, 'CBM-01-P3GM')
    expect(JSON.stringify(r)).not.toContain(solicitud)
    expect(JSON.stringify(r)).not.toContain(persona)
  })

  it('la cookie: httpOnly, lax, solo para /aprobar/<token>, 8 h y de host (sin Domain, aunque haya dominio de SSO)', async () => {
    vi.stubEnv('NEXT_PUBLIC_COOKIE_DOMAIN', '.ventosolutions.ca')
    const { token, solicitud } = await enviar()
    expect(await identificarAction(token, 'CBM-01-P3GM')).toStrictEqual({ ok: true })
    expect(req.escritas).toHaveLength(1)
    const [c] = req.escritas
    expect(c.nombre).toBe('kz_aprobar')
    expect(c.opciones).toStrictEqual({ httpOnly: true, secure: false, sameSite: 'lax', path: `/aprobar/${token}`, maxAge: DURACION_ACCESO_MS / 1000 })
    expect(c.opciones).not.toHaveProperty('domain')
    // El valor es la cookie firmada de ESTA solicitud y ESTA persona.
    expect(leerAcceso(SECRETO, c.valor, { solicitud })).toStrictEqual({ solicitud, persona: await personaDe(solicitud, 'CBM-01-P3GM'), vence: expect.any(Number) })
    expect(req.borradas).toEqual([])
  })

  it('en producción la cookie es Secure', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    const { token } = await enviar()
    expect(await identificarAction(token, 'CBM-01-P3GM')).toStrictEqual({ ok: true })
    expect(req.escritas[0].opciones.secure).toBe(true)
  })

  it('sin un código que valga no escribe cookie: devuelve el código de error, sin lanzar', async () => {
    const a = await enviar()
    const retirada = await enviar()
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: retirada.solicitud })).data).toBe('ok')
    const casos: [string, unknown, unknown, string][] = [
      ['código ajeno', a.token, 'CBM-09-ZZZZ', 'codigo'],
      ['código vacío', a.token, '   ', 'codigo'],
      ['código que no es texto', a.token, { codigo: 'CBM-01-P3GM' }, 'codigo'],
      ['código largo', a.token, 'X'.repeat(41), 'codigo'],
      ['token sin forma', 'no-es-token', 'CBM-01-P3GM', 'enlace'],
      ['token que no es texto', 42, 'CBM-01-P3GM', 'enlace'],
      ['token que no existe', nuevoToken(), 'CBM-01-P3GM', 'enlace'],
      ['solicitud retirada', retirada.token, 'CBM-01-P3GM', 'enlace'],
    ]
    for (const [caso, token, codigo, error] of casos) {
      expect(await identificarAction(token, codigo), caso).toStrictEqual({ ok: false, error })
      expect(req.escritas, caso).toEqual([])
    }
  })

  it('ronda cerrada → cerrada, sin cookie', async () => {
    const { token } = await enviar()
    const v = await entrar(token, 'CBM-01-P3GM')
    expect(await responderAction(token, testigoDe(SECRETO, v), 'cambios', 'Falta un paso')).toStrictEqual({ ok: true })
    req.cookies.clear()
    expect(await identificarAction(token, 'CBM-03-R4TN')).toStrictEqual({ ok: false, error: 'cerrada' })
    expect(req.escritas).toEqual([])
  })

  // Task 7.8 (7.6b-N1): «en Vercel» es VERCEL_ENV production o preview, no VERCEL (que `vercel dev` y `vercel env pull`
  // ponen en local, donde no hay borde de Vercel que escriba x-vercel-forwarded-for).
  it.each(['production', 'preview'])('la IP del intento: en Vercel (VERCEL_ENV=%s), la de x-vercel-forwarded-for (nunca x-forwarded-for, que la escribe el cliente)', async entorno => {
    vi.stubEnv('VERCEL', '1')
    vi.stubEnv('VERCEL_ENV', entorno)
    const { token, solicitud } = await enviar()
    req.cabeceras = new Headers({ 'x-forwarded-for': '1.1.1.1', 'x-vercel-forwarded-for': '9.9.9.9, 2.2.2.2' })
    expect(await identificarAction(token, 'CBM-09-ZZZZ')).toStrictEqual({ ok: false, error: 'codigo' })
    expect(await intentos(solicitud)).toEqual([{ ip_hash: hashIp('2.2.2.2', SECRETO), ok: false }])
  })

  it.each([['', ''], ['1', 'development']])('fuera de Vercel (local; VERCEL=%j, VERCEL_ENV=%j), la de x-forwarded-for', async (vercel, entorno) => {
    vi.stubEnv('VERCEL', vercel)
    vi.stubEnv('VERCEL_ENV', entorno)
    const { token, solicitud } = await enviar()
    req.cabeceras = new Headers({ 'x-forwarded-for': '1.1.1.1', 'x-vercel-forwarded-for': '2.2.2.2' })
    expect(await identificarAction(token, 'CBM-09-ZZZZ')).toStrictEqual({ ok: false, error: 'codigo' })
    expect(await intentos(solicitud)).toEqual([{ ip_hash: hashIp('1.1.1.1', SECRETO), ok: false }])
  })

  it('sin KAZE_APROBAR_SECRETO es un error de configuración: lanza y no escribe nada', async () => {
    const { token } = await enviar()
    vi.stubEnv('KAZE_APROBAR_SECRETO', '')
    await expect(identificarAction(token, 'CBM-01-P3GM')).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    expect(req.escritas).toEqual([])
  })
})

describe('responderAction', () => {
  it('con la cookie de identificarAction → { ok: true }, registrada por el enlace, sin tocar la cookie', async () => {
    const { token, solicitud } = await enviar()
    const v = await entrar(token, 'CBM-01-P3GM')
    expect(await responderAction(token, testigoDe(SECRETO, v), 'aprobado', '')).toStrictEqual({ ok: true })
    expect(await fila(solicitud, 'CBM-01-P3GM')).toStrictEqual({ decision: 'aprobado', comentario: null, via: 'enlace' })
    expect(req.escritas).toEqual([])
    expect(req.borradas).toEqual([])
  })

  it('la identidad sale SOLO de la cookie: un argumento de más (otra persona) no cambia quién responde', async () => {
    const { token, solicitud } = await enviar()
    const v = await entrar(token, 'CBM-01-P3GM')
    const rosa = await personaDe(solicitud, 'CBM-03-R4TN')
    const conDeMas = responderAction as unknown as (...a: unknown[]) => Promise<unknown>
    expect(await conDeMas(token, testigoDe(SECRETO, v), 'aprobado', '', rosa, { persona: rosa })).toStrictEqual({ ok: true })
    expect((await fila(solicitud, 'CBM-01-P3GM')).decision).toBe('aprobado')
    expect((await fila(solicitud, 'CBM-03-R4TN')).decision).toBe('pendiente')
  })

  it('sin una cookie que valga para esta solicitud → sesion, y no se registra nada', async () => {
    const a = await enviar(), b = await enviar()
    const marta = await personaDe(a.solicitud, 'CBM-01-P3GM')
    const deB = await entrar(b.token, 'CBM-01-P3GM')
    const casos: [string, string | null][] = [
      ['sin cookie', null],
      ['basura', 'a.b.c.d'],
      ['de OTRA solicitud', deB],
      ['firmada con otro secreto', firmarAcceso(SECRETO + 'x', { solicitud: a.solicitud, persona: marta })],
      ['vencida', firmarAcceso(SECRETO, { solicitud: a.solicitud, persona: marta }, Date.now() - DURACION_ACCESO_MS - 1)],
    ]
    for (const [caso, valor] of casos) {
      req.cookies.clear()
      if (valor !== null) req.cookies.set(COOKIE_ACCESO, valor)
      expect(await responderAction(a.token, valor === null ? TESTIGO_NINGUNO : testigoDe(SECRETO, valor), 'aprobado', ''), caso).toStrictEqual({ ok: false, error: 'sesion' })
    }
    expect((await fila(a.solicitud, 'CBM-01-P3GM')).decision).toBe('pendiente')
  })

  it('lo esperable sale como { ok: false, error }, sin lanzar', async () => {
    const { token } = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-03-R4TN'))
    const casos: [string, unknown, unknown, unknown, string][] = [
      ['etapa final con vistos buenos pendientes', token, 'aprobado', '', 'etapa'],
      ['pide cambios sin decir cuáles', token, 'cambios', '  \n ', 'comentario'],
      ['comentario de más de 4000 caracteres', token, 'cambios', 'x'.repeat(4001), 'comentario_largo'],
      ['decisión desconocida', token, 'quizas', '', 'invalido'],
      ['comentario que no es texto', token, 'cambios', { t: 'x' }, 'invalido'],
      ['token sin forma', 'no-es-token', 'aprobado', '', 'enlace'],
      ['token que no existe', nuevoToken(), 'aprobado', '', 'enlace'],
    ]
    for (const [caso, tk, d, c, error] of casos) expect(await responderAction(tk, t, d, c), caso).toStrictEqual({ ok: false, error })
  })

  it('una respuesta por persona: la segunda → ya_respondio', async () => {
    const { token } = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    expect(await responderAction(token, t, 'aprobado', '')).toStrictEqual({ ok: true })
    expect(await responderAction(token, t, 'aprobado', '')).toStrictEqual({ ok: false, error: 'ya_respondio' })
  })

  it('sin KAZE_APROBAR_SECRETO lanza (configuración) y no registra nada', async () => {
    const { token, solicitud } = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    vi.stubEnv('KAZE_APROBAR_SECRETO', '')
    await expect(responderAction(token, t, 'aprobado', '')).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    expect((await fila(solicitud, 'CBM-01-P3GM')).decision).toBe('pendiente')
  })
})

/* Fix round 1 de la 7.6 (§6.5): una sola cookie por enlace, así que la respuesta va atada al testigo de la página;
   todas las kz_aprobar de la cabecera cuentan; y una acción reenviada entre rutas no se atiende. */
describe('una sola cookie por enlace, en las acciones', () => {
  it('Marta en una pestaña, Rosa en otra (la cookie es ya la de Rosa): la respuesta con el testigo de Marta → otro_codigo, sin registrar nada', async () => {
    const { token, solicitud } = await enviar()
    const tm = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    const tr = testigoDe(SECRETO, await entrar(token, 'CBM-03-R4TN'))
    expect(await responderAction(token, tm, 'cambios', 'Comentario escrito por Marta')).toStrictEqual({ ok: false, error: 'otro_codigo' })
    expect((await fila(solicitud, 'CBM-01-P3GM')).decision).toBe('pendiente')
    expect((await fila(solicitud, 'CBM-03-R4TN')).decision).toBe('pendiente')
    // Con el de Rosa responde Rosa (su etapa aún no está abierta: lo dice la base, no el testigo).
    expect(await responderAction(token, tr, 'aprobado', '')).toStrictEqual({ ok: false, error: 'etapa' })
  })

  it('testigo sin forma → invalido, sin registrar nada', async () => {
    const { token, solicitud } = await enviar()
    await entrar(token, 'CBM-01-P3GM')
    for (const t of [undefined, '', 'x', 'A'.repeat(23)]) expect(await responderAction(token, t, 'aprobado', ''), String(t)).toStrictEqual({ ok: false, error: 'invalido' })
    expect((await fila(solicitud, 'CBM-01-P3GM')).decision).toBe('pendiente')
  })

  it('lee TODAS las kz_aprobar de la cabecera: una plantada (ruta más corta, antes o después) no tapa la buena', async () => {
    for (const orden of ['plantada primero', 'plantada después']) {
      const { token, solicitud } = await enviar()
      const v = await entrar(token, 'CBM-01-P3GM')
      req.cookies.clear()
      const cookie = orden === 'plantada primero' ? `kz_aprobar=plantada; otra=1; kz_aprobar=${v}` : `kz_aprobar=${v}; kz_aprobar=plantada`
      req.cabeceras = new Headers({ cookie })
      expect(await responderAction(token, testigoDe(SECRETO, v), 'aprobado', ''), orden).toStrictEqual({ ok: true })
      expect((await fila(solicitud, 'CBM-01-P3GM')).decision, orden).toBe('aprobado')
    }
  })

  it('una acción reenviada desde otra ruta (x-action-forwarded) → invalido, sin tocar la base ni escribir cookie', async () => {
    const { token, solicitud } = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    req.cabeceras = new Headers({ 'x-action-forwarded': '1', 'x-forwarded-for': '7.7.7.7' })
    req.sinBase = true
    expect(await identificarAction(token, 'CBM-09-ZZZZ')).toStrictEqual({ ok: false, error: 'invalido' })
    expect(await identificarAction(token, 'CBM-01-P3GM')).toStrictEqual({ ok: false, error: 'invalido' })
    expect(await responderAction(token, t, 'aprobado', '')).toStrictEqual({ ok: false, error: 'invalido' })
    expect(req.escritas).toEqual([])
    req.sinBase = false
    expect(await intentos(solicitud)).toEqual([])
    expect((await fila(solicitud, 'CBM-01-P3GM')).decision).toBe('pendiente')
    // Sin la cabecera, lo mismo sí entra.
    req.cabeceras = new Headers()
    expect(await responderAction(token, t, 'aprobado', '')).toStrictEqual({ ok: true })
  })
})

/* Task 7.6b · Tras una respuesta que entró, los correos que el estado deba (la invitación de la etapa que se abre, los
   avisos del cierre) salen DESPUÉS de responder: responderAction lo deja con after() y no lo espera (quien aprueba no
   espera ni se entera de un fallo de correo). El despacho es de la solicitud de la cookie verificada (la del token): de la
   petición no sale ni un id ni una dirección. Sin respuesta registrada, no se deja nada. */
describe('responderAction: los correos, después (after)', () => {
  let dir: string, buzon: string
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'kaze-aprobar-correos-'))
    buzon = path.join(dir, 'buzon.jsonl')
    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    vi.stubEnv('RESEND_API_KEY', '')
    vi.stubEnv('KAZE_URL', 'https://kaze.prueba.test')
  })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })
  const lineas = () => (existsSync(buzon) ? readFileSync(buzon, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l) as { para: string[]; texto: string }) : [])

  it('con ok: deja UN despacho para después y no lo espera; al correr, la invitación de la final de ESA solicitud', async () => {
    const { token } = await enviar()
    const otra = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    // Un argumento de más (otra solicitud) no cambia de qué solicitud es el despacho.
    const conDeMas = responderAction as unknown as (...a: unknown[]) => Promise<unknown>
    expect(await conDeMas(token, t, 'aprobado', '', otra.solicitud)).toStrictEqual({ ok: true })
    expect(req.despues).toHaveLength(1)
    expect(lineas()).toEqual([])
    await req.despues[0]()
    const ls = lineas()
    expect(ls.map(l => l.para)).toEqual([['n3@ejemplo.co']])
    expect(ls[0].texto).toContain('/aprobar/' + token + '\n')
  })

  // Task 7.8 (7.6b-N2): con los 10 s por defecto solo ~5 servían (un envío nuevo empieza con ≥ 5 s por delante), y al
  // abrirse una etapa final con muchas personas las invitaciones de más quedaban «sin enviar» hasta que un miembro
  // actuara. La página fija maxDuration = 60 (tests/captura/max-duration.test.ts); el despacho usa 45 s.
  it('el despacho de después tiene un plazo largo (≥ 30 s y < los 60 s de maxDuration), y es de ESA solicitud', async () => {
    const { token, solicitud } = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    expect(await responderAction(token, t, 'aprobado', '')).toStrictEqual({ ok: true })
    expect(despachos).toEqual([])
    await req.despues[0]()
    expect(despachos).toHaveLength(1)
    const [id, op] = despachos[0] as [string, { plazoMs?: number } | undefined]
    expect(id).toBe(solicitud)
    expect(op?.plazoMs).toBeGreaterThanOrEqual(30_000)
    expect(op?.plazoMs).toBeLessThan(60_000)
  })

  it('sin una respuesta registrada (sesión, etapa, ya respondió, token malo): nada para después', async () => {
    const { token } = await enviar()
    expect(await responderAction(token, TESTIGO_NINGUNO, 'aprobado', '')).toStrictEqual({ ok: false, error: 'sesion' })
    const tr = testigoDe(SECRETO, await entrar(token, 'CBM-03-R4TN'))
    expect(await responderAction(token, tr, 'aprobado', '')).toStrictEqual({ ok: false, error: 'etapa' })
    const tm = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    expect(await responderAction(token, tm, 'aprobado', '')).toStrictEqual({ ok: true })
    req.despues.length = 0
    expect(await responderAction(token, tm, 'aprobado', '')).toStrictEqual({ ok: false, error: 'ya_respondio' })
    expect(await responderAction('no-es-token', tm, 'aprobado', '')).toStrictEqual({ ok: false, error: 'enlace' })
    expect(req.despues).toEqual([])
  })

  it('pedir cambios: el despacho deja el aviso a quien envió', async () => {
    const { token } = await enviar()
    const t = testigoDe(SECRETO, await entrar(token, 'CBM-01-P3GM'))
    expect(await responderAction(token, t, 'cambios', 'Falta el paso 4')).toStrictEqual({ ok: true })
    await req.despues[0]()
    expect(lineas().map(l => l.para)).toEqual([['carmen@cota.test']])
    expect(lineas()[0].texto).toContain('«Falta el paso 4»')
  })
})
