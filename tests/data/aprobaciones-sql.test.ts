import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { PostgrestError } from '@supabase/supabase-js'
import {
  adminDb, anonDb, sesionDe, crearProcesoPrueba, crearSolicitudPrueba, cronometrar, limpiarProcesos, retener, retenerSolicitud, type DB,
} from './_captura'
import { hashCodigo, hashIp, nuevoToken } from '@/lib/aprobar/hash'
import { diaDelNegocio } from '@/lib/data/metrics'
import type { Database } from '@/lib/database.types'
import { readFileSync } from 'node:fs'
import path from 'node:path'

type Fn = Database['kaze']['Functions']
type ArgsEnviar = Fn['aprobacion_enviar']['Args']
type ArgsRegistrar = Fn['aprobacion_registrar']['Args']
type Resultado = Record<string, unknown>
type Doc = { nombre: string; codigoDoc: string; versiones: Record<string, unknown> }

const db = adminDb()
const SAL = 'sal-de-pruebas-de-al-menos-32-caracteres'   // hashIp exige ≥ 32 caracteres
const NINGUNO = '00000000-0000-4000-8000-000000000000'
const MB2 = 2 * 1024 * 1024
const P = (etapa: string, orden: number, num: number, codigo: string) =>
  ({ etapa, orden, contacto_num: num, nombre: 'N' + num, cargo: 'C', area: 'A', correo: `n${num}@ejemplo.co`, codigo, codigo_hash: hashCodigo(codigo) })
const PERSONAS = [P('vobo', 1, 1, 'CBM-01-P3GM'), P('vobo', 2, 4, 'CBM-04-C8WQ'), P('final', 1, 3, 'CBM-03-R4TN'), P('final', 2, 5, 'CBM-05-L5HZ')]

/** Día de Bogotá desplazado `n` días desde hoy ('YYYY-MM-DD'), y un instante de ese día (Bogotá es UTC-5 todo el año). */
const diaBogota = (n: number) => diaDelNegocio(new Date(Date.now() + n * 86_400_000))
const enBogota = (n: number, hora = '12:00:00') => `${diaBogota(n)}T${hora}-05:00`
const modeloAsis = (p: { documento: unknown }) => (p.documento as Doc).versiones.asis

const argsEnviar = (procesoId: string, rev: number, personas: unknown = PERSONAS, conVobo = true, version = 'asis'): ArgsEnviar => ({
  p_proceso: procesoId, p_version: version, p_rev: rev, p_con_vobo: conVobo, p_token: nuevoToken(),
  p_fotografia: {}, p_svg: null as never, p_remitente_nombre: 'Carmen', p_remitente_correo: 'carmen@cota.test',
  p_enviada_por: null as never, p_personas: personas as never,
})
/** Llama a aprobacion_enviar y exige que NO haya excepción: todo rechazo debe volver como { error }. */
async function rpcEnviar(args: ArgsEnviar, c: DB = db) {
  const { data, error } = await c.rpc('aprobacion_enviar', args)
  if (error) throw error
  return data as Resultado
}
async function enviar(procesoId: string, rev: number, personas: unknown = PERSONAS, conVobo = true, version = 'asis') {
  const args = argsEnviar(procesoId, rev, personas, conVobo, version)
  return { r: await rpcEnviar(args), token: args.p_token }
}
const identificar = async (token: string, codigo: string, ip = '1.1.1.1', c: DB = db) => {
  const { data, error } = await c.rpc('aprobacion_identificar', { p_token: token, p_codigo_hash: hashCodigo(codigo), p_ip_hash: hashIp(ip, SAL) })
  if (error) throw error
  return data as Record<string, string>
}
async function rpcRegistrar(args: ArgsRegistrar, c: DB = db) {
  const { data, error } = await c.rpc('aprobacion_registrar', args)
  if (error) throw error
  return data
}
const registrar = (sol: string, per: string, decision: string, comentario: string | null = null, c: DB = db) =>
  rpcRegistrar({ p_solicitud: sol, p_persona: per, p_decision: decision, p_comentario: comentario as never, p_via: 'enlace',
    p_registrada_por: null as never, p_fecha: null as never }, c)
async function crearVersion(procesoId: string, version: unknown, rev: unknown, tobe: unknown = null) {
  const { data, error } = await db.rpc('crear_version_siguiente', { p_proceso: procesoId, p_version: version as never, p_rev: rev as never, p_tobe: tobe as never })
  if (error) throw error
  return data as Resultado
}
const personaPorCodigo = async (sol: string, codigo: string) =>
  (await db.from('aprobacion_personas').select('id').eq('solicitud_id', sol).eq('codigo_hash', hashCodigo(codigo)).single()).data!.id
const estado = async (sol: string) => (await db.from('aprobacion_solicitudes').select('estado').eq('id', sol).single()).data!.estado
const proceso = async (id: string) => (await db.from('procesos').select('rev, numero_asis, numero_tobe').eq('id', id).single()).data!
async function cuenta(q: PromiseLike<{ count: number | null; error: PostgrestError | null }>) {
  const { count, error } = await q
  if (error) throw error
  return count ?? 0
}
const solicitudesDe = (procesoId: string) =>
  cuenta(db.from('aprobacion_solicitudes').select('id', { count: 'exact', head: true }).eq('proceso_id', procesoId))
/** Intentos de una solicitud, o de toda la tabla si no se da. */
const intentosDe = (solicitudId?: string) => {
  const q = db.from('aprobacion_intentos').select('id', { count: 'exact', head: true })
  return cuenta(solicitudId ? q.eq('solicitud_id', solicitudId) : q)
}
/** Proceso con To-Be y dos solicitudes abiertas (As-Is y To-Be) con las mismas personas. El To-Be se
 *  habilita escribiendo numero_tobe como servidor: aquí solo importa que existan las dos solicitudes. */
async function dosAbiertas() {
  const p = await crearProcesoPrueba()
  const t = await db.from('procesos').update({ numero_tobe: 1 }).eq('id', p.id)
  if (t.error) throw t.error
  const a = await enviar(p.id, p.rev)
  const b = await enviar(p.id, a.r.rev as number, PERSONAS, true, 'tobe')
  expect(b.r).toMatchObject({ numero: 1, ronda: 1 })
  return { procesoId: p.id, tokAsis: a.token, tokTobe: b.token, solAsis: a.r.solicitud as string, solTobe: b.r.solicitud as string }
}

let carmenId: string
beforeAll(async () => { carmenId = (await sesionDe('carmen@cota.test')).userId })
afterAll(() => limpiarProcesos())

/** Registro a mano (como el analista): vía manual, registrador = Carmen, fecha declarada. */
const aMano = (sol: string, per: string, fecha: string | null, decision = 'aprobado', comentario: string | null = null) =>
  rpcRegistrar({ p_solicitud: sol, p_persona: per, p_decision: decision, p_comentario: comentario as never, p_via: 'manual',
    p_registrada_por: carmenId, p_fecha: fecha as never })

