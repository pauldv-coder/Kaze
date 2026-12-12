import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, docSemilla, limpiarProcesos, type DB } from './_captura'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { armarFotografia } from '@/lib/captura/fotografia'

// lib/correo/* importa server-only, que fuera de un Server Component lanza al importarse.
vi.mock('server-only', () => ({}))
import { despacharCorreos } from '@/lib/correo/despachar'

/* Task 7.6b · Correos automáticos de aprobación (§6.8 enmendado; diseño en la Task 7.6b del plan), contra el stack local:
   - kaze.aprobacion_correos: los miembros leen; el anónimo y un autenticado sin perfil (CMS, HUB), nada; nadie con sesión
     escribe (solo service_role).
   - kaze.aprobacion_correo_reclamar: el reclamo atómico (gana uno solo), lo enviado no se reclama sin forzar, un reclamo
     vencido (más de 5 min) se reclama otra vez CON EL MISMO intento (la misma clave de idempotencia evita el duplicado),
     un error o forzar suben el intento; solo service_role la ejecuta.
   - despacharCorreos: calcula lo que se debe a partir del ESTADO y lo manda por el buzón de prueba (KAZE_CORREO_BUZON):
     ningún correo real. Las direcciones salen solo de la base. */

const admin = adminDb()
let miembro: DB, ajeno: DB, miembroId: string
let dir: string, buzon: string
const KAZE = 'https://kaze.prueba.test'

beforeAll(async () => {
  ({ db: miembro, userId: miembroId } = await sesionDe('carmen@cota.test'))
  ;({ db: ajeno } = await sesionDe('ajeno@cota.test'))
})
afterAll(() => limpiarProcesos(admin))
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'kaze-correos-'))
  buzon = path.join(dir, 'buzon.jsonl')
  vi.stubEnv('KAZE_CORREO_BUZON', buzon)
  vi.stubEnv('RESEND_API_KEY', '')
  vi.stubEnv('KAZE_URL', KAZE)
  // Las vueltas con fallos anotan «[correos] …» a propósito: en silencio (la prueba de la consola pone su propio espía).
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

type Linea = { id: string; idempotencia: string; de: string; para: string[]; cco?: string[]; responderA?: string; asunto: string; texto: string; html: string }
const lineas = (): Linea[] => (existsSync(buzon) ? readFileSync(buzon, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [])

const P = (etapa: 'vobo' | 'final', orden: number, num: number, nombre: string, correo: string | null, codigo: string) => ({
  etapa, orden, contacto_num: num, nombre, cargo: 'Cargo ' + num, area: 'Área ' + num, correo, codigo, codigo_hash: hashCodigo(codigo),
})
const MARTA = P('vobo', 1, 1, 'Marta Ríos', 'marta.rios@ejemplo.co', 'CBM-01-P3GM')
const CARLOS = P('vobo', 2, 4, 'Carlos Méndez', 'carlos.mendez@ejemplo.co', 'CBM-04-C8WQ')
const ROSA = P('final', 1, 3, 'Rosa Álvarez', 'rosa.alvarez@ejemplo.co', 'CBM-03-R4TN')
const SIN_CORREO = P('vobo', 3, 5, 'Laura Gómez', null, 'CBM-05-L5HZ')

/** Un proceso de la semilla (Diego López es informado, con correo) en revisión, enviado por Carmen. */
async function enviar(personas: unknown[] = [MARTA, ROSA], conVobo = true, documento?: unknown) {
  const p = await crearProcesoPrueba(admin, documento ? { documento: documento as never } : {})
  const token = nuevoToken()
  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_con_vobo: conVobo, p_token: token,
    p_fotografia: armarFotografia({ ...docSemilla(), nombre: 'TEST · Conciliación bancaria mensual' }, 'asis', 1) as never, p_svg: null as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: personas as never,
  })
  if (error) throw error
  const sol = (data as { solicitud?: string }).solicitud
  if (!sol) throw new Error('aprobacion_enviar: ' + JSON.stringify(data))
  const pers = await admin.from('aprobacion_personas').select('id, nombre').eq('solicitud_id', sol)
  if (pers.error) throw pers.error
  const de = (nombre: string) => pers.data.find(x => x.nombre === nombre)!.id
  return { proceso: p.id, sol, token, de }
}
/** Responde por el enlace (como /aprobar) o a mano (como registrarManual), con la función de verdad. */
async function responder(sol: string, persona: string, decision: 'aprobado' | 'cambios', via: 'enlace' | 'manual' = 'enlace', comentario: string | null = null) {
  const { data, error } = await admin.rpc('aprobacion_registrar', {
    p_solicitud: sol, p_persona: persona, p_decision: decision, p_comentario: comentario as never, p_via: via,
    p_registrada_por: (via === 'manual' ? miembroId : null) as never,
    p_fecha: (via === 'manual' ? new Date().toISOString() : null) as never,
  })
  if (error) throw error
  if (data !== 'ok') throw new Error('aprobacion_registrar: ' + JSON.stringify(data))
}
/** Una fila enviada que salió hace `s` segundos: el enfriamiento del forzado se cuenta desde reclamado_at (el reloj de la
 *  base; Task 7.8, 7.6b-N4), así que se atrasan los dos. */
