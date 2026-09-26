import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { adminDb, crearProcesoPrueba, docSemilla, limpiarProcesos, type DB } from './_captura'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { armarFotografia, leerFotografia } from '@/lib/captura/fotografia'
import {
  contenidoDeSolicitud, identificar, leerSolicitudPublica, personaPublica, responder,
} from '@/lib/data/aprobacion-publica'

const admin = adminDb()
const SAL = 'sal-de-pruebas-de-al-menos-32-caracteres'   // hashIp exige ≥ 32 caracteres
const NINGUNO = '00000000-0000-4000-8000-000000000000'
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>Revisión · Ñandú</text></svg>'
const PREFIJO_SVG = 'data:image/svg+xml;base64,'

/** Cliente que lanza ante CUALQUIER uso: prueba que una validación responde sin tocar la base. */
const sinBase = new Proxy({}, {
  get(_, prop) { throw new Error('tocó la base: ' + String(prop)) },
}) as unknown as DB

const P = (etapa: string, orden: number, num: number, codigo: string) => ({
  etapa, orden, contacto_num: num, nombre: 'N' + num, cargo: 'Cargo ' + num, area: 'Área ' + num,
  correo: `n${num}@ejemplo.co`, codigo, codigo_hash: hashCodigo(codigo),
})
const PERSONAS = [P('vobo', 1, 1, 'CBM-01-P3GM'), P('vobo', 2, 4, 'CBM-04-C8WQ'), P('final', 1, 3, 'CBM-03-R4TN'), P('final', 2, 5, 'CBM-05-L5HZ')]

/** Solicitudes creadas aquí: afterEach borra SUS intentos (no los de otros archivos). */
const solicitudes: string[] = []
afterEach(async () => {
  if (!solicitudes.length) return
  const { error } = await admin.from('aprobacion_intentos').delete().in('solicitud_id', solicitudes)
  if (error) throw error
})
afterAll(() => limpiarProcesos(admin))

/** Una solicitud válida, creada como el servidor: aprobacion_enviar con la fotografía de la semilla. */
async function enviar(personas: unknown[] = PERSONAS, conVobo = true, svg: string | null = SVG) {
  const p = await crearProcesoPrueba(admin)
  const token = nuevoToken()
  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_con_vobo: conVobo, p_token: token,
    p_fotografia: armarFotografia(docSemilla(), 'asis', 1) as never, p_svg: svg as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: personas as never,
  })
  if (error) throw error
  const r = data as { solicitud?: string; error?: string }
  if (!r.solicitud) throw new Error('aprobacion_enviar: ' + JSON.stringify(data))
  solicitudes.push(r.solicitud)
  return { token, solicitud: r.solicitud }
}
async function personaDe(solicitud: string, codigo: string) {
  const { data, error } = await admin.from('aprobacion_personas').select('id')
    .eq('solicitud_id', solicitud).eq('codigo_hash', hashCodigo(codigo)).single()
  if (error) throw error
  return data.id
}
const ident = (token: string, codigo: string, ip = '1.1.1.1') => identificar(admin, { token, codigo, ip, sal: SAL })
const aprobar = (solicitud: string, persona: string) => responder(admin, { solicitud, persona, decision: 'aprobado', comentario: '' })

describe('leerSolicitudPublica', () => {
  it('token con formato inválido → null sin tocar la base', async () => {
    for (const t of ['no-es-token', '', 'a'.repeat(31), 'a'.repeat(33), 'a'.repeat(31) + '=', 'a'.repeat(31) + '/'])
      expect(await leerSolicitudPublica(sinBase, t), t).toBeNull()
    expect(await leerSolicitudPublica(sinBase, 5 as unknown as string)).toBeNull()
  })
  it('devuelve id, estado, version, numero y conVobo, y nada más', async () => {
    const { token, solicitud } = await enviar()
    const s = await leerSolicitudPublica(admin, token)
    expect(s).toStrictEqual({ id: solicitud, estado: 'revision', version: 'asis', numero: 1, conVobo: true })
    expect(Object.keys(s!).sort()).toEqual(['conVobo', 'estado', 'id', 'numero', 'version'])
  })
  it('token bien formado que no existe → null', async () => {
    expect(await leerSolicitudPublica(admin, nuevoToken())).toBeNull()
  })
})