describe('aprobacion_enviar', () => {
  it('crea solicitud y personas, y sube el rev', async () => {
    const p = await crearProcesoPrueba()
    const { r } = await enviar(p.id, p.rev)
    expect(r).toMatchObject({ ronda: 1, numero: 1, rev: p.rev + 1 })
    const { count } = await db.from('aprobacion_personas').select('id', { count: 'exact', head: true }).eq('solicitud_id', r.solicitud as string)
    expect(count).toBe(4)
  })
  it('rechaza rev viejo, solicitud abierta y persona en dos etapas', async () => {
    const p = await crearProcesoPrueba()
    expect((await enviar(p.id, p.rev + 5)).r.error).toBe('rev')
    await enviar(p.id, p.rev)
    expect((await enviar(p.id, p.rev + 1)).r.error).toBe('abierta')
    const q = await crearProcesoPrueba()
    expect((await enviar(q.id, q.rev, [P('vobo', 1, 1, 'A-01-AAAA'), P('final', 1, 1, 'A-01-AAAA')])).r.error).toBe('repetidos')
    expect((await enviar(q.id, q.rev, [P('vobo', 1, 1, 'A-01-AAAA')])).r.error).toBe('sin_final')
  })
  it('pedir visto bueno sin nadie que lo dé → vobo_vacio', async () => {
    const p = await crearProcesoPrueba()
    expect((await enviar(p.id, p.rev, [P('final', 1, 3, 'CBM-03-R4TN')], true)).r.error).toBe('vobo_vacio')
    expect(await solicitudesDe(p.id)).toBe(0)
  })
  it('argumentos mal formados o fuera de tamaño vuelven como invalido, sin excepción, sin crear nada ni subir el rev', async () => {
    const p = await crearProcesoPrueba()
    const base = argsEnviar(p.id, p.rev)
    const sinHash: Record<string, unknown> = P('final', 1, 3, 'CBM-03-R4TN')
    delete sinHash.codigo_hash
    const una = (cambio: Record<string, unknown>) => ({ p_personas: [{ ...P('final', 1, 3, 'CBM-03-R4TN'), ...cambio }] })
    const largo41 = 'C'.repeat(41)
    const casos: [string, Partial<Record<keyof ArgsEnviar, unknown>>][] = [
      ['versión desconocida', { p_version: 'otra' }],
      ['versión null', { p_version: null }],
      ['rev null (no se salta la comparación)', { p_rev: null }],
      ['con_vobo null', { p_con_vobo: null }],
      ['token corto', { p_token: 'corto' }],
      ['fotografía que no es objeto', { p_fotografia: [] }],
      ['fotografía de más de 2 MB', { p_fotografia: { x: 'x'.repeat(MB2 + 1) } }],
      ['SVG de más de 2 MB', { p_svg: 'x'.repeat(MB2 + 1) }],
      ['remitente de 201', { p_remitente_nombre: 'r'.repeat(201) }],
      ['correo del remitente de 321', { p_remitente_correo: 'r'.repeat(321) }],
      ['personas: objeto', { p_personas: { etapa: 'final' } }],
      ['personas: escalar', { p_personas: 'final' }],
      ['personas: null', { p_personas: null }],
      ['personas: vacío', { p_personas: [] }],
      ['101 personas', { p_personas: Array.from({ length: 101 }, (_, i) => P('final', i + 1, i + 1, `CBM-${i}-ZZZZ`)) }],
      ['persona que no es objeto', { p_personas: [1] }],
      ['persona sin codigo_hash', { p_personas: [sinHash] }],
      ['codigo_hash que no es sha256', una({ codigo_hash: 'abc' })],
      ['etapa desconocida', { p_personas: [P('otra', 1, 3, 'CBM-03-R4TN')] }],
      ['contacto_num como texto', una({ contacto_num: '3' })],
      ['contacto_num decimal', una({ contacto_num: 3.5 })],
      ['orden ausente', una({ orden: undefined })],
      ['nombre vacío', una({ nombre: '  ' })],
      ['nombre de 201', una({ nombre: 'n'.repeat(201) })],
      ['cargo de 201', una({ cargo: 'c'.repeat(201) })],
      ['cargo numérico', una({ cargo: 5 })],
      ['área de 201', una({ area: 'a'.repeat(201) })],
      ['correo de 321', una({ correo: 'c'.repeat(321) })],
      ['correo como objeto', una({ correo: {} })],
      ['código de 41', una({ codigo: largo41, codigo_hash: hashCodigo(largo41) })],
      ['vobo sin pedir visto bueno', { p_con_vobo: false }],
    ]
    for (const [caso, cambio] of casos) {
      const r = await rpcEnviar({ ...base, ...cambio } as ArgsEnviar)
      expect(r.error, caso).toBe('invalido')
    }
    expect(await solicitudesDe(p.id)).toBe(0)
    expect((await proceso(p.id)).rev).toBe(p.rev)
  })
  it('en los topes exactos sí entra: 100 personas, nombre/cargo/área de 200, correo de 320, código de 40, SVG de 2 MB', async () => {
    const p = await crearProcesoPrueba()
    const cien: Record<string, unknown>[] = Array.from({ length: 100 }, (_, i) => P('final', i + 1, i + 1, `CBM-${i}-ZZZZ`))
    const c40 = 'C'.repeat(40)
    cien[0] = { ...cien[0], nombre: 'n'.repeat(200), cargo: 'c'.repeat(200), area: 'a'.repeat(200), correo: 'c'.repeat(320), codigo: c40, codigo_hash: hashCodigo(c40) }
    cien[1] = { ...cien[1], cargo: null, correo: null }
    delete cien[2].area
    const r = await rpcEnviar({ ...argsEnviar(p.id, p.rev, cien, false), p_svg: 'x'.repeat(MB2) as never })
    expect(r).toMatchObject({ numero: 1, ronda: 1 })
  })
  it('el hash del código se recalcula en SQL: coincide con hashCodigo (mayúsculas, separadores); si no coincide → invalido', async () => {
    const p = await crearProcesoPrueba()
    const raros = [P('final', 1, 3, 'cbm-03-r4tn'), P('final', 2, 5, 'Cbm 05/l5hz'), P('final', 3, 6, ' CBM–06·x9y8 ')]
    const { r, token } = await enviar(p.id, p.rev, raros, false)
    expect(r).toMatchObject({ numero: 1, ronda: 1 })
    expect((await identificar(token, 'CBM-06-X9Y8')).persona).toBeTruthy()
    const q = await crearProcesoPrueba()
    expect((await enviar(q.id, q.rev, [{ ...P('final', 1, 3, 'CBM-03-R4TN'), codigo_hash: hashCodigo('CBM-03-R4TX') }], false)).r.error).toBe('invalido')
    expect(await solicitudesDe(q.id)).toBe(0)
  })
  it('remitente que no está en profiles → invalido (no 23503); token ya usado → invalido (no 23505)', async () => {
    const p = await crearProcesoPrueba()
    expect(await rpcEnviar({ ...argsEnviar(p.id, p.rev), p_enviada_por: NINGUNO })).toEqual({ error: 'invalido' })
    const a = { ...argsEnviar(p.id, p.rev), p_enviada_por: carmenId }
    const ok = await rpcEnviar(a)
    expect(ok).toMatchObject({ numero: 1, ronda: 1 })
    expect((await db.from('aprobacion_solicitudes').select('enviada_por').eq('id', ok.solicitud as string).single()).data!.enviada_por).toBe(carmenId)
    const q = await crearProcesoPrueba()
    expect(await rpcEnviar({ ...argsEnviar(q.id, q.rev), p_token: a.p_token })).toEqual({ error: 'invalido' })
    expect(await solicitudesDe(q.id)).toBe(0)
  })
  it('no duplica contacto_num ni códigos: nunca llega a violar unique (solicitud_id, contacto_num)', async () => {
    const p = await crearProcesoPrueba()
    // Mismo código con distinto contacto: identificar elegiría una persona al azar.
    expect((await enviar(p.id, p.rev, [P('vobo', 1, 1, 'A-01-AAAA'), P('final', 1, 2, 'A-01-AAAA')])).r.error).toBe('repetidos')
    // Mismo contacto con distinto código, en la misma etapa.
    expect((await enviar(p.id, p.rev, [P('final', 1, 2, 'A-02-AAAA'), P('final', 2, 2, 'A-02-BBBB')], false)).r.error).toBe('repetidos')
    // Mismo contacto escrito como número y como texto: no pasa ni la forma (no hay 23505 posible).
    expect((await enviar(p.id, p.rev, [P('final', 1, 2, 'A-02-AAAA'), { ...P('final', 2, 9, 'A-09-BBBB'), contacto_num: '2' }], false)).r.error).toBe('invalido')
    expect(await solicitudesDe(p.id)).toBe(0)
  })
  it('unique (solicitud_id, codigo_hash): ni escribiendo directo como servidor', async () => {
    const p = await crearProcesoPrueba(); const s = await crearSolicitudPrueba(p.id)   // ya trae a CBM-01-P3GM
    const { error } = await db.from('aprobacion_personas').insert({ solicitud_id: s, etapa: 'final', orden: 2, contacto_num: 2,
      nombre: 'Otra', codigo: 'cbm-01-p3gm', codigo_hash: hashCodigo('CBM-01-P3GM') })
    expect(error?.code).toBe('23505')
  })
  it('sin To-Be no hay nada que enviar; proceso inexistente', async () => {
    const p = await crearProcesoPrueba()
    expect(await rpcEnviar({ ...argsEnviar(p.id, p.rev), p_version: 'tobe' })).toMatchObject({ error: 'sin_version' })
    expect((await enviar(NINGUNO, 0)).r.error).toBe('no_existe')
  })
  it('una versión aprobada no se reabre con otra ronda; la siguiente versión sí se envía', async () => {
    const p = await crearProcesoPrueba()
    const { r } = await enviar(p.id, p.rev, [P('final', 1, 3, 'CBM-03-R4TN')], false)
    expect(await registrar(r.solicitud as string, await personaPorCodigo(r.solicitud as string, 'CBM-03-R4TN'), 'aprobado')).toBe('ok')
    expect(await estado(r.solicitud as string)).toBe('aprobada')
    expect((await enviar(p.id, r.rev as number, [P('final', 1, 3, 'CBM-03-R4TN')], false)).r.error).toBe('aprobada')
    expect(await solicitudesDe(p.id)).toBe(1)
    const v2 = await crearVersion(p.id, 'asis', r.rev)
    expect(v2).toMatchObject({ numero: 2 })
    expect(await estado(r.solicitud as string)).toBe('aprobada')        // la aprobada queda como historial
    expect((await enviar(p.id, v2.rev as number, [P('final', 1, 3, 'CBM-03-R4TN')], false)).r).toMatchObject({ numero: 2, ronda: 1 })
  })
  it('enviar y versión siguiente en paralelo: gana una y nunca queda abierta una solicitud de un número viejo', async () => {
    // Dos clientes (dos conexiones), seis carreras con el mismo rev. En las pares la ronda 1 queda en
    // `cambios` (enviar procede, la versión siguiente no); en las impares sigue en `revision` (al revés).
    const otro = adminDb()
    for (let i = 0; i < 6; i++) {
      const p = await crearProcesoPrueba(); const e1 = await enviar(p.id, p.rev); const s1 = e1.r.solicitud as string
      if (i % 2 === 0) expect(await registrar(s1, await personaPorCodigo(s1, 'CBM-01-P3GM'), 'cambios', 'Falta un paso')).toBe('ok')
      const rev = e1.r.rev as number
      const [env, ver] = await Promise.all([rpcEnviar(argsEnviar(p.id, rev), otro), crearVersion(p.id, 'asis', rev)])
      const carrera = `carrera ${i + 1}: enviar=${JSON.stringify(env)} versión=${JSON.stringify(ver)}`
      expect([env, ver].filter(x => !('error' in x)).length, carrera).toBe(1)
      const { numero_asis } = await proceso(p.id)
      const abiertas = (await db.from('aprobacion_solicitudes').select('numero').eq('proceso_id', p.id).eq('estado', 'revision')).data!
      expect(abiertas.every(a => a.numero === numero_asis), carrera).toBe(true)
    }
  })
})

