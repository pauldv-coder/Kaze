import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { mkdtempSync, readFileSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { adminDb, sesionDe, crearProcesoPrueba, limpiarProcesos, type DB } from './_captura'
import { diaDelNegocio } from '@/lib/data/metrics'

/* Task 7.6b · Los correos automáticos desde las acciones del analista (§6.8 enmendado; diseño en la Task 7.6b del plan):
   - después de enviar a revisión y de registrar a mano, el despachador corre (ya confirmada la transacción) y la acción
     lo ESPERA (con su tope): al volver, el panel ya tiene el estado de los correos (`recargarProcesoAction` lo trae);
   - un fallo de correo nunca cambia el resultado de la acción: la solicitud queda y el error se ve;
   - «Reenviar» (reenviarCorreoAction) es de miembros: la guardia primero, la solicitud tiene que ser visible para la
     sesión, y fuerza solo esa clave.
   El gate y el entorno de Next se moquean como en procesos-acciones.test.ts; la base y el despachador son los de verdad,
   con el buzón de prueba (KAZE_CORREO_BUZON): ningún correo real. */
const gate = vi.hoisted(() => ({ llamadas: 0, responder: (() => { throw new Error('gate sin configurar') }) as () => unknown }))
const ctl = vi.hoisted(() => ({ romper: false, resultado: null as null | Record<string, unknown>, plazoMs: null as null | number }))
vi.mock('@/lib/auth/guards', () => ({ requireMiembro: async () => { gate.llamadas++; return gate.responder() } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ redirect: vi.fn((url: string) => { throw new Error(`NEXT_REDIRECT_SIMULADO:${url}`) }) }))
// `romper`: el despachador lanza (no debería: atrapa todo; esto prueba que la acción tampoco depende de eso). `resultado`:
// responde eso sin despachar (los casos `fallo` y `espera`, que la base no da a pedido). `plazoMs`: el despachador de
// verdad, con ese plazo en vez del de la acción (Task 7.8, 7.6b-N3: una vuelta que se agota antes de la clave forzada).
vi.mock('@/lib/correo/despachar', async orig => {
  const real = await orig<typeof import('@/lib/correo/despachar')>()
  return {
    ...real,
    despacharCorreos: (...[id, op]: Parameters<typeof real.despacharCorreos>) => (ctl.romper
      ? Promise.reject(new Error('roto'))
      : ctl.resultado ? Promise.resolve(ctl.resultado as unknown as Awaited<ReturnType<typeof real.despacharCorreos>>)
        : real.despacharCorreos(id, ctl.plazoMs === null ? op : { ...op, plazoMs: ctl.plazoMs })),
  }
})

import { enviarARevisionAction, recargarProcesoAction, registrarManualAction, reenviarCorreoAction } from '@/app/(app)/procesos/actions'

const admin = adminDb()
let db: DB, ajeno: DB, userId: string
let dir: string, buzon: string
const comoMiembro = (sesion: () => DB = () => db) => {
  gate.responder = () => ({ user: { id: userId }, perfil: { id: userId, nombre: 'Carmen', iniciales: 'CV', rol: 'admin' }, supabase: sesion() })
}
const comoIntruso = () => { gate.responder = () => { throw new Error('No eres miembro de Kaze') } }
async function capturar(fn: () => Promise<unknown>): Promise<Error | null> {
  try { await fn(); return null } catch (e) { return e instanceof Error ? e : new Error(String(e)) }
}

beforeAll(async () => {
  ({ db, userId } = await sesionDe('carmen@cota.test'))
  ;({ db: ajeno } = await sesionDe('ajeno@cota.test'))
})
afterAll(() => limpiarProcesos(admin))
beforeEach(() => {
  gate.llamadas = 0; ctl.romper = false; ctl.resultado = null; ctl.plazoMs = null
  dir = mkdtempSync(path.join(tmpdir(), 'kaze-correos-acc-'))
  buzon = path.join(dir, 'buzon.jsonl')
  vi.stubEnv('KAZE_CORREO_BUZON', buzon)
  vi.stubEnv('RESEND_API_KEY', '')
  vi.stubEnv('KAZE_URL', 'https://kaze.prueba.test')
  // Los fallos de estas pruebas anotan «[correos] …» y «[procesos] …» a propósito: en silencio.
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  rmSync(dir, { recursive: true, force: true })
})

type Linea = { idempotencia: string; para: string[]; cco?: string[]; asunto: string; texto: string }
const lineas = (): Linea[] => (existsSync(buzon) ? readFileSync(buzon, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [])
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect x="1" y="1" width="8" height="8"/></svg>'
const SEL = { conVobo: true, vobo: ['u_marta', 'u_carlos'], final: ['u_rosa'] }

/** Un proceso de la semilla enviado a revisión con la acción; los ids de sus personas por nombre. */
async function enviada(sel = SEL) {
  const p = await crearProcesoPrueba(admin)
  comoMiembro()
  const r = await enviarARevisionAction(p.id, 'asis', p.rev, sel, SVG)
  if (!('solicitudId' in r)) throw new Error('el envío no entró: ' + JSON.stringify(r))
  const { data } = await admin.from('aprobacion_personas').select('id, nombre').eq('solicitud_id', r.solicitudId)
  const de = (nombre: string) => data!.find(x => x.nombre.startsWith(nombre))!.id
  return { p, sol: r.solicitudId, de }
}
async function correos(sol: string) {
  const { data, error } = await admin.from('aprobacion_correos').select('clave, estado, error, intentos').eq('solicitud_id', sol).order('clave').order('id')
  if (error) throw error
  return data
}
const hoy = () => diaDelNegocio(new Date())
/** Una fila enviada que salió hace `s` segundos: el enfriamiento de «Reenviar» se cuenta desde reclamado_at (el reloj de
 *  la base; Task 7.8, 7.6b-N4), así que se atrasan los dos. */
const salioHace = (s: number) => {
  const t = new Date(Date.now() - s * 1000).toISOString()
  return { reclamado_at: t, enviado_at: t }
}

describe('enviarARevisionAction y registrarManualAction: los correos salen después, y la acción los espera', () => {
  it('al enviar: las invitaciones de la etapa que se abre, con el enlace de ESA solicitud; recargar trae su estado', async () => {
    const { p, sol, de } = await enviada()
    const { data: s } = await admin.from('aprobacion_solicitudes').select('enlace_token').eq('id', sol).single()
    const ls = lineas()
    expect(ls.map(l => l.para[0]).sort()).toEqual(['carlos.mendez@ejemplo.co', 'marta.rios@ejemplo.co'])
    for (const l of ls) expect(l.texto).toContain('https://kaze.prueba.test/aprobar/' + s!.enlace_token)
    expect((await correos(sol)).map(c => c.estado)).toEqual(['enviado', 'enviado'])

    const r = await recargarProcesoAction(p.id)
    if (!r.ok) throw new Error(r.error)
    const vista = r.solicitudes.find(x => x.id === sol)!
    expect(vista.correos.map(c => [c.clave, c.estado, c.persona_id]).sort()).toEqual([
      ['invitacion:' + de('Carlos'), 'enviado', de('Carlos')], ['invitacion:' + de('Marta'), 'enviado', de('Marta')],
    ].sort())
    expect(vista.remitente_correo).toBe('carmen@cota.test')
  })

  it('un fallo de correo no cambia el resultado: la acción responde ok, la solicitud queda en revisión y el error se ve', async () => {
    writeFileSync(buzon + '.fallo', 'rechazado')
    const p = await crearProcesoPrueba(admin)
    comoMiembro()
    const r = await enviarARevisionAction(p.id, 'asis', p.rev, SEL, SVG)
    expect(r).toEqual({ ok: true, solicitudId: expect.any(String), rev: p.rev + 1 })
    const sol = (r as { solicitudId: string }).solicitudId
    expect((await admin.from('aprobacion_solicitudes').select('estado').eq('id', sol).single()).data!.estado).toBe('revision')
    expect((await correos(sol)).map(c => [c.estado, c.error])).toEqual([['error', 'rechazado'], ['error', 'rechazado']])
    expect(lineas()).toEqual([])
  })

  it('aunque el despachador lanzara: el envío y el registro responden lo mismo', async () => {
    ctl.romper = true
    const p = await crearProcesoPrueba(admin)
    comoMiembro()
    const r = await enviarARevisionAction(p.id, 'asis', p.rev, SEL, SVG)
    expect(r).toEqual({ ok: true, solicitudId: expect.any(String), rev: p.rev + 1 })
    const sol = (r as { solicitudId: string }).solicitudId
    const { data } = await admin.from('aprobacion_personas').select('id').eq('solicitud_id', sol).eq('etapa', 'vobo').order('orden').limit(1).single()
    expect(await registrarManualAction(sol, data!.id, 'aprobado', null, hoy())).toEqual({ ok: true })
  })

  it('registrar a mano el último visto bueno abre la final: su invitación; a mano la final: los informados, y NO el aviso a quien envió', async () => {
    const { sol, de } = await enviada()
    expect(await registrarManualAction(sol, de('Marta'), 'aprobado', null, hoy())).toEqual({ ok: true })
    expect(lineas()).toHaveLength(2)
    expect(await registrarManualAction(sol, de('Carlos'), 'aprobado', null, hoy())).toEqual({ ok: true })
    expect(lineas().slice(2).map(l => [l.para, l.asunto.split(':')[0]])).toEqual([[['rosa.alvarez@ejemplo.co'], 'Aprobación']])
    expect(await registrarManualAction(sol, de('Rosa'), 'aprobado', null, hoy())).toEqual({ ok: true })
    const ultimas = lineas().slice(3)
    expect(ultimas).toHaveLength(1)
    expect(ultimas[0]).toMatchObject({ cco: ['diego.lopez@ejemplo.co'] })
    expect((await correos(sol)).map(c => c.clave).filter(c => !c.startsWith('invitacion:'))).toEqual(['informados'])
  })
})

describe('reenviarCorreoAction («Reenviar»)', () => {
  it('sin pasar el gate no reenvía nada (y el gate va antes de mirar los datos)', async () => {
    const { sol, de } = await enviada()
    comoIntruso()
    gate.llamadas = 0                    // la de enviarARevisionAction, de la preparación
    expect((await capturar(() => reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))))?.message).toMatch(/miembro/)
    expect((await capturar(() => reenviarCorreoAction('no-es-un-uuid', 42)))?.message).toMatch(/miembro/)
    expect(gate.llamadas).toBe(2)
    expect(lineas()).toHaveLength(2)
  })

  it('una entrada mala se DEVUELVE como error, sin tocar nada', async () => {
    const { sol, de } = await enviada()
    comoMiembro()
    const malas: [unknown, unknown][] = [
      ['-'.repeat(36), 'cambios'], [sol.toUpperCase(), 'cambios'], [null, 'cambios'], [sol, 'otra'], [sol, null], [sol, 42],
      [sol, 'invitacion:' + de('Marta').toUpperCase()], [sol, { clave: 'cambios' }], [sol, 'invitacion:' + '-'.repeat(36)],
    ]
    for (const [s, c] of malas) expect(await reenviarCorreoAction(s, c), JSON.stringify([s, c])).toEqual({ ok: false, error: 'Datos inválidos' })
    expect(lineas()).toHaveLength(2)
  })

  it('una solicitud que la sesión no ve es no_existe (la clave de servicio no se usa a ciegas)', async () => {
    const { sol, de } = await enviada()
    comoMiembro(() => ajeno)
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'no_existe' })
    expect(lineas()).toHaveLength(2)
  })

  it('fuerza ESA clave: lo que falló sale y lo enviado sale otra vez (pasado un minuto: si no, espera); lo que el estado no debe es no_debido', async () => {
    writeFileSync(buzon + '.fallo', 'limite')
    const { sol, de } = await enviada()
    rmSync(buzon + '.fallo')
    expect((await correos(sol)).map(c => [c.clave, c.estado])).toEqual([['invitacion:' + de('Marta'), 'error']])
    comoMiembro()
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: true })
    // La vuelta forzada también manda lo demás que se debía (Carlos quedó sin reclamar tras el límite). Un 429 no sube el
    // intento (fix round 1): Marta sale con la clave 1.
    expect(lineas().map(l => l.para[0]).sort()).toEqual(['carlos.mendez@ejemplo.co', 'marta.rios@ejemplo.co'])
    expect(lineas().map(l => l.idempotencia.split('/').pop())).toEqual(['1', '1'])
    // Acaba de salir: otra vez enseguida es `espera`, sin mandar nada.
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'espera' })
    expect(lineas()).toHaveLength(2)
    await admin.from('aprobacion_correos').update(salioHace(61)).eq('solicitud_id', sol)
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: true })
    expect(lineas()).toHaveLength(3)
    expect((await correos(sol)).find(c => c.clave === 'invitacion:' + de('Marta'))).toMatchObject({ estado: 'enviado', intentos: 2 })
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Rosa'))).toEqual({ ok: false, error: 'no_debido' })
    expect(await reenviarCorreoAction(sol, 'cambios')).toEqual({ ok: false, error: 'no_debido' })
    expect(lineas()).toHaveLength(3)
  })

  it('un fallo del correo al reenviar tampoco es un error de la acción: responde ok y el panel dice el error', async () => {
    const { sol, de } = await enviada()
    await admin.from('aprobacion_correos').update(salioHace(61)).eq('solicitud_id', sol)
    writeFileSync(buzon + '.fallo', 'red')
    comoMiembro()
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: true })
    expect((await correos(sol)).find(c => c.clave === 'invitacion:' + de('Marta'))).toMatchObject({ estado: 'error', error: 'red', intentos: 2 })
  })

  // Fix round 1 (C-M2): un fallo por dentro del despachador no es `no_debido`.
  it('si el despachador falló por dentro: fallo (aunque la clave ya no se viera debida); si pide esperar: espera', async () => {
    const { sol, de } = await enviada()
    comoMiembro()
    ctl.resultado = { forzado: false, fallo: true, espera: false, enviados: [], errores: [], agotado: false }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'fallo' })
    ctl.resultado = { forzado: true, fallo: true, espera: false, enviados: [], errores: [], agotado: false }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'fallo' })
    ctl.resultado = { forzado: true, fallo: false, espera: true, enviados: [], errores: [], agotado: false }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'espera' })
    ctl.resultado = { forzado: false, fallo: false, espera: false, enviados: [], errores: [], agotado: false }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'no_debido' })
  })

  // Task 7.8 (7.6b-N3): la acción respondía ok cuando la clave forzada ni se intentó, y el aviso leía la fila vieja
  // («Se reenvió …» sobre el envío de antes). Ahora solo es ok si la clave forzada se reclamó y se mandó (o falló al
  // mandarse: eso lo dice el panel).
  it('si la vuelta se agota antes de llegar a la clave forzada: agotado, no ok, y no se manda nada', async () => {
    const { sol, de } = await enviada()
    await admin.from('aprobacion_correos').update(salioHace(61)).eq('solicitud_id', sol)
    comoMiembro()
    ctl.plazoMs = 4999
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'agotado' })
    expect(lineas()).toHaveLength(2)
    expect((await correos(sol)).find(c => c.clave === 'invitacion:' + de('Marta'))).toMatchObject({ estado: 'enviado', intentos: 1 })
  })

  it('si otro la está mandando (reclamo de hace < 5 min): enviando, no ok, y no se manda nada', async () => {
    const { sol, de } = await enviada()
    const { error } = await admin.from('aprobacion_correos').update({ estado: 'reclamado', reclamado_at: new Date().toISOString() })
      .eq('solicitud_id', sol).eq('clave', 'invitacion:' + de('Marta'))
    if (error) throw error
    comoMiembro()
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'enviando' })
    expect(lineas()).toHaveLength(2)
  })

  it('el resultado del despachador: sin la clave forzada intentada no es ok (agotado si se acabó el plazo; si no, enviando)', async () => {
    const { sol, de } = await enviada()
    comoMiembro()
    const base = { forzado: true, fallo: false, espera: false, enviados: [], errores: [] }
    ctl.resultado = { ...base, agotado: true, forzadaIntentada: false }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'agotado' })
    ctl.resultado = { ...base, agotado: false, forzadaIntentada: false }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'enviando' })
    // Se intentó (y se agotó después, con lo demás): ok; el panel dice cómo terminó.
    ctl.resultado = { ...base, agotado: true, forzadaIntentada: true }
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: true })
  })

  it('si el despachador lanzara: el genérico, devuelto (no lanzado)', async () => {
    const { sol, de } = await enviada()
    ctl.romper = true
    comoMiembro()
    expect(await reenviarCorreoAction(sol, 'invitacion:' + de('Marta'))).toEqual({ ok: false, error: 'No se pudo reenviar el correo' })
  })
})