describe('identificar', () => {
  it('código válido (en minúsculas) → ok con la solicitud y la persona', async () => {
    const { token, solicitud } = await enviar()
    expect(await ident(token, 'cbm-01-p3gm')).toStrictEqual({ ok: true, solicitud, persona: await personaDe(solicitud, 'CBM-01-P3GM') })
  })
  it('forma inválida → error sin tocar la base', async () => {
    const token = nuevoToken()
    const con = (a: { token?: unknown; codigo?: unknown }) =>
      identificar(sinBase, { token: token, codigo: 'CBM-01-P3GM', ip: '1.1.1.1', sal: SAL, ...a } as Parameters<typeof identificar>[1])
    expect(await con({ codigo: 'C'.repeat(41) })).toStrictEqual({ ok: false, error: 'codigo' })
    for (const codigo of ['', '   ', '--- ·', 5, null, undefined, {}])
      expect(await con({ codigo }), JSON.stringify(codigo)).toStrictEqual({ ok: false, error: 'codigo' })
    for (const t of ['no-es-token', '', 'a'.repeat(33), 7, null])
      expect(await con({ token: t }), JSON.stringify(t)).toStrictEqual({ ok: false, error: 'enlace' })
  })
  it('una sal corta es un error de configuración del servidor: lanza, con cualquier entrada', async () => {
    const a = { token: nuevoToken(), codigo: 'CBM-01-P3GM', ip: '1.1.1.1' }
    await expect(identificar(sinBase, { ...a, sal: 'corta' })).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    await expect(identificar(sinBase, { ...a, codigo: '', sal: 'corta' })).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    await expect(identificar(sinBase, { ...a, token: 'malo', sal: '' })).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
  })
  it('el código de OTRA solicitud → codigo', async () => {
    const { token } = await enviar()
    const otra = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    expect(await ident(token, 'CBM-07-QQQQ')).toStrictEqual({ ok: false, error: 'codigo' })
    expect((await ident(otra.token, 'CBM-07-QQQQ')).ok).toBe(true)
  })
  it('token bien formado que no existe → enlace', async () => {
    expect(await ident(nuevoToken(), 'CBM-01-P3GM')).toStrictEqual({ ok: false, error: 'enlace' })
  })
  it('token de una solicitud retirada → cerrada, con su estado', async () => {
    const { token, solicitud } = await enviar()
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: solicitud })).data).toBe('ok')
    expect(await ident(token, 'CBM-01-P3GM')).toStrictEqual({ ok: false, error: 'cerrada', estado: 'retirada' })
  })
  it('10 códigos malos desde la misma IP → intentos, también con el código correcto; otra IP sigue', async () => {
    const { token } = await enviar()
    for (let i = 0; i < 10; i++) expect(await ident(token, 'MAL-00-0000', '9.9.9.9')).toStrictEqual({ ok: false, error: 'codigo' })
    expect(await ident(token, 'CBM-01-P3GM', '9.9.9.9')).toStrictEqual({ ok: false, error: 'intentos' })
    expect((await ident(token, 'CBM-01-P3GM', '8.8.8.8')).ok).toBe(true)
  })
})