describe('aprobacion_identificar', () => {
  it('reconoce el código, rechaza uno ajeno y el de otra solicitud', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    expect((await identificar(token, 'cbm-01-p3gm')).persona).toBeTruthy()
    expect((await identificar(token, 'CBM-09-ZZZZ')).error).toBe('codigo')
    const q = await crearProcesoPrueba(); const otro = await enviar(q.id, q.rev, [P('final', 1, 7, 'CBM-07-QQQQ')], false)
    expect((await identificar(token, 'CBM-07-QQQQ')).error).toBe('codigo')
    expect((await identificar(otro.token, 'CBM-07-QQQQ')).persona).toBeTruthy()
    expect(r.solicitud).toBeTruthy()
  })
  it('10 fallidos bloquean la IP; otra IP sigue; 50 bloquean la solicitud; la ventana se libera', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    for (let i = 0; i < 10; i++) await identificar(token, 'MAL-00-0000', '9.9.9.9')
    expect((await identificar(token, 'CBM-01-P3GM', '9.9.9.9')).error).toBe('intentos')
    expect((await identificar(token, 'CBM-01-P3GM', '8.8.8.8')).persona).toBeTruthy()
    for (let i = 0; i < 40; i++) await identificar(token, 'MAL-00-0000', '7.7.7.' + i)
    expect((await identificar(token, 'CBM-01-P3GM', '6.6.6.6')).error).toBe('intentos')
    // Envejecer los intentos: la ventana deslizante se libera sola.
    await db.from('aprobacion_intentos').update({ created_at: new Date(Date.now() - 16 * 60_000).toISOString() }).eq('solicitud_id', r.solicitud as string)
    expect((await identificar(token, 'CBM-01-P3GM', '9.9.9.9')).persona).toBeTruthy()
  })
  it('tras el bloqueo por IP, el código CORRECTO desde esa IP también se rechaza (y no alarga la ventana)', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    for (let i = 0; i < 10; i++) expect((await identificar(token, 'MAL-00-0000', '5.5.5.5')).error).toBe('codigo')
    for (const c of ['CBM-01-P3GM', 'CBM-03-R4TN', 'MAL-00-0000']) expect((await identificar(token, c, '5.5.5.5')).error).toBe('intentos')
    expect(await intentosDe(r.solicitud as string)).toBe(10)
  })
  it('los aciertos no se graban: solo los fallidos ocupan aprobacion_intentos', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    expect((await identificar(token, 'CBM-01-P3GM')).persona).toBeTruthy()
    expect((await identificar(token, 'cbm-03-r4tn')).persona).toBeTruthy()
    expect(await intentosDe(r.solicitud as string)).toBe(0)
    expect((await identificar(token, 'MAL-00-0000')).error).toBe('codigo')
    expect(await intentosDe(r.solicitud as string)).toBe(1)
  })
  it('los fallidos se cuentan por PROCESO: 50 repartidos entre As-Is y To-Be abiertos bloquean las dos', async () => {
    const { tokAsis, tokTobe } = await dosAbiertas()
    for (let i = 0; i < 25; i++) {
      expect((await identificar(tokAsis, 'MAL-00-0000', '7.7.1.' + i)).error).toBe('codigo')
      expect((await identificar(tokTobe, 'MAL-00-0000', '7.7.2.' + i)).error).toBe('codigo')
    }
    expect((await identificar(tokAsis, 'CBM-01-P3GM', '6.6.6.1')).error).toBe('intentos')
    expect((await identificar(tokTobe, 'CBM-01-P3GM', '6.6.6.2')).error).toBe('intentos')
  })
  it('y el tope por IP también es por proceso: 5 fallidos en cada solicitud bloquean esa IP en las dos', async () => {
    const { tokAsis, tokTobe } = await dosAbiertas()
    for (let i = 0; i < 5; i++) { await identificar(tokAsis, 'MAL-00-0000', '4.4.4.4'); await identificar(tokTobe, 'MAL-00-0000', '4.4.4.4') }
    expect((await identificar(tokAsis, 'CBM-01-P3GM', '4.4.4.4')).error).toBe('intentos')
    expect((await identificar(tokTobe, 'CBM-01-P3GM', '4.4.4.4')).error).toBe('intentos')
    expect((await identificar(tokTobe, 'CBM-01-P3GM', '4.4.4.5')).persona).toBeTruthy()
  })
  it('en paralelo contra las dos solicitudes del proceso, el tope de 50 no se pasa', async () => {
    const { tokAsis, tokTobe, solAsis, solTobe } = await dosAbiertas()
    const clientes = [adminDb(), adminDb(), adminDb(), adminDb()]
    const res = await Promise.all(Array.from({ length: 60 }, (_, i) =>
      identificar(i % 2 ? tokAsis : tokTobe, 'MAL-00-0000', '7.8.9.' + i, clientes[i % clientes.length])))
    expect(res.filter(x => x.error === 'codigo').length).toBe(50)
    expect(res.filter(x => x.error === 'intentos').length).toBe(10)
    expect((await intentosDe(solAsis)) + (await intentosDe(solTobe))).toBe(50)
  })
  it('token inexistente → enlace, sin registrar intento (no hay solicitud a la que atarlo)', async () => {
    const antes = await intentosDe()
    expect((await identificar(nuevoToken(), 'CBM-01-P3GM')).error).toBe('enlace')
    expect(await intentosDe()).toBe(antes)
  })
  it('solicitud cerrada → cerrada con su estado, sin registrar intento', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    expect((await db.rpc('aprobacion_retirar', { p_solicitud: r.solicitud as string })).data).toBe('ok')
    expect(await identificar(token, 'CBM-01-P3GM')).toEqual({ error: 'cerrada', estado: 'retirada' })
    expect(await identificar(token, 'MAL-00-0000')).toEqual({ error: 'cerrada', estado: 'retirada' })
    expect(await intentosDe(r.solicitud as string)).toBe(0)
  })
  it('sin hash de IP no hay intento que registrar: invalido, sin excepción', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    const { data, error } = await db.rpc('aprobacion_identificar', { p_token: token, p_codigo_hash: hashCodigo('CBM-01-P3GM'), p_ip_hash: '' })
    expect(error).toBeNull()
    expect(data).toEqual({ error: 'invalido' })
    expect(await intentosDe(r.solicitud as string)).toBe(0)
  })
})

