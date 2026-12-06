import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { adminDb, crearProcesoPrueba, docSemilla, limpiarProcesos } from './_captura'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { firmarAcceso, testigoDe } from '@/lib/aprobar/firma'
import { armarFotografia, type Fotografia } from '@/lib/captura/fotografia'
import { fechaCorta } from '@/lib/captura/modelo'
import { MAX_CODIGO, MAX_COMENTARIO } from '@/lib/captura/aprobacion'
import { responderConAcceso, type ErrorIdentificar, type ResultadoRespuesta } from '@/lib/data/aprobacion-publica'

/* Task 7.6 · La página /aprobar/[token], pintada en el servidor con cada estado que devuelve la capa.
   Se pinta el árbol entero (página, componentes de servidor y de cliente) a HTML con react-dom/server: lo
   que se ve sin JavaScript. Lo que viaja además en la carga RSC (las props de los componentes de cliente) lo
   mira el e2e de la página (e2e/aprobar-pagina.spec.ts), que lee el HTML de verdad.

   Se moquea el entorno de Next (cookies() y el router de los componentes de cliente) y el cliente de servicio
   apunta al stack local. La capa y la base son las de verdad. */
const req = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  /** La cabecera `cookie` tal cual (fix round 1: la página lee TODAS las kz_aprobar de ahí). Sin ella, se arma
   *  con `cookies`. */
  cruda: null as string | null,
}))
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (n: string) => (req.cookies.has(n) ? { name: n, value: req.cookies.get(n) } : undefined) }),
  headers: async () => new Headers(req.cruda !== null ? { cookie: req.cruda }
    : req.cookies.size ? { cookie: [...req.cookies].map(([n, v]) => `${n}=${v}`).join('; ') } : {}),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }) }))
vi.mock('@/lib/supabase/admin', async () => {
  const { adminDb: db } = await import('./_captura')
  return { createAdminClient: () => db() }
})

import AprobarPage, { metadata } from '@/app/aprobar/[token]/page'
import AprobarError from '@/app/aprobar/[token]/error'
import { trasIdentificar, trasResponder } from '@/app/aprobar/[token]/_components/textos'