const salioHace = (s: number) => {
  const t = new Date(Date.now() - s * 1000).toISOString()
  return { reclamado_at: t, enviado_at: t }
}
const reclamar = (db: DB, p_solicitud: string, p_clave: string, p_persona: string | null, p_forzar = false) =>
  db.rpc('aprobacion_correo_reclamar', { p_solicitud, p_clave, p_persona: p_persona as never, p_forzar })
async function correos(sol: string) {
  const { data, error } = await admin.from('aprobacion_correos').select('clave, persona_id, estado, error, intentos, proveedor_id, reclamado_at, enviado_at')
    .eq('solicitud_id', sol).order('clave').order('id')
  if (error) throw error
  return data
}

describe('kaze.aprobacion_correos: quién lee y quién escribe', () => {
  it('un miembro lee los correos de una solicitud; el anónimo no tiene permiso y un autenticado sin perfil no ve nada', async () => {
    const { sol, de } = await enviar()
    const r = await reclamar(admin, sol, 'invitacion:' + de('Marta Ríos'), de('Marta Ríos'))
    expect(r.error).toBeNull()
    const m = await miembro.from('aprobacion_correos').select('clave, estado').eq('solicitud_id', sol)
    expect(m.error).toBeNull()
    expect(m.data).toEqual([{ clave: 'invitacion:' + de('Marta Ríos'), estado: 'reclamado' }])
    const a = await anonDb().from('aprobacion_correos').select('clave').eq('solicitud_id', sol)
    expect(a.error?.code).toBe('42501')
    const x = await ajeno.from('aprobacion_correos').select('clave').eq('solicitud_id', sol)
    expect(x.error).toBeNull()
    expect(x.data).toEqual([])
  })

  it('nadie con sesión escribe: ni insert, ni update, ni delete (sin privilegio)', async () => {
    const { sol, de } = await enviar()
    await reclamar(admin, sol, 'invitacion:' + de('Marta Ríos'), de('Marta Ríos'))
    const ins = await miembro.from('aprobacion_correos').insert({ solicitud_id: sol, clave: 'cambios', estado: 'enviado', enviado_at: new Date().toISOString() })
    expect(ins.error?.code).toBe('42501')
    expect(ins.error?.message).toMatch(/permission denied for table aprobacion_correos/)
    const up = await miembro.from('aprobacion_correos').update({ estado: 'enviado' }).eq('solicitud_id', sol)
    expect(up.error?.code).toBe('42501')
    const del = await miembro.from('aprobacion_correos').delete().eq('solicitud_id', sol)
    expect(del.error?.code).toBe('42501')
    expect((await correos(sol)).map(c => c.estado)).toEqual(['reclamado'])
  })

  it('aprobacion_correo_reclamar solo la ejecuta service_role (ni un miembro ni el anónimo)', async () => {
    const { sol, de } = await enviar()
    for (const db of [miembro, ajeno]) {
      const r = await reclamar(db, sol, 'invitacion:' + de('Marta Ríos'), de('Marta Ríos'))
      expect(r.error?.code).toBe('42501')
      expect(r.error?.message).toMatch(/permission denied for function aprobacion_correo_reclamar/)
    }
    // El anónimo ni siquiera tiene usage sobre kaze: se le niega el esquema antes que la función.
    expect((await reclamar(anonDb(), sol, 'invitacion:' + de('Marta Ríos'), de('Marta Ríos'))).error?.code).toBe('42501')
    expect(await correos(sol)).toEqual([])
  })

  it('borrar la solicitud borra sus correos', async () => {
    const { sol, de } = await enviar()
    await reclamar(admin, sol, 'invitacion:' + de('Marta Ríos'), de('Marta Ríos'))
    const d = await admin.from('aprobacion_solicitudes').delete().eq('id', sol)
    expect(d.error).toBeNull()
    expect(await correos(sol)).toEqual([])
  })
})