describe('aprobacion_registrar', () => {
  let sol: string, token: string
  beforeEach(async () => { const p = await crearProcesoPrueba(); const e = await enviar(p.id, p.rev); sol = e.r.solicitud as string; token = e.token })

  it('la final no responde antes de los vistos buenos; cambios sin comentario falla; no hay doble respuesta', async () => {
    const rosa = await personaPorCodigo(sol, 'CBM-03-R4TN'), marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    expect(await registrar(sol, rosa, 'aprobado')).toBe('etapa')
    expect(await registrar(sol, marta, 'cambios', '  ')).toBe('comentario')
    expect(await registrar(sol, marta, 'aprobado')).toBe('ok')
    expect(await registrar(sol, marta, 'aprobado')).toBe('ya_respondio')
  })
  it('la final registrada a mano antes de los vistos buenos → etapa', async () => {
    const rosa = await personaPorCodigo(sol, 'CBM-03-R4TN')
    expect(await aMano(sol, rosa, null)).toBe('etapa')
    expect(await aMano(sol, rosa, enBogota(0, '00:00:01'))).toBe('etapa')
  })
  it('dos respuestas finales en paralelo, desde dos clientes (dos conexiones), dejan la solicitud aprobada', async () => {
    // Cinco carreras, no una: sin el `for update` de la solicitud, cada carrera queda atascada en
    // `revision` ~5 de cada 6 veces (medido), así que una sola podría pasar por suerte.
    const otro = adminDb()
    for (let i = 0; i < 5; i++) {
      const p = await crearProcesoPrueba(); const s = (await enviar(p.id, p.rev)).r.solicitud as string
      for (const c of ['CBM-01-P3GM', 'CBM-04-C8WQ']) expect(await registrar(s, await personaPorCodigo(s, c), 'aprobado')).toBe('ok')
      const [rosa, laura] = [await personaPorCodigo(s, 'CBM-03-R4TN'), await personaPorCodigo(s, 'CBM-05-L5HZ')]
      const r = await Promise.all([registrar(s, rosa, 'aprobado', null, db), registrar(s, laura, 'aprobado', null, otro)])
      expect(r).toEqual(['ok', 'ok'])
      expect(await estado(s), `carrera ${i + 1}`).toBe('aprobada')
    }
  })
  it('pedir cambios cierra la ronda y el enlace viejo deja de servir tras reenviar', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    expect(await registrar(sol, marta, 'cambios', 'Falta el paso de tesorería')).toBe('ok')
    expect(await estado(sol)).toBe('cambios')
    const proc = (await db.from('aprobacion_solicitudes').select('proceso_id').eq('id', sol).single()).data!.proceso_id
    const rev = (await db.from('procesos').select('rev').eq('id', proc).single()).data!.rev
    const nueva = await enviar(proc, rev)
    expect(nueva.r.ronda).toBe(2)
    expect((await identificar(token, 'CBM-01-P3GM')).error).toBe('cerrada')
  })
  it('cambios de un vobo cierra la solicitud en cambios aunque falte el otro vobo', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM'), carlos = await personaPorCodigo(sol, 'CBM-04-C8WQ')
    expect(await registrar(sol, marta, 'cambios', 'Falta un paso')).toBe('ok')
    expect(await estado(sol)).toBe('cambios')
    expect(await registrar(sol, carlos, 'aprobado')).toBe('cerrada')
  })
  it('decisión, vía o registrador inválidos vuelven como invalido, sin excepción ni cambios', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    const base: ArgsRegistrar = { p_solicitud: sol, p_persona: marta, p_decision: 'aprobado', p_comentario: null as never,
      p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never }
    const casos: [string, Partial<Record<keyof ArgsRegistrar, unknown>>][] = [
      ['vía desconocida', { p_via: 'correo' }],
      ['vía null', { p_via: null }],
      ['decisión desconocida', { p_decision: 'quizas' }],
      ['decisión null', { p_decision: null }],
      ['por enlace con fecha (no se antedata)', { p_fecha: '2026-01-01T12:00:00Z' }],
      ['por enlace con registrador', { p_registrada_por: carmenId }],
      ['a mano sin registrador', { p_via: 'manual' }],
      ['a mano con un registrador que no está en profiles (no 23503)', { p_via: 'manual', p_registrada_por: NINGUNO }],
    ]
    for (const [caso, cambio] of casos) expect(await rpcRegistrar({ ...base, ...cambio } as ArgsRegistrar), caso).toBe('invalido')
    const { data } = await db.from('aprobacion_personas').select('decision').eq('id', marta).single()
    expect(data!.decision).toBe('pendiente')
    // A mano, con registrador y fecha: queda la fecha declarada, la vía y quién lo cargó.
    expect(await aMano(sol, marta, enBogota(0, '00:00:01'))).toBe('ok')
    const fila = (await db.from('aprobacion_personas').select('decision, via, registrada_por').eq('id', marta).single()).data!
    expect(fila).toEqual({ decision: 'aprobado', via: 'manual', registrada_por: carmenId })
  })
  it('a mano, la fecha va por día de Bogotá: mismo día del envío (hora anterior) sí; ayer, mañana y ±infinity → fecha', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    for (const [caso, fecha] of [['ayer', enBogota(-1)], ['mañana', enBogota(1)], ['infinity', 'infinity'], ['-infinity', '-infinity']] as const) {
      expect(await aMano(sol, marta, fecha), caso).toBe('fecha')
    }
    expect((await db.from('aprobacion_personas').select('decision').eq('id', marta).single()).data!.decision).toBe('pendiente')
    const fecha = enBogota(0, '00:00:01')                          // hoy (el día del envío), antes de la hora del envío
    expect(await aMano(sol, marta, fecha)).toBe('ok')
    const fila = (await db.from('aprobacion_personas').select('respondida_at, registrada_at').eq('id', marta).single()).data!
    expect(new Date(fila.respondida_at!).toISOString()).toBe(new Date(fecha).toISOString())
    // registrada_at: cuándo se cargó (ahora), además de la fecha declarada.
    expect(Math.abs(Date.now() - Date.parse(fila.registrada_at!))).toBeLessThan(60_000)
  })
  it('a mano, la final no puede fecharse antes del día del último visto bueno', async () => {
    // La solicitud se envió hace 3 días (se antedata la fila, como si fuera vieja).
    await db.from('aprobacion_solicitudes').update({ enviada_at: new Date(Date.now() - 3 * 86_400_000).toISOString() }).eq('id', sol)
    const [marta, carlos, rosa] = [await personaPorCodigo(sol, 'CBM-01-P3GM'), await personaPorCodigo(sol, 'CBM-04-C8WQ'), await personaPorCodigo(sol, 'CBM-03-R4TN')]
    expect(await aMano(sol, carlos, enBogota(-2))).toBe('ok')
    expect(await aMano(sol, marta, enBogota(-1, '18:00:00'))).toBe('ok')
    expect(await aMano(sol, rosa, enBogota(-2))).toBe('fecha')                // antes del día de Marta
    expect(await aMano(sol, rosa, enBogota(-1, '00:00:01'))).toBe('ok')      // mismo día, aunque a hora anterior
  })
  it('registrada_at se fija siempre, también por el enlace', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    expect(await registrar(sol, marta, 'aprobado')).toBe('ok')
    const fila = (await db.from('aprobacion_personas').select('respondida_at, registrada_at').eq('id', marta).single()).data!
    expect(fila.registrada_at).not.toBeNull()
    expect(Math.abs(Date.now() - Date.parse(fila.registrada_at!))).toBeLessThan(60_000)
  })
  it('persona de otra solicitud → persona; solicitud inexistente → no_existe', async () => {
    const q = await crearProcesoPrueba(); const otra = await enviar(q.id, q.rev)
    const ajena = await personaPorCodigo(otra.r.solicitud as string, 'CBM-01-P3GM')
    expect(await registrar(sol, ajena, 'aprobado')).toBe('persona')
    expect(await registrar(NINGUNO, ajena, 'aprobado')).toBe('no_existe')
    expect(await estado(otra.r.solicitud as string)).toBe('revision')
  })
  it('comentario de 4001 caracteres → comentario_largo; 4000 entra', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    expect(await registrar(sol, marta, 'cambios', 'x'.repeat(4001))).toBe('comentario_largo')
    expect(await estado(sol)).toBe('revision')
    expect(await registrar(sol, marta, 'cambios', 'x'.repeat(4000))).toBe('ok')
    expect(await estado(sol)).toBe('cambios')
  })
})