const admin = adminDb()
const SECRETO = process.env.KAZE_APROBAR_SECRETO!
const MARCA_SVG = 'ZQXJ-dibujo-del-diagrama'
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>${MARCA_SVG}</text></svg>`
const P = (etapa: string, orden: number, num: number, codigo: string, nombre: string, cargo: string) => ({
  etapa, orden, contacto_num: num, nombre, cargo, area: 'Área ' + num, correo: `n${num}@ejemplo.co`, codigo, codigo_hash: hashCodigo(codigo),
})
const MARTA = P('vobo', 1, 1, 'CBM-01-P3GM', 'Marta Ríos', 'Analista contable')
const ROSA = P('final', 1, 3, 'CBM-03-R4TN', 'Rosa Álvarez', 'Jefe de contabilidad')

afterAll(() => limpiarProcesos(admin))
beforeEach(() => { req.cookies.clear(); req.cruda = null })

async function enviar(o: { svg?: string | null; fotografia?: Fotografia } = {}) {
  const p = await crearProcesoPrueba(admin)
  const token = nuevoToken()
  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_con_vobo: true, p_token: token,
    p_fotografia: (o.fotografia ?? armarFotografia(docSemilla(), 'asis', 1)) as never, p_svg: (o.svg === undefined ? SVG : o.svg) as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: [MARTA, ROSA] as never,
  })
  if (error) throw error
  const r = data as { solicitud?: string }
  if (!r.solicitud) throw new Error('aprobacion_enviar: ' + JSON.stringify(data))
  const { data: s, error: e2 } = await admin.from('aprobacion_solicitudes').select('enviada_at').eq('id', r.solicitud).single()
  if (e2) throw e2
  return { token, solicitud: r.solicitud, enviadaAt: s.enviada_at }
}
async function personaDe(solicitud: string, codigo: string) {
  const { data, error } = await admin.from('aprobacion_personas').select('id').eq('solicitud_id', solicitud).eq('codigo_hash', hashCodigo(codigo)).single()
  if (error) throw error
  return data.id
}
const galleta = async (solicitud: string, codigo: string) => firmarAcceso(SECRETO, { solicitud, persona: await personaDe(solicitud, codigo) })

/** El HTML de /aprobar/<token> con la cookie de acceso `cookie` (o sin ella). */
async function html(token: string, cookie?: string) {
  if (cookie) req.cookies.set('kz_aprobar', cookie)
  else req.cookies.delete('kz_aprobar')
  return renderToStaticMarkup(await AprobarPage({ params: Promise.resolve({ token }) }))
}
const NOMBRE = docSemilla().nombre
/** Lo que solo sale con el contenido del proceso. */
const DEL_CONTENIDO = [NOMBRE, 'En pocas palabras', 'SIPOC', 'Diagrama', 'El proceso paso a paso', 'data:image']
/** El texto visible de un fragmento de HTML (para buscar frases sin las etiquetas de en medio). */
const texto = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&')

describe('metadatos', () => {
  it('título, noindex/nofollow y sin Referer', () => {
    expect(metadata).toStrictEqual({ title: 'Kaze · Solicitud de aprobación', robots: { index: false, follow: false }, referrer: 'no-referrer' })
  })
})

describe('mensajes de estado: solo el mensaje, sin el contenido ni el formulario', () => {
  it('token sin forma, que no existe o retirado (con una cookie válida) → «Este enlace no es válido o fue retirado.»', async () => {
    const r = await enviar()
    const cookie = await galleta(r.solicitud, 'CBM-01-P3GM')
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: r.solicitud })).data).toBe('ok')
    for (const [caso, h] of [['sin forma', await html('no-es-un-token')], ['inexistente', await html(nuevoToken())], ['retirada', await html(r.token, cookie)]]) {
      expect(h, caso).toContain('<p role="status">Este enlace no es válido o fue retirado.</p>')
      expect(h, caso).toContain('Solicitud de aprobación')
      for (const x of [...DEL_CONTENIDO, 'Tu código', 'Tu respuesta']) expect(h, `${caso} · ${x}`).not.toContain(x)
    }
  })

  it('ronda cerrada por cambios, o aprobada', async () => {
    const r = await enviar()
    const marta = await galleta(r.solicitud, 'CBM-01-P3GM')
    expect(await responderConAcceso(admin, { token: r.token, cookie: marta, testigo: testigoDe(SECRETO, marta), secreto: SECRETO, decision: 'cambios', comentario: 'Falta un paso' })).toBe('ok')
    for (const c of [marta, undefined]) {
      const h = await html(r.token, c)
      expect(h).toContain('<p role="status">Esta ronda se cerró porque alguien pidió cambios. Te llegará un enlace nuevo.</p>')
      for (const x of [...DEL_CONTENIDO, 'Tu código', 'Falta un paso']) expect(h, x).not.toContain(x)
    }
    const b = await enviar()
    for (const codigo of ['CBM-01-P3GM', 'CBM-03-R4TN']) {
      const cookie = await galleta(b.solicitud, codigo)
      expect(await responderConAcceso(admin, { token: b.token, cookie, testigo: testigoDe(SECRETO, cookie), secreto: SECRETO, decision: 'aprobado', comentario: '' })).toBe('ok')
    }
    const h = await html(b.token, await galleta(b.solicitud, 'CBM-03-R4TN'))
    expect(h).toContain('<p role="status">Este proceso ya quedó aprobado.</p>')
    for (const x of DEL_CONTENIDO) expect(h, x).not.toContain(x)
  })
})

describe('sin una cookie de acceso que valga: solo el formulario del código', () => {
  it('pide el código y no pinta nada del proceso', async () => {
    const r = await enviar(), otra = await enviar()
    const casos: [string, string | undefined][] = [
      ['sin cookie', undefined],
      ['basura', 'a.b.c.d'],
      ['de OTRA solicitud', await galleta(otra.solicitud, 'CBM-01-P3GM')],
      ['firmada con otro secreto', firmarAcceso(SECRETO + 'x', { solicitud: r.solicitud, persona: await personaDe(r.solicitud, 'CBM-01-P3GM') })],
    ]
    for (const [caso, cookie] of casos) {
      const h = await html(r.token, cookie)
      expect(h, caso).toContain('Tu respuesta')
      expect(h, caso).toContain('Escribe el código que llegó en tu correo.')
      expect(h, caso).toMatch(/<label[^>]*for="codigo"[^>]*>Tu código<\/label>/)
      expect(h, caso).toMatch(new RegExp(`<input[^>]*id="codigo"[^>]*maxlength="${MAX_CODIGO}"`, 'i'))
      expect(h, caso).toContain('placeholder="Ej.: ABC-01-XXXX"')
      expect(h, caso).toContain('>Continuar</button>')
      for (const x of [...DEL_CONTENIDO, 'Hola,', 'Marta', 'Rosa', 'Enviar mi respuesta']) expect(h, `${caso} · ${x}`).not.toContain(x)
    }
  })
})

describe('con acceso: «Tu respuesta» y el contenido', () => {
  it('visto bueno: el saludo, las dos opciones y el CTA; la cabecera dice «Solicitud de visto bueno»', async () => {
    const r = await enviar()
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-01-P3GM'))
    expect(texto(h)).toContain('Hola, Marta Ríos (Analista contable). Te piden tu visto bueno de As-Is v1.')
    expect(h).toContain('Solicitud de visto bueno')
    expect(h).toContain('Estoy de acuerdo: doy mi visto bueno')
    expect(h).toContain('Pido cambios')
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*class="[^"]*kz-btn--acento[^"]*"[^>]*>Enviar mi respuesta<\/button>/)
    // «¿Qué hay que cambiar?» aparece al elegir «Pido cambios» (en el cliente).
    expect(h).not.toContain('¿Qué hay que cambiar?')
  })

  it('aprobación final con vistos buenos pendientes: «Tu etapa aún no está abierta», sin opciones, con el contenido', async () => {
    const r = await enviar()
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-03-R4TN'))
    expect(texto(h)).toContain('Hola, Rosa Álvarez (Jefe de contabilidad). Te piden tu aprobación de As-Is v1.')
    expect(h).toContain('Solicitud de aprobación')
    expect(h).toContain('Tu etapa aún no está abierta: faltan vistos buenos.')
    for (const x of ['Estoy de acuerdo', 'Pido cambios', 'Enviar mi respuesta']) expect(h, x).not.toContain(x)
    expect(h).toContain('<h2>En pocas palabras</h2>')
  })

  it('ya respondió: muestra su respuesta y la fecha, sin opciones', async () => {
    const r = await enviar()
    const cookie = await galleta(r.solicitud, 'CBM-01-P3GM')
    expect(await responderConAcceso(admin, { token: r.token, cookie, testigo: testigoDe(SECRETO, cookie), secreto: SECRETO, decision: 'aprobado', comentario: '' })).toBe('ok')
    const { data, error } = await admin.from('aprobacion_personas').select('respondida_at').eq('id', await personaDe(r.solicitud, 'CBM-01-P3GM')).single()
    if (error) throw error
    const t = texto(await html(r.token, cookie))
    expect(t).toContain(`Ya respondiste el ${fechaCorta(data.respondida_at)}.`)
    expect(t).toContain(`Doy mi visto bueno a «${NOMBRE}» (${docSemilla().codigoDoc} · As-Is v1).`)
    for (const x of ['Estoy de acuerdo', 'Enviar mi respuesta']) expect(t, x).not.toContain(x)
  })

  it('el contenido, en el orden de fotografia.js, y «Tu respuesta» antes (arriba en el teléfono)', async () => {
    const r = await enviar()
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-01-P3GM'))
    const orden = ['<h2 id="t-resp">Tu respuesta</h2>', `<h1>${NOMBRE}</h1>`, 'aria-label="Contenido"', '<h2>En pocas palabras</h2>', '<h2>SIPOC</h2>',
      '<h2>Diagrama</h2>', '<h2>El proceso paso a paso</h2>', '<h2>Formatos</h2>', 'Si el proceso cambia, recibirás una nueva.']
    const pos = orden.map(x => h.indexOf(x))
    for (const [i, p] of pos.entries()) expect(p, orden[i]).toBeGreaterThanOrEqual(0)
    expect([...pos].sort((a, b) => a - b)).toEqual(pos)
    const t = texto(h)
    expect(t).toContain(`${docSemilla().codigoDoc} · As-Is v1 · enviado por Carmen Vidal el ${fechaCorta(r.enviadaAt)}`)
    expect(t).toContain(`Fotografía de As-Is v1 tomada el ${fechaCorta(r.enviadaAt)} con Kaze · Captura de procesos. Si el proceso cambia, recibirás una nueva.`)
    for (const id of ['resumen', 'sipoc', 'diagrama', 'pasos', 'formatos']) expect(h, id).toContain(`id="${id}"`)
    for (const x of ['href="#resumen"', 'href="#sipoc"', 'href="#diagrama"', 'href="#pasos"', 'href="#formatos"']) expect(h, x).toContain(x)
    expect(h).toContain('Los archivos de los formatos no van en esta fotografía.')
    expect(t).toMatch(/Fase 1: /)
  })

  it('el diagrama va SOLO como <img src="data:image/svg+xml;base64,…">: su marcado no está en el HTML', async () => {
    const r = await enviar()
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-01-P3GM'))
    const img = h.match(/<img[^>]*>/g) ?? []
    expect(img).toHaveLength(1)
    const etiqueta = img[0] ?? ''
    expect(etiqueta).toContain('alt="Diagrama del proceso"')
    const src = etiqueta.match(/src="([^"]*)"/)?.[1] ?? ''
    expect(src.startsWith('data:image/svg+xml;base64,')).toBe(true)
    expect(Buffer.from(src.slice('data:image/svg+xml;base64,'.length), 'base64').toString('utf8')).toBe(SVG)
    expect(h).not.toContain(MARCA_SVG)
    // Zoom con botones (en el cliente): Acercar, Alejar y Ajustar al ancho.
    for (const x of ['aria-label="Acercar"', 'aria-label="Alejar"', 'Ajustar al ancho']) expect(h, x).toContain(x)
  })

  it('sin SVG: «El diagrama no se pudo incluir en esta fotografía.»', async () => {
    const r = await enviar({ svg: null })
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-01-P3GM'))
    expect(h).toContain('El diagrama no se pudo incluir en esta fotografía.')
    expect(h).not.toContain('<img')
  })

  it('en el HTML no hay ids, correos, códigos, hashes ni el remitente_correo', async () => {
    const r = await enviar()
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-01-P3GM'))
    const { data: pers, error } = await admin.from('aprobacion_personas').select('id, codigo, codigo_hash, correo').eq('solicitud_id', r.solicitud)
    if (error) throw error
    expect(h).not.toContain(r.solicitud)
    expect(h).not.toContain('@')
    for (const p of pers) for (const x of [p.id, p.codigo, p.codigo_hash, p.correo ?? p.id, p.codigo.replace(/-/g, '')]) expect(h, x).not.toContain(x)
  })

  it('lo que escribió el analista se pinta como texto: un <script> o un atributo en el nombre no se vuelven marcado', async () => {
    const malo = '<script>alert(1)</script><img src=x onerror=alert(2)>"><a href="javascript:alert(3)">x</a>'
    const foto = armarFotografia({ ...docSemilla(), nombre: malo, objetivo: malo, alcance: malo }, 'asis', 1)
    const r = await enviar({ fotografia: foto })
    const h = await html(r.token, await galleta(r.solicitud, 'CBM-01-P3GM'))
    expect(h).not.toContain('<script>')
    expect(h).not.toMatch(/<img[^>]*onerror/)
    expect(h).not.toContain('href="javascript:')
    expect(h).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(h.match(/<img[^>]*>/g)).toHaveLength(1)   // solo la del diagrama
  })
})

describe('qué hace el cliente con cada resultado de las acciones', () => {
  it('identificarAction: ok, cerrada y enlace recargan la página (el foco a la primera opción, solo con ok); lo demás es un mensaje junto al campo', () => {
    expect(trasIdentificar({ ok: true })).toStrictEqual({ tipo: 'refrescar', foco: true })
    const esperado: Record<ErrorIdentificar, ReturnType<typeof trasIdentificar>> = {
      enlace: { tipo: 'refrescar', foco: false },
      cerrada: { tipo: 'refrescar', foco: false },
      codigo: { tipo: 'error', texto: 'Ese código no corresponde a esta solicitud.' },
      intentos: { tipo: 'error', texto: 'Demasiados intentos; vuelve a intentarlo en unos minutos.' },
      ocupado: { tipo: 'error', texto: 'No se pudo comprobar el código ahora mismo; inténtalo de nuevo en unos segundos.' },
      invalido: { tipo: 'error', texto: 'No se pudo comprobar el código. Inténtalo de nuevo.' },
    }
    for (const [error, r] of Object.entries(esperado) as [ErrorIdentificar, ReturnType<typeof trasIdentificar>][])
      expect(trasIdentificar({ ok: false, error }), error).toStrictEqual(r)
  })

  it('responderAction: ok muestra lo enviado SIN recargar; sesion y otro_codigo no recargan ni borran el comentario; los cierres recargan', () => {
    expect(trasResponder({ ok: true })).toStrictEqual({ tipo: 'resumen' })
    const esperado: Record<Exclude<ResultadoRespuesta, 'ok'>, ReturnType<typeof trasResponder>> = {
      sesion: { tipo: 'sesion', texto: 'Tu acceso venció. Copia tu comentario si lo necesitas y vuelve a escribir tu código.', boton: 'Escribir mi código' },
      otro_codigo: {
        tipo: 'sesion', boton: 'Volver a cargar',
        texto: 'En este navegador se escribió otro código (quizá en otra pestaña), así que tu respuesta no se envió. Copia tu comentario si lo necesitas y vuelve a cargar la página.',
      },
      enlace: { tipo: 'refrescar' },
      cerrada: { tipo: 'refrescar' },
      ya_respondio: { tipo: 'refrescar' },
      etapa: { tipo: 'refrescar' },
      comentario: { tipo: 'error', texto: 'Escribe qué hay que cambiar.' },
      comentario_largo: { tipo: 'error', texto: 'Máximo 4.000 caracteres.' },
      ocupado: { tipo: 'error', texto: 'No se pudo enviar tu respuesta ahora mismo; inténtalo de nuevo en unos segundos.' },
      invalido: { tipo: 'error', texto: 'No se pudo enviar tu respuesta. Inténtalo de nuevo.' },
    }
    for (const [error, r] of Object.entries(esperado) as [Exclude<ResultadoRespuesta, 'ok'>, ReturnType<typeof trasResponder>][])
      expect(trasResponder({ ok: false, error }), error).toStrictEqual(r)
    // El tope del mensaje es el de la capa.
    expect(MAX_COMENTARIO).toBe(4000)
  })
})


/* Fix round 1 de la 7.6 (§6.5). */
describe('fix round 1: el formulario del código, «¿No eres…?», todas las cookies y el error de la ruta', () => {
  it('el formulario del código no tiene `name` y es POST: un envío antes de hidratar no pone el código en la URL', async () => {
    const r = await enviar()
    const h = await html(r.token)
    const form = h.match(/<form[^>]*>/)?.[0] ?? ''
    expect(form).toMatch(/method="post"/)
    expect(form).not.toMatch(/action=/)
    expect(h).toMatch(/<input[^>]*id="codigo"/)
    expect(h).not.toMatch(/<input[^>]*name=/)
    expect(h).not.toMatch(/<button[^>]*name=/)
  })

  it('con acceso, «¿No eres {nombre}? Escribe tu código», en cada estado del panel', async () => {
    const r = await enviar()
    const marta = await galleta(r.solicitud, 'CBM-01-P3GM'), rosa = await galleta(r.solicitud, 'CBM-03-R4TN')
    const boton = (nombre: string) => new RegExp(`<button[^>]*type="button"[^>]*class="kz-link"[^>]*>¿No eres ${nombre}\\? Escribe tu código</button>`)
    expect(await html(r.token, marta)).toMatch(boton('Marta Ríos'))
    expect(await html(r.token, rosa)).toMatch(boton('Rosa Álvarez'))     // etapa no abierta
    expect(await responderConAcceso(admin, { token: r.token, cookie: marta, testigo: testigoDe(SECRETO, marta), secreto: SECRETO, decision: 'aprobado', comentario: '' })).toBe('ok')
    expect(await html(r.token, marta)).toMatch(boton('Marta Ríos'))      // ya respondió
    // Sin acceso no hay a quién nombrar.
    expect(await html(r.token)).not.toContain('¿No eres')
  })

  it('todas las kz_aprobar de la cabecera: una plantada antes o después no tapa la buena', async () => {
    const r = await enviar()
    const marta = await galleta(r.solicitud, 'CBM-01-P3GM')
    for (const cruda of [`kz_aprobar=plantada; kz_aprobar=${marta}`, `kz_aprobar=${marta}; kz_aprobar=plantada`, `otra=1; kz_aprobar=${marta}`]) {
      req.cruda = cruda
      const h = renderToStaticMarkup(await AprobarPage({ params: Promise.resolve({ token: r.token }) }))
      expect(texto(h), cruda).toContain('Hola, Marta Ríos (Analista contable).')
    }
  })

  it('error.tsx de la ruta: copy para quien aprueba (reintentar o avisar a quien envió el enlace), no la del equipo', () => {
    const h = renderToStaticMarkup(AprobarError({ error: new Error('boom'), unstable_retry: () => {} }))
    const t = texto(h)
    expect(t).toContain('No se pudo cargar esta solicitud.')
    expect(t).toContain('Vuelve a intentarlo en unos minutos. Si sigue sin cargar, avisa a quien te envió el enlace.')
    expect(h).toMatch(/<button[^>]*type="button"[^>]*>Reintentar<\/button>/)
    expect(h).toContain('Solicitud de aprobación')     // la cabecera de la página
    for (const x of ['avisa al equipo', 'boom']) expect(t, x).not.toContain(x)
  })
})