describe('personaPublica', () => {
  it('los campos públicos de la persona, y nada más', async () => {
    const { solicitud } = await enviar()
    const p = await personaPublica(admin, solicitud, await personaDe(solicitud, 'CBM-01-P3GM'))
    expect(p).toStrictEqual({
      nombre: 'N1', cargo: 'Cargo 1', etapa: 'vobo', decision: 'pendiente', comentario: null, respondidaAt: null, etapaAbierta: true,
    })
    expect(Object.keys(p!).sort()).toEqual(['cargo', 'comentario', 'decision', 'etapa', 'etapaAbierta', 'nombre', 'respondidaAt'])
  })
  it('una persona de OTRA solicitud → null; ids mal formados → null sin tocar la base', async () => {
    const a = await enviar()
    const b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    expect(await personaPublica(admin, a.solicitud, await personaDe(b.solicitud, 'CBM-07-QQQQ'))).toBeNull()
    expect(await personaPublica(admin, a.solicitud, NINGUNO)).toBeNull()
    for (const [s, p] of [['x', NINGUNO], [NINGUNO, 'x'], ['-'.repeat(36), NINGUNO], ['ABCDEF00-0000-4000-8000-000000000000', NINGUNO]])
      expect(await personaPublica(sinBase, s, p), s + ' ' + p).toBeNull()
  })
  it('etapaAbierta: false para la etapa final con vistos buenos pendientes, true cuando todos aprobaron', async () => {
    const { solicitud } = await enviar()
    const final = await personaDe(solicitud, 'CBM-03-R4TN')
    expect(await personaPublica(admin, solicitud, final)).toMatchObject({ etapa: 'final', etapaAbierta: false })
    expect(await aprobar(solicitud, await personaDe(solicitud, 'CBM-01-P3GM'))).toBe('ok')
    expect((await personaPublica(admin, solicitud, final))!.etapaAbierta).toBe(false)
    expect(await aprobar(solicitud, await personaDe(solicitud, 'CBM-04-C8WQ'))).toBe('ok')
    expect((await personaPublica(admin, solicitud, final))!.etapaAbierta).toBe(true)
  })
})

describe('responder', () => {
  it('forma inválida → sin tocar la base', async () => {
    const r = (a: Partial<Parameters<typeof responder>[1]>) =>
      responder(sinBase, { solicitud: NINGUNO, persona: NINGUNO, decision: 'aprobado', comentario: '', ...a })
    for (const decision of ['otra', 'pendiente', 'APROBADO', '', null, undefined, 1])
      expect(await r({ decision }), String(decision)).toBe('invalido')
    for (const comentario of [5, {}, ['x'], true]) expect(await r({ comentario }), JSON.stringify(comentario)).toBe('invalido')
    expect(await r({ solicitud: 'x' })).toBe('invalido')
    expect(await r({ persona: '-'.repeat(36) })).toBe('invalido')
    expect(await r({ decision: 'cambios', comentario: '' })).toBe('comentario')
    expect(await r({ decision: 'cambios', comentario: ' \n\t ' })).toBe('comentario')
    expect(await r({ decision: 'cambios' })).toBe('comentario')
    expect(await r({ decision: 'cambios', comentario: 'x'.repeat(4001) })).toBe('comentario_largo')
    expect(await r({ comentario: '😀'.repeat(4001) })).toBe('comentario_largo')
  })
  it('el tope de 4.000 se cuenta en caracteres, como Postgres: 4.000 emojis entran', async () => {
    const { solicitud } = await enviar()
    const per = await personaDe(solicitud, 'CBM-01-P3GM')
    expect(await responder(admin, { solicitud, persona: per, decision: 'aprobado', comentario: '😀'.repeat(4000) })).toBe('ok')
    expect((await personaPublica(admin, solicitud, per))!.comentario).toBe('😀'.repeat(4000))
  })
  it('aprobado → ok; el segundo intento → ya_respondio', async () => {
    const { solicitud } = await enviar()
    const per = await personaDe(solicitud, 'CBM-01-P3GM')
    expect(await responder(admin, { solicitud, persona: per, decision: 'aprobado', comentario: 'De acuerdo' })).toBe('ok')
    expect(await personaPublica(admin, solicitud, per)).toMatchObject({ decision: 'aprobado', comentario: 'De acuerdo' })
    expect((await personaPublica(admin, solicitud, per))!.respondidaAt).toBeTruthy()
    expect(await responder(admin, { solicitud, persona: per, decision: 'cambios', comentario: 'Otra cosa' })).toBe('ya_respondio')
  })
  it('la etapa final con vistos buenos pendientes → etapa', async () => {
    const { solicitud } = await enviar()
    expect(await aprobar(solicitud, await personaDe(solicitud, 'CBM-03-R4TN'))).toBe('etapa')
  })
  it('pedir cambios cierra la ronda: quien responde después → cerrada', async () => {
    const { solicitud } = await enviar()
    expect(await responder(admin, { solicitud, persona: await personaDe(solicitud, 'CBM-01-P3GM'), decision: 'cambios', comentario: 'Falta un paso' })).toBe('ok')
    expect(await aprobar(solicitud, await personaDe(solicitud, 'CBM-04-C8WQ'))).toBe('cerrada')
  })
  it('una persona de otra solicitud → persona; una solicitud que no existe → no_existe', async () => {
    const a = await enviar()
    const b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    expect(await aprobar(a.solicitud, await personaDe(b.solicitud, 'CBM-07-QQQQ'))).toBe('persona')
    expect(await aprobar(NINGUNO, await personaDe(a.solicitud, 'CBM-01-P3GM'))).toBe('no_existe')
  })
})