describe('bloqueos: identificar no espera a quien cambia la solicitud; lock_timeout de 2 s', () => {
  const rpcIdentificar = (c: DB, token: string, codigo: string) =>
    c.rpc('aprobacion_identificar', { p_token: token, p_codigo_hash: hashCodigo(codigo), p_ip_hash: hashIp('1.1.1.1', SAL) })
  const rpcRegistrar = (c: DB, sol: string, per: string) =>
    c.rpc('aprobacion_registrar', { p_solicitud: sol, p_persona: per, p_decision: 'aprobado', p_comentario: null as never,
      p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })
  const decisiones = async (sol: string) => (await db.from('aprobacion_personas').select('decision').eq('solicitud_id', sol)).data!.map(p => p.decision)

  /** Las tres funciones que bloquean la solicitud, llamadas DE VERDAD dentro de la transacción retenida.
   *  Si no responden ok, el `do` lanza y `listo` rechaza: así consta que tomaron su bloqueo. */
  type Retenible = { sol: string; carlos: string; proceso: string; rev: number }
  const A_MEDIAS: Record<string, (x: Retenible) => string> = {
    aprobacion_registrar: x => `do $$ begin if kaze.aprobacion_registrar('${x.sol}', '${x.carlos}', 'aprobado', null, 'enlace', null, null)`
      + ` <> 'ok' then raise exception 'registrar no respondió ok'; end if; end $$`,
    aprobacion_retirar: x => `do $$ begin if kaze.aprobacion_retirar('${x.sol}') <> 'ok' then raise exception 'retirar no respondió ok'; end if; end $$`,
    // Con la solicitud del As-Is en revisión y el rev al día, retira esa solicitud (for no key update) y
    // sube el número (for update del proceso).
    crear_version_siguiente: x => `do $$ begin if kaze.crear_version_siguiente('${x.proceso}', 'asis', ${x.rev}, null) ? 'error'`
      + ` then raise exception 'crear_version_siguiente respondió error'; end if; end $$`,
  }

  it.each(Object.keys(A_MEDIAS))('con %s a medio correr en otra transacción: código malo → codigo en < 1 s y se graba; código bueno → ok en < 1 s; otro registrar sí espera: 55P03 en ~2 s', async fn => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    const s = r.solicitud as string
    const [marta, carlos] = [await personaPorCodigo(s, 'CBM-01-P3GM'), await personaPorCodigo(s, 'CBM-04-C8WQ')]
    const retenida = retener(A_MEDIAS[fn]({ sol: s, carlos, proceso: p.id, rev: r.rev as number }), 5)
    await retenida.listo
    const [mal, bien, reg] = await Promise.all([
      cronometrar(rpcIdentificar(db, token, 'MAL-00-0000')),
      cronometrar(rpcIdentificar(adminDb(), token, 'CBM-01-P3GM')),
      cronometrar(rpcRegistrar(adminDb(), s, marta)),
    ])
    await retenida.fin
    // El FOR KEY SHARE de la FK del intento no choca con su for no key update: no espera a nadie.
    expect(mal.r.error).toBeNull()
    expect(mal.r.data).toEqual({ error: 'codigo' })
    expect(mal.ms).toBeLessThan(1000)
    expect(bien.r.error).toBeNull()
    expect(bien.r.data).toEqual({ solicitud: s, persona: marta })
    expect(bien.ms).toBeLessThan(1000)
    // Pero las que cambian la solicitud siguen en fila: registrar espera el lock_timeout y falla.
    expect(reg.r.error?.code).toBe('55P03')
    expect(reg.ms).toBeGreaterThanOrEqual(1900)
    expect(reg.ms).toBeLessThan(4000)
    // La transacción retenida se deshizo; el intento fallido iba en la suya y quedó.
    expect(await intentosDe(s)).toBe(1)
    expect(await estado(s)).toBe('revision')
    expect(await decisiones(s)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
  }, 15_000)

  // Fix round 1 de la 7.2–7.4 (A-M8): retirar también bloquea la solicitud (for no key update) y tampoco espera más
  // de 2 s; sin su `set lock_timeout`, le tocaban los 8 s del authenticator (aquí, hasta que la retenida termina).
  it('retirar con registrar a medio correr en otra transacción: 55P03 en ~2 s, y la solicitud sigue en revisión', async () => {
    const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev)
    const s = r.solicitud as string
    const carlos = await personaPorCodigo(s, 'CBM-04-C8WQ')
    const retenida = retener(A_MEDIAS.aprobacion_registrar({ sol: s, carlos, proceso: p.id, rev: r.rev as number }), 5)
    await retenida.listo
    const ret = await cronometrar(adminDb().rpc('aprobacion_retirar', { p_solicitud: s }))
    await retenida.fin
    expect(ret.r.error?.code).toBe('55P03')
    expect(ret.ms).toBeGreaterThanOrEqual(1900)
    expect(ret.ms).toBeLessThan(4000)
    expect(await estado(s)).toBe('revision')
  }, 15_000)

  // Task 7.8 (7.3): aprobacion_enviar y crear_version_siguiente bloquean el PROCESO (for update) y tampoco esperan más de
  // 2 s; sin su `set lock_timeout`, les tocaban los 8 s del authenticator (aquí, hasta que la retenida termina, y
  // después entraban). La capa lanza y la acción devuelve su genérico, como con retirar.
  it.each(['aprobacion_enviar', 'crear_version_siguiente'])('%s con el proceso retenido en otra transacción: 55P03 en ~2 s, y nada cambió', async fn => {
    const p = await crearProcesoPrueba()
    const retenida = retener(`select 1 from kaze.procesos where id = '${p.id}' for update`, 5)
    await retenida.listo
    const r = await cronometrar(fn === 'aprobacion_enviar'
      ? adminDb().rpc('aprobacion_enviar', argsEnviar(p.id, p.rev))
      : adminDb().rpc('crear_version_siguiente', { p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_tobe: null as never }))
    await retenida.fin
    expect(r.r.error?.code).toBe('55P03')
    expect(r.ms).toBeGreaterThanOrEqual(1900)
    expect(r.ms).toBeLessThan(4000)
    expect(await solicitudesDe(p.id)).toBe(0)
    expect((await proceso(p.id)).rev).toBe(p.rev)
  }, 15_000)

  it('caso residual, un bloqueo de CLAVE (for update directo; también lo toma un delete): el código bueno entra enseguida, pero el intento fallido espera su FK → 55P03 en ~2 s y no queda grabado', async () => {
    const p = await crearProcesoPrueba(); const { r, token } = await enviar(p.id, p.rev)
    const s = r.solicitud as string, marta = await personaPorCodigo(s, 'CBM-01-P3GM')
    const retenida = retenerSolicitud(s, 5)
    await retenida.listo
    // En serie: mientras el fallido espera, retiene el advisory lock del proceso y el bueno esperaría detrás.
    const bien = await cronometrar(rpcIdentificar(db, token, 'CBM-01-P3GM'))
    const mal = await cronometrar(rpcIdentificar(db, token, 'MAL-00-0000'))
    await retenida.fin
    expect(bien.r.data).toEqual({ solicitud: s, persona: marta })
    expect(bien.ms).toBeLessThan(1000)
    expect(mal.r.error?.code).toBe('55P03')
    expect(mal.ms).toBeGreaterThanOrEqual(1900)
    expect(mal.ms).toBeLessThan(4000)
    expect(await intentosDe(s)).toBe(0)
    // Sin el bloqueo ajeno, el mismo intento se graba y responde codigo.
    expect(await identificar(token, 'MAL-00-0000')).toEqual({ error: 'codigo' })
    expect(await intentosDe(s)).toBe(1)
  }, 15_000)
})