describe('aprobacion_correo_reclamar', () => {
  it('el primero reclama con intento 1; varios a la vez: gana uno solo (varias veces)', async () => {
    const { sol, de } = await enviar([MARTA, CARLOS, ROSA])
    for (const nombre of ['Marta Ríos', 'Carlos Méndez']) {
      const id = de(nombre)
      const rs = await Promise.all(Array.from({ length: 4 }, () => reclamar(admin, sol, 'invitacion:' + id, id)))
      for (const r of rs) expect(r.error).toBeNull()
      const ganadores = rs.filter(r => r.data !== null)
      expect(ganadores, nombre).toHaveLength(1)
      expect(ganadores[0].data).toMatchObject({ id: expect.any(String), intentos: 1, reclamado_at: expect.any(String) })
    }
    expect((await correos(sol)).map(c => [c.estado, c.intentos])).toEqual([['reclamado', 1], ['reclamado', 1]])
  })

  // Fix round 1 (A-M2): forzar lo que ya salió es mandarlo otra vez; un miembro no puede hacerlo en bucle: solo si salió
  // hace más de un minuto (si no, `espera`, sin tocar la fila).
  it('lo enviado no se reclama sin forzar; forzando, solo si salió hace más de un minuto (si no, espera), con el intento siguiente', async () => {
    const { sol, de } = await enviar()
    const clave = 'invitacion:' + de('Marta Ríos')
    await reclamar(admin, sol, clave, de('Marta Ríos'))
    await admin.from('aprobacion_correos').update({ estado: 'enviado', ...salioHace(50) }).eq('solicitud_id', sol)
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'))).data).toBeNull()
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'), true)).data).toEqual({ error: 'espera' })
    expect(await correos(sol)).toMatchObject([{ estado: 'enviado', intentos: 1 }])
    await admin.from('aprobacion_correos').update(salioHace(70)).eq('solicitud_id', sol)
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'))).data).toBeNull()
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'), true)).data).toMatchObject({ intentos: 2 })
    expect(await correos(sol)).toMatchObject([{ estado: 'reclamado', intentos: 2, enviado_at: expect.any(String) }])
  })

  // Task 7.8 (7.6b-N4): el enfriamiento se mide con el reloj de la BASE (reclamado_at, que pone su now() al reclamar el
  // envío), no con enviado_at, que escribe el reloj de Node: con más de un minuto de desfase entre los dos, el
  // enfriamiento desaparecía o se alargaba.
  it('el enfriamiento del forzado cuenta desde reclamado_at (reloj de la base), no desde enviado_at (reloj de Node)', async () => {
    const { sol, de } = await enviar()
    const clave = 'invitacion:' + de('Marta Ríos')
    const hace = (s: number) => new Date(Date.now() - s * 1000).toISOString()
    await reclamar(admin, sol, clave, de('Marta Ríos'))
    // Node adelantado: dice que salió hace 2 min, pero la base lo reclamó ahora mismo.
    await admin.from('aprobacion_correos').update({ estado: 'enviado', enviado_at: hace(120), reclamado_at: new Date().toISOString() }).eq('solicitud_id', sol)
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'), true)).data).toEqual({ error: 'espera' })
    expect(await correos(sol)).toMatchObject([{ estado: 'enviado', intentos: 1 }])
    // Node atrasado: dice que salió ahora, pero la base lo reclamó hace 70 s.
    await admin.from('aprobacion_correos').update({ enviado_at: new Date(Date.now() + 120_000).toISOString(), reclamado_at: hace(70) }).eq('solicitud_id', sol)
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'), true)).data).toMatchObject({ intentos: 2 })
  })

  // Fix round 1 (C-M1/A-M1): la clave de idempotencia es solicitud/clave/intentos. Tras un error dudoso (`red`: tiempo
  // agotado, corte, 5xx o 409, y el proveedor pudo haberlo aceptado) o un 429 (`limite`), el intento NO sube: si sí salió,
  // la misma clave hace que el proveedor devuelva la respuesta original en vez de mandarlo otra vez. Solo un rechazo seguro
  // (`rechazado`, `config`: no salió) sube el intento. Forzar no cambia eso (no hay enfriamiento sobre un error).
  it('tras un error se reclama otra vez (forzando o no) y el error se borra: uno dudoso o un 429, con el MISMO intento; un rechazo seguro, con el siguiente', async () => {
    const { sol, de } = await enviar()
    const m = de('Marta Ríos'), clave = 'invitacion:' + m
    await reclamar(admin, sol, clave, m)
    const casos: [string, boolean, number][] = [['red', false, 1], ['limite', true, 1], ['rechazado', false, 2], ['config', true, 3], ['red', true, 3], ['limite', false, 3]]
    for (const [error, forzar, intentos] of casos) {
      const u = await admin.from('aprobacion_correos').update({ estado: 'error', error }).eq('solicitud_id', sol)
      if (u.error) throw u.error
      expect((await reclamar(admin, sol, clave, m, forzar)).data, error + (forzar ? ' forzando' : '')).toMatchObject({ intentos })
      expect(await correos(sol), error).toMatchObject([{ estado: 'reclamado', error: null, intentos }])
    }
  })

  it('un reclamo de hace menos de 5 min no se reclama (ni forzando); uno vencido sí, CON EL MISMO intento', async () => {
    const { sol, de } = await enviar()
    const clave = 'invitacion:' + de('Marta Ríos')
    const primero = (await reclamar(admin, sol, clave, de('Marta Ríos'))).data as { reclamado_at: string }
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'))).data).toBeNull()
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'), true)).data).toBeNull()
    const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
    await admin.from('aprobacion_correos').update({ reclamado_at: hace(4) }).eq('solicitud_id', sol)
    expect((await reclamar(admin, sol, clave, de('Marta Ríos'))).data).toBeNull()
    await admin.from('aprobacion_correos').update({ reclamado_at: hace(6) }).eq('solicitud_id', sol)
    const otra = (await reclamar(admin, sol, clave, de('Marta Ríos'))).data as { intentos: number; reclamado_at: string }
    expect(otra.intentos).toBe(1)
    expect(new Date(otra.reclamado_at).getTime()).toBeGreaterThan(new Date(primero.reclamado_at).getTime())
  })

  it('el estado manda: una invitación solo en revisión; el aviso de cambios solo en cambios; los de aprobación solo aprobada', async () => {
    const { sol, de } = await enviar()
    expect((await reclamar(admin, sol, 'cambios', null)).data).toBeNull()
    expect((await reclamar(admin, sol, 'aprobada', null)).data).toBeNull()
    expect((await reclamar(admin, sol, 'informados', null)).data).toBeNull()
    await responder(sol, de('Marta Ríos'), 'cambios', 'enlace', 'Falta un paso')
    expect((await reclamar(admin, sol, 'invitacion:' + de('Rosa Álvarez'), de('Rosa Álvarez'))).data).toBeNull()
    expect((await reclamar(admin, sol, 'cambios', null)).data).toMatchObject({ intentos: 1 })
    expect((await correos(sol)).map(c => c.clave)).toEqual(['cambios'])
  })

  it('una invitación solo a quien sigue pendiente y solo en revisión, aunque su etapa siga abierta (ni forzando)', async () => {
    const a = await enviar([MARTA, CARLOS, ROSA])
    const marta = a.de('Marta Ríos'), carlos = a.de('Carlos Méndez')
    await responder(a.sol, marta, 'aprobado')   // sigue en revisión: Carlos no ha respondido
    expect((await reclamar(admin, a.sol, 'invitacion:' + marta, marta, true)).data).toBeNull()
    expect((await reclamar(admin, a.sol, 'invitacion:' + carlos, carlos)).data).toMatchObject({ intentos: 1 })
    expect((await correos(a.sol)).map(c => c.clave)).toEqual(['invitacion:' + carlos])

    const b = await enviar([MARTA, CARLOS, ROSA])
    await responder(b.sol, b.de('Carlos Méndez'), 'cambios', 'enlace', 'Falta un paso')   // Marta sigue pendiente, en cambios
    expect((await reclamar(admin, b.sol, 'invitacion:' + b.de('Marta Ríos'), b.de('Marta Ríos'), true)).data).toBeNull()
    expect(await correos(b.sol)).toEqual([])
  })

  it('argumentos mal formados → invalido, sin escribir nada', async () => {
    const { sol, de } = await enviar()
    const otra = await enviar()
    const m = de('Marta Ríos')
    const casos: [string | null, string | null, string | null, boolean | null][] = [
      [sol, 'otra', null, false], [sol, 'invitacion:' + m, null, false], [sol, 'invitacion:' + m, otra.de('Marta Ríos'), false],
      [sol, 'invitacion:' + otra.de('Marta Ríos'), otra.de('Marta Ríos'), false], [sol, 'cambios', m, false],
      [sol, 'invitacion:' + de('Rosa Álvarez'), m, false],   // las dos de la solicitud, pero la clave nombra a otra
      [sol, 'invitacion:' + m.toUpperCase(), m, false], [null, 'cambios', null, false], [sol, null, null, false], [sol, 'cambios', null, null],
    ]
    for (const [s, c, p, f] of casos) {
      const r = await admin.rpc('aprobacion_correo_reclamar', { p_solicitud: s as never, p_clave: c as never, p_persona: p as never, p_forzar: f as never })
      expect(r.error, JSON.stringify([c, p, f])).toBeNull()
      expect(r.data, JSON.stringify([c, p, f])).toEqual({ error: 'invalido' })
    }
    const nadie = await admin.rpc('aprobacion_correo_reclamar', { p_solicitud: '00000000-0000-4000-8000-000000000000', p_clave: 'cambios', p_persona: null as never, p_forzar: false })
    expect(nadie.data).toEqual({ error: 'no_existe' })
    expect(await correos(sol)).toEqual([])
  })
})