describe('contenidoDeSolicitud', () => {
  it('la fotografía leída, el remitente, la fecha y el SVG como data URL que decodificado es el guardado', async () => {
    const { solicitud } = await enviar()
    const c = await contenidoDeSolicitud(admin, solicitud)
    const { data: fila, error } = await admin.from('aprobacion_solicitudes').select('fotografia, diagrama_svg, enviada_at').eq('id', solicitud).single()
    if (error) throw error
    expect(Object.keys(c).sort()).toEqual(['enviadaAt', 'fotografia', 'remitente', 'svgDataUrl'])
    expect(c.fotografia).toStrictEqual(leerFotografia(fila.fotografia))
    expect(c.fotografia.nombre).toBe(docSemilla().nombre)
    expect(c.remitente).toBe('Carmen Vidal')
    expect(c.enviadaAt).toBe(fila.enviada_at)
    expect(c.svgDataUrl!.startsWith(PREFIJO_SVG)).toBe(true)
    const svg = Buffer.from(c.svgDataUrl!.slice(PREFIJO_SVG.length), 'base64').toString('utf8')
    expect(svg).toBe(fila.diagrama_svg)
    expect(svg).toBe(SVG)
  })
  it('sin SVG → svgDataUrl null', async () => {
    const { solicitud } = await enviar(PERSONAS, true, null)
    expect((await contenidoDeSolicitud(admin, solicitud)).svgDataUrl).toBeNull()
  })
})

describe('nada privado sale', () => {
  it('ni correos, ni códigos, ni hashes, ni el enlace_token, ni ids de las otras personas', async () => {
    const { token, solicitud } = await enviar()
    const salidas: unknown[] = []
    const s = await leerSolicitudPublica(admin, token); salidas.push(s)
    const i = await ident(token, 'CBM-01-P3GM'); salidas.push(i)
    if (!i.ok) throw new Error('identificar falló: ' + i.error)
    salidas.push(await personaPublica(admin, solicitud, i.persona))
    salidas.push(await responder(admin, { solicitud, persona: i.persona, decision: 'aprobado', comentario: 'De acuerdo' }))
    salidas.push(await personaPublica(admin, solicitud, i.persona))
    salidas.push(await contenidoDeSolicitud(admin, solicitud))
    const todo = JSON.stringify(salidas)

    const { data: pers, error } = await admin.from('aprobacion_personas').select('id, codigo, codigo_hash').eq('solicitud_id', solicitud)
    if (error) throw error
    expect(pers).toHaveLength(4)
    const otras = pers.filter(p => p.id !== i.persona)
    expect(otras).toHaveLength(3)
    expect(todo).not.toContain('@')
    expect(todo).not.toContain('CBM-')
    for (const p of pers) {
      expect(p.codigo_hash).toMatch(/^[0-9a-f]{64}$/)
      expect(todo).not.toContain(p.codigo_hash)
      expect(todo).not.toContain(p.codigo)
      expect(todo).not.toContain(p.codigo.replace(/-/g, ''))
    }
    for (const p of otras) expect(todo).not.toContain(p.id)
    expect(todo).not.toContain(token)
    // Lo que sí sale: la solicitud y la persona que se identificó.
    expect(todo).toContain(solicitud)
    expect(todo).toContain(i.persona)
  })
})