describe('crear_version_siguiente y retirar', () => {
  it('desde revisión retira la solicitud abierta y sube el número', async () => {
    const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev)
    const data = await crearVersion(p.id, 'asis', r.rev)
    expect(data).toMatchObject({ numero: 2 })
    expect(await estado(r.solicitud as string)).toBe('retirada')
  })
  it('desde aprobado sube el número; la aprobada queda como historial y la v2 nace en borrador', async () => {
    const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev, [P('final', 1, 3, 'CBM-03-R4TN')], false)
    const s = r.solicitud as string
    expect(await registrar(s, await personaPorCodigo(s, 'CBM-03-R4TN'), 'aprobado')).toBe('ok')
    const v2 = await crearVersion(p.id, 'asis', r.rev)
    expect(v2).toEqual({ numero: 2, rev: (r.rev as number) + 1 })
    expect(await estado(s)).toBe('aprobada')
    // El estado se deriva del número ACTUAL: la v2 no tiene solicitudes (borrador), la aprobación de la v1 no cuenta.
    expect(await crearVersion(p.id, 'asis', v2.rev)).toEqual({ error: 'estado' })
  })
  it('desde borrador, cambios o tras retirar → estado, sin tocar número, rev ni solicitudes', async () => {
    const a = await crearProcesoPrueba()                                   // borrador: ninguna solicitud
    expect(await crearVersion(a.id, 'asis', a.rev)).toEqual({ error: 'estado' })
    expect(await proceso(a.id)).toMatchObject({ rev: a.rev, numero_asis: 1 })

    const b = await crearProcesoPrueba(); const eb = await enviar(b.id, b.rev); const sb = eb.r.solicitud as string
    expect(await registrar(sb, await personaPorCodigo(sb, 'CBM-01-P3GM'), 'cambios', 'Falta un paso')).toBe('ok')
    expect(await crearVersion(b.id, 'asis', eb.r.rev)).toEqual({ error: 'estado' })
    expect(await proceso(b.id)).toMatchObject({ rev: eb.r.rev, numero_asis: 1 })
    expect(await estado(sb)).toBe('cambios')

    const c = await crearProcesoPrueba(); const ec = await enviar(c.id, c.rev); const sc = ec.r.solicitud as string
    expect((await db.rpc('aprobacion_retirar', { p_solicitud: sc })).data).toBe('ok')
    expect(await crearVersion(c.id, 'asis', ec.r.rev)).toEqual({ error: 'estado' })
    expect(await proceso(c.id)).toMatchObject({ rev: ec.r.rev, numero_asis: 1 })

    // To-Be: crearlo (null → 1) no pasa por la regla; subirlo a 2 desde borrador, sí.
    const t1 = await crearVersion(a.id, 'tobe', a.rev, modeloAsis(a))
    expect(t1).toEqual({ numero: 1, rev: a.rev + 1 })
    expect(await crearVersion(a.id, 'tobe', t1.rev, modeloAsis(a))).toEqual({ error: 'estado' })
    expect(await proceso(a.id)).toMatchObject({ rev: t1.rev, numero_tobe: 1 })
  })
  it('se deriva de la ronda más alta: cambios en la ronda 1 y revisión en la 2 → procede y retira la 2', async () => {
    const p = await crearProcesoPrueba(); const e1 = await enviar(p.id, p.rev); const s1 = e1.r.solicitud as string
    expect(await registrar(s1, await personaPorCodigo(s1, 'CBM-01-P3GM'), 'cambios', 'Falta un paso')).toBe('ok')
    const e2 = await enviar(p.id, e1.r.rev as number)
    expect(e2.r).toMatchObject({ numero: 1, ronda: 2 })
    expect(await crearVersion(p.id, 'asis', e2.r.rev)).toMatchObject({ numero: 2 })
    expect(await estado(e2.r.solicitud as string)).toBe('retirada')
    expect(await estado(s1)).toBe('cambios')
  })
  it('retirar y versión siguiente en paralelo: gana una, nunca las dos (el número no sube desde borrador)', async () => {
    // Dos clientes (dos conexiones) y cinco carreras. Sin el `for update` de la solicitud en
    // crear_version_siguiente, el retiro puede colarse entre la lectura del estado y el cambio de número.
    const otro = adminDb()
    for (let i = 0; i < 5; i++) {
      const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev); const s = r.solicitud as string
      const [ret, ver] = await Promise.all([
        otro.rpc('aprobacion_retirar', { p_solicitud: s }).then(x => { if (x.error) throw x.error; return x.data }),
        crearVersion(p.id, 'asis', r.rev),
      ])
      const carrera = `carrera ${i + 1}: retirar=${ret} versión=${JSON.stringify(ver)}`
      if (ret === 'ok') expect(ver, carrera).toEqual({ error: 'estado' })
      else expect([ret, ver], carrera).toEqual(['no_abierta', { numero: 2, rev: (r.rev as number) + 1 }])
      expect(await estado(s)).toBe('retirada')
      expect((await proceso(p.id)).numero_asis, carrera).toBe(ret === 'ok' ? 1 : 2)
    }
  })
  it('retirar solo desde revision', async () => {
    const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev)
    expect((await db.rpc('aprobacion_retirar', { p_solicitud: r.solicitud as string })).data).toBe('ok')
    expect((await db.rpc('aprobacion_retirar', { p_solicitud: r.solicitud as string })).data).toBe('no_abierta')
    expect((await db.rpc('aprobacion_retirar', { p_solicitud: NINGUNO })).data).toBe('no_existe')
  })
  it('crear el To-Be exige un modelo objeto; después incrementa y retira su solicitud abierta', async () => {
    const p = await crearProcesoPrueba()
    for (const malo of [null, 'texto', [], 5]) expect(await crearVersion(p.id, 'tobe', p.rev, malo), JSON.stringify(malo)).toEqual({ error: 'documento' })
    expect(await proceso(p.id)).toMatchObject({ rev: p.rev, numero_tobe: null })
    const t1 = await crearVersion(p.id, 'tobe', p.rev, modeloAsis(p))
    expect(t1).toEqual({ numero: 1, rev: p.rev + 1 })
    // To-Be enviado a revisión y luego «To-Be v2»: sube el número y retira la solicitud abierta.
    const r = await rpcEnviar({ ...argsEnviar(p.id, t1.rev as number), p_version: 'tobe' })
    expect(r).toMatchObject({ numero: 1, ronda: 1 })
    const t2 = await crearVersion(p.id, 'tobe', r.rev)
    expect(t2).toEqual({ numero: 2, rev: (r.rev as number) + 1 })
    expect(await estado(r.solicitud as string)).toBe('retirada')
    expect(await proceso(p.id)).toMatchObject({ numero_asis: 1, numero_tobe: 2 })
  })
  it('crear el To-Be solo escribe versiones.tobe: As-Is, nombre y codigoDoc intactos (As-Is en revisión y en aprobado)', async () => {
    for (const aprobar of [false, true]) {
      const p = await crearProcesoPrueba(); const antes = p.documento as Doc
      const { r } = await enviar(p.id, p.rev, [P('final', 1, 3, 'CBM-03-R4TN')], false)
      const s = r.solicitud as string
      if (aprobar) expect(await registrar(s, await personaPorCodigo(s, 'CBM-03-R4TN'), 'aprobado')).toBe('ok')
      const tobe = { ...(antes.versiones.asis as object), marca: 'to-be' }
      expect(await crearVersion(p.id, 'tobe', r.rev, tobe)).toEqual({ numero: 1, rev: (r.rev as number) + 1 })
      const fila = (await db.from('procesos').select('documento, nombre, codigo, numero_asis').eq('id', p.id).single()).data!
      const despues = fila.documento as Doc
      expect(despues.versiones.tobe).toEqual(tobe)
      expect(despues.versiones.asis).toEqual(antes.versiones.asis)
      expect({ ...despues, versiones: { ...despues.versiones, tobe: null } }).toEqual({ ...antes, versiones: { ...antes.versiones, tobe: null } })
      expect([fila.nombre, fila.codigo, fila.numero_asis]).toEqual([antes.nombre, antes.codigoDoc, 1])
      expect(await estado(s)).toBe(aprobar ? 'aprobada' : 'revision')
    }
  })
  it('un documento sin versiones no se «completa» en silencio: documento', async () => {
    const p = await crearProcesoPrueba(db, { documento: { nombre: 'TEST · sin versiones', codigoDoc: 'X' } as never })
    expect(await crearVersion(p.id, 'tobe', p.rev, { pasos: [] })).toEqual({ error: 'documento' })
    expect(await proceso(p.id)).toMatchObject({ rev: p.rev, numero_tobe: null })
  })
  it('rev viejo → rev con el actual, sin cambios', async () => {
    const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev)
    expect(await crearVersion(p.id, 'asis', p.rev)).toEqual({ error: 'rev', rev: r.rev })
    expect(await estado(r.solicitud as string)).toBe('revision')
    expect(await proceso(p.id)).toMatchObject({ rev: r.rev, numero_asis: 1 })
  })
  it('versión o rev null/desconocidos → invalido, sin subir rev ni números; proceso inexistente → no_existe', async () => {
    const p = await crearProcesoPrueba()
    await crearVersion(p.id, 'tobe', p.rev, {})
    const { rev } = await proceso(p.id)
    for (const [version, r] of [[null, rev], ['otra', rev], ['asis', null], ['tobe', null]] as const) {
      expect(await crearVersion(p.id, version, r), `${version}/${r}`).toEqual({ error: 'invalido' })
    }
    expect(await proceso(p.id)).toMatchObject({ rev, numero_asis: 1, numero_tobe: 1 })
    expect(await crearVersion(NINGUNO, 'asis', 0)).toEqual({ error: 'no_existe' })
  })
})

