import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, limpiarProcesos, type DB } from './_captura'
import { hashCodigo, hashIp, nuevoToken } from '@/lib/aprobar/hash'
import type { Database } from '@/lib/database.types'
import type { PostgrestError } from '@supabase/supabase-js'

type ArgsEnviar = Database['kaze']['Functions']['aprobacion_enviar']['Args']
type Resultado = Record<string, unknown>

const db = adminDb()
const SAL = 'sal-de-pruebas-de-al-menos-32-caracteres'   // hashIp exige ≥ 32 caracteres
const NINGUNO = '00000000-0000-4000-8000-000000000000'
const P = (etapa: string, orden: number, num: number, codigo: string) =>
  ({ etapa, orden, contacto_num: num, nombre: 'N' + num, cargo: 'C', area: 'A', correo: `n${num}@ejemplo.co`, codigo, codigo_hash: hashCodigo(codigo) })
const PERSONAS = [P('vobo', 1, 1, 'CBM-01-P3GM'), P('vobo', 2, 4, 'CBM-04-C8WQ'), P('final', 1, 3, 'CBM-03-R4TN'), P('final', 2, 5, 'CBM-05-L5HZ')]

const argsEnviar = (procesoId: string, rev: number, personas: unknown = PERSONAS, conVobo = true): ArgsEnviar => ({
  p_proceso: procesoId, p_version: 'asis', p_rev: rev, p_con_vobo: conVobo, p_token: nuevoToken(),
  p_fotografia: {}, p_svg: null as never, p_remitente_nombre: 'Carmen', p_remitente_correo: 'carmen@cota.test',
  p_enviada_por: null as never, p_personas: personas as never,
})
/** Llama a aprobacion_enviar y exige que NO haya excepción: todo rechazo debe volver como { error }. */
async function rpcEnviar(args: ArgsEnviar) {
  const { data, error } = await db.rpc('aprobacion_enviar', args)
  if (error) throw error
  return data as Resultado
}
async function enviar(procesoId: string, rev: number, personas: unknown = PERSONAS, conVobo = true) {
  const args = argsEnviar(procesoId, rev, personas, conVobo)
  return { r: await rpcEnviar(args), token: args.p_token }
}
const identificar = async (token: string, codigo: string, ip = '1.1.1.1') => {
  const { data, error } = await db.rpc('aprobacion_identificar', { p_token: token, p_codigo_hash: hashCodigo(codigo), p_ip_hash: hashIp(ip, SAL) })
  if (error) throw error
  return data as Record<string, string>
}
type ArgsRegistrar = Database['kaze']['Functions']['aprobacion_registrar']['Args']
async function rpcRegistrar(args: ArgsRegistrar, c: DB = db) {
  const { data, error } = await c.rpc('aprobacion_registrar', args)
  if (error) throw error
  return data
}
const registrar = (sol: string, per: string, decision: string, comentario: string | null = null, c: DB = db) =>
  rpcRegistrar({ p_solicitud: sol, p_persona: per, p_decision: decision, p_comentario: comentario as never, p_via: 'enlace',
    p_registrada_por: null as never, p_fecha: null as never }, c)