describe('despacharCorreos', () => {
  it('en revisión con visto bueno: la invitación a cada persona del visto bueno con correo (enlace de KAZE_URL, su código, responder a quien envió); la final todavía no; otra vuelta no manda nada más', async () => {
    const { sol, token, de } = await enviar([MARTA, SIN_CORREO, ROSA])
    const r = await despacharCorreos(sol)
    expect(r).toMatchObject({ enviados: ['invitacion:' + de('Marta Ríos')], errores: [], agotado: false })
    const [l, ...resto] = lineas()
    expect(resto).toEqual([])
    expect(l).toMatchObject({
      idempotencia: `${sol}/invitacion:${de('Marta Ríos')}/1`, de: 'Kaze <info@ventosolutions.ca>',
      para: ['marta.rios@ejemplo.co'], responderA: 'carmen@cota.test',
      asunto: 'Visto bueno: TEST · Conciliación bancaria mensual (As-Is v1)',
    })
    expect(l.cco).toBeUndefined()
    expect(l.texto).toContain('1. Abre este enlace: ' + KAZE + '/aprobar/' + token + '\n')
    expect(l.texto).toContain('2. Escribe tu código: CBM-01-P3GM\n')
    expect(l.texto.endsWith('Gracias,\nCarmen Vidal')).toBe(true)
    expect(l.html).toContain('<a href="' + KAZE + '/aprobar/' + token + '">')
    expect(await correos(sol)).toMatchObject([{ clave: 'invitacion:' + de('Marta Ríos'), estado: 'enviado', intentos: 1, proveedor_id: l.id, error: null, enviado_at: expect.any(String) }])

    expect(await despacharCorreos(sol)).toMatchObject({ enviados: [], errores: [] })
    expect(lineas()).toHaveLength(1)
  })

  it('con el visto bueno por el enlace se abre la final: la invitación de Rosa, con «Aprobación:»', async () => {
    const { sol, de } = await enviar()
    await despacharCorreos(sol)
    await responder(sol, de('Marta Ríos'), 'aprobado')
    expect((await despacharCorreos(sol)).enviados).toEqual(['invitacion:' + de('Rosa Álvarez')])
    const l = lineas()[1]
    expect(l).toMatchObject({ para: ['rosa.alvarez@ejemplo.co'], asunto: 'Aprobación: TEST · Conciliación bancaria mensual (As-Is v1)' })
    expect(l.texto).toContain('2. Escribe tu código: CBM-03-R4TN\n')
  })

  it('cambios por el enlace: el aviso a quien envió, con quién pidió y qué; registrado a mano: nada', async () => {
    const a = await enviar()
    await responder(a.sol, a.de('Marta Ríos'), 'cambios', 'enlace', 'En el paso 4 revisa <tesorería>.')
    expect((await despacharCorreos(a.sol)).enviados).toEqual(['cambios'])
    const [l] = lineas()
    expect(l).toMatchObject({ para: ['carmen@cota.test'], asunto: 'Cambios pedidos: TEST · Conciliación bancaria mensual (As-Is v1)' })
    expect(l.texto).toContain('Marta Ríos pidió cambios en el proceso «TEST · Conciliación bancaria mensual» (PR-CON-01 · As-Is v1):\n\n«En el paso 4 revisa <tesorería>.»')
    expect(l.texto).toContain(KAZE + '/procesos/' + a.proceso + '?tab=aprobacion')
    expect(l.html).toContain('revisa &lt;tesorería&gt;.')

    const b = await enviar()
    await responder(b.sol, b.de('Marta Ríos'), 'cambios', 'manual', 'Lo dijo en la reunión')
    expect(await despacharCorreos(b.sol)).toMatchObject({ enviados: [], errores: [] })
    expect(lineas()).toHaveLength(1)
  })

  it('aprobada por el enlace: el aviso a quien envió y a los informados del documento en CCO, sin adjunto; a mano, solo los informados', async () => {
    const a = await enviar([ROSA], false)
    await responder(a.sol, a.de('Rosa Álvarez'), 'aprobado')
    expect((await despacharCorreos(a.sol)).enviados).toEqual(['aprobada', 'informados'])
    const [analista, informados] = lineas()
    expect(analista).toMatchObject({ para: ['carmen@cota.test'], asunto: 'Aprobado: TEST · Conciliación bancaria mensual (As-Is v1)' })
    expect(analista.texto).toContain('La última respuesta fue de Rosa Álvarez.')
    expect(informados).toMatchObject({ para: ['carmen@cota.test'], cco: ['diego.lopez@ejemplo.co'], responderA: 'carmen@cota.test',
      asunto: 'Proceso aprobado: TEST · Conciliación bancaria mensual (As-Is v1)' })
    expect(informados.texto).toContain('Carmen Vidal te compartirá el documento.')

    const b = await enviar([ROSA], false)
    await responder(b.sol, b.de('Rosa Álvarez'), 'aprobado', 'manual')
    expect((await despacharCorreos(b.sol)).enviados).toEqual(['informados'])
  })

  it('sin informados con correo en el documento: solo el aviso a quien envió', async () => {
    const doc = docSemilla()
    doc.participantes = doc.participantes.map(c => (c.papel === 'informado' ? { ...c, correo: 'no-es-un-correo' } : c))
    const a = await enviar([ROSA], false, doc)
    await responder(a.sol, a.de('Rosa Álvarez'), 'aprobado')
    expect((await despacharCorreos(a.sol)).enviados).toEqual(['aprobada'])
  })

  it('un fallo del transporte deja el error y la solicitud intacta; la siguiente vuelta lo reintenta: si fue dudoso (red), con la MISMA clave de idempotencia', async () => {
    const { sol, de } = await enviar([MARTA, CARLOS, ROSA])
    writeFileSync(buzon + '.fallo', 'red')
    const r = await despacharCorreos(sol)
    expect(r.enviados).toEqual([])
    expect(r.errores).toEqual([{ clave: 'invitacion:' + de('Marta Ríos'), error: 'red' }, { clave: 'invitacion:' + de('Carlos Méndez'), error: 'red' }])
    expect((await correos(sol)).map(c => [c.estado, c.error, c.intentos])).toEqual([['error', 'red', 1], ['error', 'red', 1]])
    expect((await admin.from('aprobacion_solicitudes').select('estado').eq('id', sol).single()).data!.estado).toBe('revision')
    expect(lineas()).toEqual([])

    rmSync(buzon + '.fallo')
    expect((await despacharCorreos(sol)).enviados).toHaveLength(2)
    expect(lineas().map(l => l.idempotencia).sort()).toEqual([`${sol}/invitacion:${de('Carlos Méndez')}/1`, `${sol}/invitacion:${de('Marta Ríos')}/1`].sort())
    expect((await correos(sol)).map(c => [c.estado, c.error, c.intentos])).toEqual([['enviado', null, 1], ['enviado', null, 1]])
  })

  it('un rechazo seguro (no salió) se reintenta con la clave siguiente', async () => {
    const { sol, de } = await enviar()
    writeFileSync(buzon + '.fallo', 'rechazado')
    expect((await despacharCorreos(sol)).errores).toEqual([{ clave: 'invitacion:' + de('Marta Ríos'), error: 'rechazado' }])
    rmSync(buzon + '.fallo')
    expect((await despacharCorreos(sol)).enviados).toEqual(['invitacion:' + de('Marta Ríos')])
    expect(lineas().map(l => l.idempotencia)).toEqual([`${sol}/invitacion:${de('Marta Ríos')}/2`])
  })

  it('un 429 (límite) se anota y corta la vuelta: lo demás queda debido, sin reclamar', async () => {
    const { sol, de } = await enviar([MARTA, CARLOS, ROSA])
    writeFileSync(buzon + '.fallo', 'limite')
    const r = await despacharCorreos(sol)
    expect(r.errores).toEqual([{ clave: 'invitacion:' + de('Marta Ríos'), error: 'limite' }])
    expect((await correos(sol)).map(c => [c.clave, c.estado, c.error])).toEqual([['invitacion:' + de('Marta Ríos'), 'error', 'limite']])
  })

  it('un reclamo vencido (el proceso murió tras enviar) se reclama con la misma clave: el buzón, como Resend, no lo duplica', async () => {
    const { sol } = await enviar()
    await despacharCorreos(sol)
    const [antes] = await correos(sol)
    await admin.from('aprobacion_correos').update({ estado: 'reclamado', enviado_at: null, proveedor_id: null, reclamado_at: new Date(Date.now() - 6 * 60_000).toISOString() }).eq('solicitud_id', sol)
    await despacharCorreos(sol)
    expect(lineas()).toHaveLength(1)
    expect(await correos(sol)).toMatchObject([{ estado: 'enviado', intentos: 1, proveedor_id: antes.proveedor_id }])
  })

  it('forzar: solo esa clave; lo enviado sale otra vez con el intento siguiente (si salió hace más de un minuto: si no, espera); una clave que el estado no debe, nada', async () => {
    const { sol, de } = await enviar([MARTA, CARLOS, ROSA])
    await despacharCorreos(sol)
    const marta = 'invitacion:' + de('Marta Ríos')
    expect(await despacharCorreos(sol, { forzar: marta })).toMatchObject({ forzado: true, espera: true, fallo: false, enviados: [], errores: [] })
    expect(lineas()).toHaveLength(2)
    await admin.from('aprobacion_correos').update(salioHace(61)).eq('solicitud_id', sol).eq('clave', marta)
    const r = await despacharCorreos(sol, { forzar: marta })
    expect(r).toMatchObject({ forzado: true, espera: false, fallo: false, enviados: [marta] })
    expect(lineas().map(l => l.idempotencia)).toContain(`${sol}/${marta}/2`)
    expect(lineas()).toHaveLength(3)
    for (const clave of ['invitacion:' + de('Rosa Álvarez'), 'cambios', 'informados', 'invitacion:00000000-0000-4000-8000-000000000000'] as const) {
      expect(await despacharCorreos(sol, { forzar: clave }), clave).toMatchObject({ forzado: false, enviados: [] })
    }
    expect(lineas()).toHaveLength(3)
  })

  it('sin transporte configurado (ni buzón ni clave) o sin KAZE_URL: config, nunca enviado', async () => {
    const a = await enviar()
    vi.stubEnv('KAZE_CORREO_BUZON', '')
    expect((await despacharCorreos(a.sol)).errores).toEqual([{ clave: 'invitacion:' + a.de('Marta Ríos'), error: 'config' }])
    expect(await correos(a.sol)).toMatchObject([{ estado: 'error', error: 'config', enviado_at: null }])

    vi.stubEnv('KAZE_CORREO_BUZON', buzon)
    vi.stubEnv('KAZE_URL', '')
    const b = await enviar()
    expect((await despacharCorreos(b.sol)).errores).toEqual([{ clave: 'invitacion:' + b.de('Marta Ríos'), error: 'config' }])
    expect(lineas()).toEqual([])
  })

  // Fix round 1 (C-M1/A-M1): no se empieza un envío con menos de 5 s por delante (cada petición tiene al menos 5 s; con
  // menos, se cortaría aunque el proveedor la recibiera).
  it('el plazo: con menos de 5 s por delante no se reclama nada; lo que no cabe queda debido, sin reclamar', async () => {
    const { sol } = await enviar([MARTA, CARLOS, ROSA])
    expect(await despacharCorreos(sol, { plazoMs: 0 })).toMatchObject({ enviados: [], agotado: true })
    expect(await despacharCorreos(sol, { plazoMs: 4999 })).toMatchObject({ enviados: [], agotado: true })
    expect(await correos(sol)).toEqual([])
    const r = await despacharCorreos(sol, { plazoMs: 8000 })
    expect(r).toMatchObject({ agotado: false })
    expect(r.enviados).toHaveLength(2)
  })

  // Task 7.8 (7.6b-N3): `forzadaIntentada` dice si la clave forzada se reclamó y se mandó (o falló al mandarse). Sin eso,
  // «Reenviar» respondía ok cuando la vuelta se agotaba antes de llegar a ella o cuando otro la estaba mandando.
  it('forzadaIntentada: solo si la clave forzada se reclamó y se intentó mandar', async () => {
    const { sol, de } = await enviar([MARTA, CARLOS, ROSA])
    const marta = 'invitacion:' + de('Marta Ríos')
    expect(await despacharCorreos(sol, { forzar: marta, plazoMs: 4999 })).toMatchObject({ forzado: true, agotado: true, forzadaIntentada: false })
    expect(await correos(sol)).toEqual([])
    // Otro la está mandando (la reclamó hace < 5 min): no se reclama ni se intenta. Lo demás que se debía (Carlos) sí sale.
    expect((await reclamar(admin, sol, marta, de('Marta Ríos'))).data).toMatchObject({ intentos: 1 })
    const carlos = 'invitacion:' + de('Carlos Méndez')
    expect(await despacharCorreos(sol, { forzar: marta })).toMatchObject({ forzado: true, agotado: false, forzadaIntentada: false, enviados: [carlos] })
    // Se intenta aunque falle al mandarse (el error lo dice el panel). Carlos salió hace más de un minuto.
    await admin.from('aprobacion_correos').update(salioHace(61)).eq('solicitud_id', sol).eq('clave', carlos)
    writeFileSync(buzon + '.fallo', 'red')
    expect(await despacharCorreos(sol, { forzar: carlos })).toMatchObject({ forzado: true, forzadaIntentada: true, errores: [{ clave: carlos, error: 'red' }] })
    rmSync(buzon + '.fallo')
    expect(await despacharCorreos(sol, { forzar: carlos })).toMatchObject({ forzado: true, forzadaIntentada: true, enviados: [carlos] })
    // Sin forzar, siempre false.
    expect(await despacharCorreos(sol)).toMatchObject({ forzado: false, forzadaIntentada: false })
  })

  // Fix round 1 (bcc > 50): 50 destinatarios en total (quien envió en `to`, hasta 49 en copia oculta); el panel dice cuántos
  // quedan fuera (notaTopeInformados).
  it('con más de 49 informados, el aviso va a los primeros 49 en copia oculta', async () => {
    const doc = docSemilla()
    const uno = doc.participantes.find(c => c.papel === 'informado')!
    const extra = Array.from({ length: 52 }, (_, i) => ({ ...uno, id: 'inf-' + i, num: 100 + i, nombre: 'Informado ' + (i + 1), correo: `informado${i + 1}@ejemplo.co` }))
    doc.participantes = [...doc.participantes.filter(c => c.papel !== 'informado'), ...extra]
    const a = await enviar([ROSA], false, doc)
    await responder(a.sol, a.de('Rosa Álvarez'), 'aprobado', 'manual')
    expect((await despacharCorreos(a.sol)).enviados).toEqual(['informados'])
    const [l] = lineas()
    expect(l.para).toEqual(['carmen@cota.test'])
    expect(l.cco).toEqual(extra.slice(0, 49).map(c => c.correo))
  })

  it('una solicitud que no existe, retirada o un id mal formado: nada, sin lanzar', async () => {
    const { sol } = await enviar()
    expect(await despacharCorreos('00000000-0000-4000-8000-000000000000')).toMatchObject({ enviados: [], errores: [] })
    expect(await despacharCorreos('no-es-un-uuid')).toMatchObject({ enviados: [], errores: [] })
    const r = await admin.rpc('aprobacion_retirar', { p_solicitud: sol })
    expect(r.data).toBe('ok')
    expect(await despacharCorreos(sol)).toMatchObject({ enviados: [], errores: [] })
    expect(lineas()).toEqual([])
  })

  it('lo que se anota en la consola no lleva códigos, tokens ni direcciones', async () => {
    const { sol, token } = await enviar()
    const dichos: string[] = []
    const anotar = (...a: unknown[]) => { dichos.push(a.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')) }
    vi.spyOn(console, 'error').mockImplementation(anotar)
    vi.spyOn(console, 'warn').mockImplementation(anotar)
    vi.spyOn(console, 'log').mockImplementation(anotar)
    writeFileSync(buzon + '.fallo', 'rechazado')
    await despacharCorreos(sol)
    expect(dichos.length).toBeGreaterThan(0)
    for (const d of dichos) {
      for (const secreto of [token, 'CBM-01-P3GM', 'marta.rios@ejemplo.co', 'carmen@cota.test']) expect(d, d).not.toContain(secreto)
    }
  })
})