describe('nadie más que service_role ejecuta las funciones', () => {
  let miembro: DB, ajeno: DB
  beforeAll(async () => { ({ db: miembro } = await sesionDe('carmen@cota.test')); ({ db: ajeno } = await sesionDe('ajeno@cota.test')) })
  // Las cinco, con argumentos inocuos. Se exige el error de EXECUTE sobre la FUNCIÓN: un 42501 a secas
  // no basta, porque dentro de la función el `for update` o el insert también dan 42501 por los grants
  // de TABLA, y el test seguiría verde aunque faltara el revoke.
  const llamarTodas = (c: DB) => Promise.all([
    c.rpc('aprobacion_enviar', { ...argsEnviar(NINGUNO, 0), p_personas: [] as never }),
    c.rpc('aprobacion_identificar', { p_token: 'x', p_codigo_hash: 'x', p_ip_hash: 'x' }),
    c.rpc('aprobacion_registrar', { p_solicitud: NINGUNO, p_persona: NINGUNO, p_decision: 'aprobado', p_comentario: null as never,
      p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never }),
    c.rpc('aprobacion_retirar', { p_solicitud: NINGUNO }),
    c.rpc('crear_version_siguiente', { p_proceso: NINGUNO, p_version: 'asis', p_rev: 0, p_tobe: null as never }),
  ])
  it.each(['carmen', 'ajeno'])('%s recibe permission denied for function en las cinco', async quien => {
    const res = await llamarTodas(quien === 'carmen' ? miembro : ajeno)
    for (const [i, r] of res.entries()) {
      expect(r.error?.code, `función ${i}`).toBe('42501')
      expect(r.error?.message, `función ${i}`).toMatch(/permission denied for function/)
    }
  })
  it('anon tampoco (ni siquiera tiene usage sobre kaze)', async () => {
    for (const r of await llamarTodas(anonDb())) expect(r.error?.code).toBe('42501')
  })
})