async function crearVersion(procesoId: string, version: unknown, rev: unknown, documento: unknown = null) {
  const { data, error } = await db.rpc('crear_version_siguiente', { p_proceso: procesoId, p_version: version as never, p_rev: rev as never, p_documento: documento as never })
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

afterAll(() => limpiarProcesos())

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
  it('argumentos mal formados vuelven como error, sin excepción, sin crear nada y sin subir el rev', async () => {
    const p = await crearProcesoPrueba()
    const base = argsEnviar(p.id, p.rev)
    const sinHash: Record<string, unknown> = P('final', 1, 3, 'CBM-03-R4TN')
    delete sinHash.codigo_hash
    const casos: [string, Partial<Record<keyof ArgsEnviar, unknown>>, string][] = [
      ['versión desconocida', { p_version: 'otra' }, 'invalido'],
      ['versión null', { p_version: null }, 'invalido'],
      ['rev null (no se salta la comparación)', { p_rev: null }, 'invalido'],
      ['con_vobo null', { p_con_vobo: null }, 'invalido'],
      ['token corto', { p_token: 'corto' }, 'invalido'],
      ['fotografía que no es objeto', { p_fotografia: [] }, 'invalido'],
      ['personas: objeto', { p_personas: { etapa: 'final' } }, 'invalido'],
      ['personas: escalar', { p_personas: 'final' }, 'invalido'],
      ['personas: null', { p_personas: null }, 'invalido'],
      ['personas: vacío', { p_personas: [] }, 'sin_final'],
      ['persona que no es objeto', { p_personas: [1] }, 'invalido'],
      ['persona sin codigo_hash', { p_personas: [sinHash] }, 'invalido'],
      ['codigo_hash que no es sha256', { p_personas: [{ ...P('final', 1, 3, 'X'), codigo_hash: 'abc' }] }, 'invalido'],
      ['etapa desconocida', { p_personas: [P('otra', 1, 3, 'CBM-03-R4TN')] }, 'invalido'],
      ['contacto_num como texto', { p_personas: [{ ...P('final', 1, 3, 'CBM-03-R4TN'), contacto_num: '3' }] }, 'invalido'],
      ['contacto_num decimal', { p_personas: [{ ...P('final', 1, 3, 'CBM-03-R4TN'), contacto_num: 3.5 }] }, 'invalido'],
      ['orden ausente', { p_personas: [{ ...P('final', 1, 3, 'CBM-03-R4TN'), orden: undefined }] }, 'invalido'],
      ['nombre vacío', { p_personas: [{ ...P('final', 1, 3, 'CBM-03-R4TN'), nombre: '  ' }] }, 'invalido'],
      ['vobo sin pedir visto bueno', { p_con_vobo: false }, 'invalido'],
    ]
    for (const [caso, cambio, esperado] of casos) {
      const r = await rpcEnviar({ ...base, ...cambio } as ArgsEnviar)
      expect(r.error, caso).toBe(esperado)
    }
    expect(await solicitudesDe(p.id)).toBe(0)
    expect((await proceso(p.id)).rev).toBe(p.rev)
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
  it('decisión y vía inválidas o null vuelven como invalido, sin excepción ni cambios', async () => {
    const marta = await personaPorCodigo(sol, 'CBM-01-P3GM')
    const base: ArgsRegistrar = { p_solicitud: sol, p_persona: marta, p_decision: 'aprobado', p_comentario: null as never,
      p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never }
    const { userId } = await sesionDe('carmen@cota.test')
    const casos: [string, Partial<Record<keyof ArgsRegistrar, unknown>>][] = [
      ['vía desconocida', { p_via: 'correo' }],
      ['vía null', { p_via: null }],
      ['decisión desconocida', { p_decision: 'quizas' }],
      ['decisión null', { p_decision: null }],
      ['por enlace con fecha (no se antedata)', { p_fecha: '2026-01-01T12:00:00Z' }],
      ['por enlace con registrador', { p_registrada_por: userId }],
      ['a mano sin registrador', { p_via: 'manual' }],
    ]
    for (const [caso, cambio] of casos) expect(await rpcRegistrar({ ...base, ...cambio } as ArgsRegistrar), caso).toBe('invalido')
    const { data } = await db.from('aprobacion_personas').select('decision').eq('id', marta).single()
    expect(data!.decision).toBe('pendiente')
    // A mano, con registrador y fecha: queda la fecha dada y la vía.
    expect(await rpcRegistrar({ ...base, p_via: 'manual', p_registrada_por: userId, p_fecha: '2026-09-20T17:00:00Z' })).toBe('ok')
    const fila = (await db.from('aprobacion_personas').select('decision, via, registrada_por, respondida_at').eq('id', marta).single()).data!
    expect(fila).toMatchObject({ decision: 'aprobado', via: 'manual', registrada_por: userId })
    expect(new Date(fila.respondida_at!).toISOString()).toBe('2026-09-20T17:00:00.000Z')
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
    const doc = a.documento as { versiones: Record<string, unknown> }
    const conTobe = { ...doc, versiones: { ...doc.versiones, tobe: doc.versiones.asis } }
    const t1 = await crearVersion(a.id, 'tobe', a.rev, conTobe)
    expect(t1).toEqual({ numero: 1, rev: a.rev + 1 })
    expect(await crearVersion(a.id, 'tobe', t1.rev, conTobe)).toEqual({ error: 'estado' })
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
  it('crear el To-Be exige el documento con versiones.tobe; después incrementa y retira su solicitud abierta', async () => {
    const p = await crearProcesoPrueba()
    const doc = p.documento as { versiones: Record<string, unknown> }
    for (const malo of [null, 'texto', { versiones: { asis: doc.versiones.asis } }, { versiones: { ...doc.versiones, tobe: null } }, { versiones: { ...doc.versiones, tobe: [] } }]) {
      expect(await crearVersion(p.id, 'tobe', p.rev, malo)).toEqual({ error: 'documento' })
    }
    expect(await proceso(p.id)).toMatchObject({ rev: p.rev, numero_tobe: null })
    const conTobe = { ...doc, versiones: { ...doc.versiones, tobe: doc.versiones.asis } }
    const t1 = await crearVersion(p.id, 'tobe', p.rev, conTobe)
    expect(t1).toEqual({ numero: 1, rev: p.rev + 1 })
    // To-Be enviado a revisión y luego «To-Be v2»: sube el número y retira la solicitud abierta.
    const r = await rpcEnviar({ ...argsEnviar(p.id, t1.rev as number), p_version: 'tobe' })
    expect(r).toMatchObject({ numero: 1, ronda: 1 })
    const t2 = await crearVersion(p.id, 'tobe', r.rev, conTobe)
    expect(t2).toEqual({ numero: 2, rev: (r.rev as number) + 1 })
    expect(await estado(r.solicitud as string)).toBe('retirada')
    expect(await proceso(p.id)).toMatchObject({ numero_asis: 1, numero_tobe: 2 })
  })
  it('rev viejo → rev con el actual, sin cambios', async () => {
    const p = await crearProcesoPrueba(); const { r } = await enviar(p.id, p.rev)
    expect(await crearVersion(p.id, 'asis', p.rev)).toEqual({ error: 'rev', rev: r.rev })
    expect(await estado(r.solicitud as string)).toBe('revision')
    expect(await proceso(p.id)).toMatchObject({ rev: r.rev, numero_asis: 1 })
  })
  it('versión o rev null/desconocidos → invalido, sin subir rev ni números; proceso inexistente → no_existe', async () => {
    const p = await crearProcesoPrueba()
    await crearVersion(p.id, 'tobe', p.rev, { ...(p.documento as object), versiones: { ...(p.documento as { versiones: object }).versiones, tobe: {} } })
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
    c.rpc('crear_version_siguiente', { p_proceso: NINGUNO, p_version: 'asis', p_rev: 0, p_documento: null as never }),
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