/* Esta invariante no se prueba llamando a nada: se lee la migración. Es la que sostiene que el código
   `ocupado` de la capa pública (lib/data/aprobacion-publica.ts) no sea un oráculo. Razón: en
   aprobacion_identificar el 55P03 puede venir del advisory lock (antes de mirar el código: no dice nada)
   o del insert del intento, cuya FK lee la solicitud con FOR KEY SHARE (después de saber que el código
   estaba mal: un fallido que no cuenta contra el cupo de 10 por IP). Lo segundo solo puede pasar si
   alguien toma un bloqueo de CLAVE sobre la solicitud, y hoy ninguna función lo hace: bloquean con
   `for no key update`, que no choca. Si un día entra un job de retención, un borrado o un `for update`,
   este test lo dice en voz alta en vez de dejar que el oráculo vuelva en silencio. */
describe('invariante: nada toma un bloqueo de clave sobre aprobacion_solicitudes', () => {
  const sql = readFileSync(path.resolve(__dirname, '../../supabase/migrations/20260924000002_kaze_captura_funciones.sql'), 'utf8')
  /** Sin comentarios de línea: los que explican esta misma regla nombran `for update` y `delete`. */
  const codigo = sql.split('\n').map(l => l.replace(/--.*$/, '')).join('\n').toLowerCase()

  it('las que bloquean la solicitud usan for no key update, y ninguna la bloquea con for update', () => {
    // Cada `from kaze.aprobacion_solicitudes … for <algo>` del archivo, con su modo.
    const bloqueos = [...codigo.matchAll(/kaze\.aprobacion_solicitudes\b[^;]*?\bfor\s+(no\s+key\s+update|update|share|key\s+share)/g)]
      .map(m => m[1].replace(/\s+/g, ' '))
    expect(bloqueos.length).toBeGreaterThanOrEqual(3)          // registrar, retirar, crear_version_siguiente
    expect([...new Set(bloqueos)]).toEqual(['no key update'])
  })
  it('ninguna función borra solicitudes (un delete también toma el bloqueo de clave)', () => {
    expect(codigo).not.toMatch(/delete\s+from\s+kaze\.aprobacion_solicitudes/)
  })
  // Fix round 1 de la 7.2–7.4 (A-M8): la migración (editada en su sitio: no está en producción) lleva el tope de 2 s
  // también para retirar; la prueba de bloqueos de arriba lo mira en la base local, a la que se aplicó a mano.
  // Task 7.8 (7.3): también enviar y crear_version_siguiente, que bloquean el proceso.
  it('ninguna de las cinco espera un bloqueo más de 2 s (lock_timeout en la migración)', () => {
    const topes = [...codigo.matchAll(/alter\s+function\s+kaze\.(\w+)\([^)]*\)\s+set\s+lock_timeout\s*=\s*'2s'/g)].map(m => m[1]).sort()
    expect(topes).toEqual(['aprobacion_enviar', 'aprobacion_identificar', 'aprobacion_registrar', 'aprobacion_retirar', 'crear_version_siguiente'])
  })
})
