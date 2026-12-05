import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { adminDb, sesionDe, crearProcesoPrueba, crearSolicitudPrueba, limpiarProcesos, registrarProceso, clienteAndrade, docSemilla, type DB } from './_captura'

/* Una server action es un endpoint POST PÚBLICO: el gate de la página no la protege, lo que la
   protege es requireMiembro() DENTRO de la acción. Este archivo existe porque ese gate no lo
   sostenía ningún test: quitando requireMiembro() Y la validación de uuid de eliminarProcesoAction,
   los 7 e2e y los 38 vitest seguían verdes.

   Se moquea el entorno de Next (que necesita un request scope que aquí no hay), NO el gate en sí:
   requireMiembro se moquea para poder CONTROLAR su respuesta —rechazo de no miembro frente a sesión
   real— y comprobar que la acción respeta las dos. */
/* El gate se moquea a mano, SIN vi.fn(): con un spy, la excepción del caso «no miembro» queda
   guardada en `mock.results` y vitest la denuncia como error sin manejar, tumbando el test aunque
   la aserción se cumpla (comprobado: el `catch` la recibía y el test fallaba igual). */
const gate = vi.hoisted(() => ({ llamadas: 0, responder: (() => { throw new Error('gate sin configurar') }) as () => unknown }))
vi.mock('@/lib/auth/guards', () => ({ requireMiembro: async () => { gate.llamadas++; return gate.responder() } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// lib/supabase/admin.ts importa server-only, que fuera de un Server Component lanza al importarse.
vi.mock('server-only', () => ({}))
// El redirect() real lanza NEXT_REDIRECT; se imita para que el flujo de la acción sea el mismo.
const NAV = 'NEXT_REDIRECT_SIMULADO'
vi.mock('next/navigation', () => ({ redirect: vi.fn((url: string) => { throw new Error(`${NAV}:${url}`) }) }))

import { crearProcesoAction, crearTobeAction, crearVersionSiguienteAction, eliminarProcesoAction, enviarARevisionAction } from '@/app/(app)/procesos/actions'
import { revalidatePath } from 'next/cache'

let db: DB, userId: string
const comoMiembro = () => { gate.responder = () => ({ user: { id: userId }, perfil: { id: userId, nombre: 'Carmen', iniciales: 'CV', rol: 'admin' }, supabase: db }) }
const comoIntruso = () => { gate.responder = () => { throw new Error('No eres miembro de Kaze') } }
const sigueEnLaBase = async (id: string) => (await adminDb().from('procesos').select('id').eq('id', id)).data
/** Ejecuta y devuelve el error, o null si resolvió. */
async function capturar(fn: () => Promise<unknown>): Promise<Error | null> {
  try { await fn(); return null } catch (e) { return e instanceof Error ? e : new Error(String(e)) }
}

beforeAll(async () => { ({ db, userId } = await sesionDe('carmen@cota.test')) })
afterAll(() => limpiarProcesos())
beforeEach(() => { gate.llamadas = 0; gate.responder = () => { throw new Error('gate sin configurar') } })

describe('eliminarProcesoAction', () => {
  it('sin pasar el gate no borra nada: el proceso sigue en la base', async () => {
    const p = await crearProcesoPrueba()
    comoIntruso()
    expect((await capturar(() => eliminarProcesoAction(p.id)))?.message).toMatch(/miembro/)
    expect(await sigueEnLaBase(p.id)).toHaveLength(1)
  })

  it('exige el gate ANTES de mirar los datos: con id inválido y sin sesión, manda el gate', async () => {
    // Si la validación se adelantara al gate, un POST anónimo podría distinguir «id inválido» de
    // «id válido» y usar la acción como oráculo.
    comoIntruso()
    expect((await capturar(() => eliminarProcesoAction('no-es-un-uuid')))?.message).toMatch(/miembro/)
    expect(gate.llamadas).toBe(1)
  })

  it('rechaza un uuid no canónico sin llegar a la base (36 guiones serían un 22P02 = 500)', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    for (const malo of ['-'.repeat(36), '0'.repeat(36), p.id.toUpperCase(), p.id + ' ', 'no-es-un-uuid']) {
      expect(await eliminarProcesoAction(malo)).toEqual({ ok: false, error: 'Datos inválidos' })
    }
    expect(await sigueEnLaBase(p.id)).toHaveLength(1)
  })

  it('rechaza lo que no es una cadena, sin lanzar (un null a mano daba TypeError = 500)', async () => {
    comoMiembro()
    for (const malo of [null, undefined, 42, {}, ['x'], { id: 'x' }]) {
      expect(await eliminarProcesoAction(malo)).toEqual({ ok: false, error: 'Datos inválidos' })
    }
  })

  it('un error de PostgREST sale como genérico: ni la tabla ni el constraint llegan al usuario', async () => {
    /* Los errores que PostgREST devuelve hoy son objetos planos, así que `instanceof Error` los
       dejaba fuera por casualidad; pero la clase PostgrestError que exporta supabase-js SÍ extiende
       Error. Este test fija el contrato: solo lo marcado como del dominio se le enseña al usuario.
       Se le pasa a la acción un cliente cuyo delete responde como PostgREST en un rechazo de RLS. */
    const comoError = new Error('permission denied for table procesos') as Error & { code: string }
    comoError.code = '42501'
    gate.responder = () => ({
      user: { id: userId }, perfil: { id: userId, nombre: 'Carmen', iniciales: 'CV', rol: 'admin' },
      supabase: { from: () => ({ delete: () => ({ eq: async () => ({ error: comoError }) }) }) },
    })
    const r = await eliminarProcesoAction('00000000-0000-0000-0000-000000000000')
    expect(r).toEqual({ ok: false, error: 'No se pudo eliminar el proceso' })
    expect(JSON.stringify(r)).not.toMatch(/procesos|permission|42501/)
  })

  it('con el gate pasado y un id válido, borra y redirige a la lista', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    // El éxito SALE por la excepción de navegación: lo esperable se devuelve, solo redirect() lanza.
    expect((await capturar(() => eliminarProcesoAction(p.id)))?.message).toBe(`${NAV}:/procesos`)
    expect(await sigueEnLaBase(p.id)).toEqual([])
  })
})

describe('crearProcesoAction', () => {
  it('sin pasar el gate no crea nada', async () => {
    comoIntruso()
    const nombre = 'TEST · intruso ' + Date.now()
    const cliente = await clienteAndrade(adminDb())
    expect((await capturar(() => crearProcesoAction({ clientId: cliente, projectId: null, nombre })))?.message).toMatch(/miembro/)
    const { data } = await adminDb().from('procesos').select('id').eq('nombre', nombre)
    for (const f of data ?? []) registrarProceso(f.id)
    expect(data).toEqual([])
  })

  it('rechaza una entrada que no es un objeto y un clientId no canónico', async () => {
    comoMiembro()
    for (const malo of [null, undefined, 'texto', 42, { clientId: '-'.repeat(36), projectId: null, nombre: 'X' },
      { clientId: await clienteAndrade(db), projectId: 'no-uuid', nombre: 'X' },
      { clientId: await clienteAndrade(db), projectId: null, nombre: 7 }]) {
      expect(await crearProcesoAction(malo)).toEqual({ ok: false, error: 'Datos inválidos' })
    }
  })

  it('DEVUELVE el mensaje del dominio en vez de lanzarlo (en producción un throw sale en inglés)', async () => {
    comoMiembro()
    const ajeno = await db.from('projects').select('id').eq('code', 'A3-007').single()
    const r = await crearProcesoAction({ clientId: await clienteAndrade(db), projectId: ajeno.data!.id, nombre: 'TEST · A3 ajeno' })
    expect(r).toEqual({ ok: false, error: 'El proyecto A3 no es de ese cliente' })
  })

  it('con datos buenos crea y redirige al proceso nuevo', async () => {
    comoMiembro()
    const cliente = await clienteAndrade(db)
    expect((await capturar(() => crearProcesoAction({ clientId: cliente, projectId: null, nombre: 'TEST · accion crea' })))?.message)
      .toMatch(new RegExp(`${NAV}:/procesos/[0-9a-f-]{36}`))
    const { data } = await adminDb().from('procesos').select('id').eq('nombre', 'TEST · accion crea')
    for (const f of data ?? []) registrarProceso(f.id)
    expect(data).toHaveLength(1)
  })
})

/* Task 4.12. Las dos llaman a funciones que solo ejecuta service_role (createAdminClient): el gate y la
   comprobación con la sesión del miembro (lib/data/aprobaciones.ts) son lo único que las separa de un id. */
describe('crearTobeAction y crearVersionSiguienteAction', () => {
  const fila = async (id: string) => (await adminDb().from('procesos').select('rev, numero_asis, numero_tobe, documento').eq('id', id).single()).data!
  const llamadas = (p: { id: string; rev: number }) => [
    () => crearTobeAction(p.id, p.rev), () => crearVersionSiguienteAction(p.id, 'asis', p.rev),
  ]

  it('sin pasar el gate no tocan nada', async () => {
    const p = await crearProcesoPrueba()
    await crearSolicitudPrueba(p.id)
    comoIntruso()
    for (const f of llamadas(p)) expect((await capturar(f))?.message).toMatch(/miembro/)
    expect(await fila(p.id)).toMatchObject({ rev: p.rev, numero_asis: 1, numero_tobe: null })
  })

  it('exigen el gate ANTES de mirar los datos', async () => {
    comoIntruso()
    expect((await capturar(() => crearTobeAction('no-es-un-uuid', 'x')))?.message).toMatch(/miembro/)
    expect((await capturar(() => crearVersionSiguienteAction('no-es-un-uuid', 'v9', 'x')))?.message).toMatch(/miembro/)
    expect(gate.llamadas).toBe(2)
  })

  it('una entrada mala se DEVUELVE como error, sin lanzar y sin llegar a la base', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    for (const [id, rev] of [['-'.repeat(36), p.rev], [p.id.toUpperCase(), p.rev], [null, p.rev], [p.id, -1], [p.id, 1.5], [p.id, '3'], [p.id, null]] as const) {
      expect(await crearTobeAction(id, rev)).toEqual({ ok: false, error: 'Datos inválidos' })
      expect(await crearVersionSiguienteAction(id, 'asis', rev)).toEqual({ ok: false, error: 'Datos inválidos' })
    }
    for (const v of ['ASIS', null, 'v9', ['asis']]) expect(await crearVersionSiguienteAction(p.id, v, p.rev)).toEqual({ ok: false, error: 'Datos inválidos' })
    expect(await fila(p.id)).toMatchObject({ rev: p.rev, numero_asis: 1, numero_tobe: null })
  })

  it('crearTobeAction: crea el To-Be v1 con el rev vigente; con uno viejo, `rev`; repetido, `ya_existe`', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    expect(await crearTobeAction(p.id, p.rev + 1)).toEqual({ ok: false, error: 'rev' })
    const r = await crearTobeAction(p.id, p.rev)
    expect(r).toEqual({ ok: true, numero: 1, rev: p.rev + 1 })
    const f = await fila(p.id)
    expect(f.numero_tobe).toBe(1)
    expect((f.documento as { versiones: { tobe: unknown } }).versiones.tobe).not.toBeNull()
    expect(await crearTobeAction(p.id, p.rev + 1)).toEqual({ ok: false, error: 'ya_existe' })
  })

  it('crearVersionSiguienteAction: desde borrador, `estado`; desde revisión, la v2 y la solicitud retirada', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    expect(await crearVersionSiguienteAction(p.id, 'asis', p.rev)).toEqual({ ok: false, error: 'estado' })
    const sol = await crearSolicitudPrueba(p.id)
    expect(await crearVersionSiguienteAction(p.id, 'asis', p.rev + 1)).toEqual({ ok: false, error: 'rev' })
    expect(await crearVersionSiguienteAction(p.id, 'asis', p.rev)).toEqual({ ok: true, numero: 2, rev: p.rev + 1 })
    expect(await fila(p.id)).toMatchObject({ rev: p.rev + 1, numero_asis: 2 })
    expect((await adminDb().from('aprobacion_solicitudes').select('estado').eq('id', sol).single()).data!.estado).toBe('retirada')
  })

  it('un proceso que la sesión no ve es `no_existe` (la clave de servicio no se usa a ciegas)', async () => {
    comoMiembro()
    const nadie = '00000000-0000-4000-8000-000000000000'
    expect(await crearTobeAction(nadie, 0)).toEqual({ ok: false, error: 'no_existe' })
    expect(await crearVersionSiguienteAction(nadie, 'asis', 0)).toEqual({ ok: false, error: 'no_existe' })
  })

  it('si la capa de datos lanza, el error sale como genérico, devuelto', async () => {
    gate.responder = () => ({
      user: { id: userId }, perfil: { id: userId, nombre: 'Carmen', iniciales: 'CV', rol: 'admin' },
      supabase: { from: () => { throw new Error('permission denied for table procesos') } },
    })
    const id = '00000000-0000-4000-8000-000000000000'
    expect(await crearTobeAction(id, 0)).toEqual({ ok: false, error: 'No se pudo crear el To-Be' })
    expect(await crearVersionSiguienteAction(id, 'asis', 0)).toEqual({ ok: false, error: 'No se pudo crear la versión nueva' })
  })
})

/* Task 7.1 (§6.1 paso 2). La capa de datos (tests/data/aprobaciones.test.ts) ya prueba las reglas, la fotografía, el
   saneo y los códigos de `enviarARevision`; aquí, lo que añade la acción: el gate antes que nada, la validación de
   la entrada (se DEVUELVE, sin lanzar y sin llegar a la base) y el genérico si la capa lanza. */
describe('enviarARevisionAction', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect x="1" y="1" width="8" height="8"/></svg>'
  const SEL = { conVobo: true, vobo: ['u_marta', 'u_carlos'], final: ['u_rosa', 'u_laura'] }
  const fila = async (id: string) => (await adminDb().from('procesos').select('rev').eq('id', id).single()).data!
  const solicitudes = async (id: string) =>
    (await adminDb().from('aprobacion_solicitudes').select('id, estado, diagrama_svg').eq('proceso_id', id)).data!

  it('sin pasar el gate no envía nada', async () => {
    const p = await crearProcesoPrueba()
    comoIntruso()
    expect((await capturar(() => enviarARevisionAction(p.id, 'asis', p.rev, SEL, SVG)))?.message).toMatch(/miembro/)
    expect(await solicitudes(p.id)).toEqual([])
    expect((await fila(p.id)).rev).toBe(p.rev)
  })

  it('exige el gate ANTES de mirar los datos', async () => {
    comoIntruso()
    expect((await capturar(() => enviarARevisionAction('no-es-un-uuid', 'v9', 'x', null, 42)))?.message).toMatch(/miembro/)
    expect(gate.llamadas).toBe(1)
  })

  it('una entrada mala se DEVUELVE como error, sin lanzar y sin llegar a la base', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    const invalido = { ok: false, error: 'Datos inválidos' }
    const largo = (n: number) => Array.from({ length: n }, (_, i) => 'u_' + i)
    const malas: [unknown, unknown, unknown, unknown, unknown][] = [
      ['-'.repeat(36), 'asis', p.rev, SEL, SVG], [p.id.toUpperCase(), 'asis', p.rev, SEL, SVG], [null, 'asis', p.rev, SEL, SVG],
      [p.id, 'ASIS', p.rev, SEL, SVG], [p.id, null, p.rev, SEL, SVG], [p.id, ['asis'], p.rev, SEL, SVG],
      [p.id, 'asis', -1, SEL, SVG], [p.id, 'asis', 1.5, SEL, SVG], [p.id, 'asis', String(p.rev), SEL, SVG], [p.id, 'asis', null, SEL, SVG],
      [p.id, 'asis', p.rev, null, SVG], [p.id, 'asis', p.rev, 'sel', SVG], [p.id, 'asis', p.rev, [], SVG],
      [p.id, 'asis', p.rev, { ...SEL, conVobo: 'true' }, SVG], [p.id, 'asis', p.rev, { vobo: [], final: ['u_rosa'] }, SVG],
      [p.id, 'asis', p.rev, { ...SEL, vobo: 'u_marta' }, SVG], [p.id, 'asis', p.rev, { ...SEL, final: null }, SVG],
      [p.id, 'asis', p.rev, { ...SEL, final: ['u_rosa', 42] }, SVG], [p.id, 'asis', p.rev, { ...SEL, final: [''] }, SVG],
      [p.id, 'asis', p.rev, { ...SEL, final: ['x'.repeat(201)] }, SVG],
      [p.id, 'asis', p.rev, { ...SEL, final: largo(151) }, SVG], [p.id, 'asis', p.rev, { ...SEL, vobo: largo(151) }, SVG],
      [p.id, 'asis', p.rev, SEL, 42], [p.id, 'asis', p.rev, SEL, undefined], [p.id, 'asis', p.rev, SEL, { svg: SVG }],
    ]
    for (const [id, v, rev, sel, svg] of malas) expect(await enviarARevisionAction(id, v, rev, sel, svg), JSON.stringify([id, v, rev, sel, svg]).slice(0, 120)).toEqual(invalido)
    expect(await solicitudes(p.id)).toEqual([])
    expect((await fila(p.id)).rev).toBe(p.rev)
  })

  it('con datos buenos envía: la solicitud con el SVG saneado, el rev nuevo y la lista revalidada', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    vi.mocked(revalidatePath).mockClear()
    const r = await enviarARevisionAction(p.id, 'asis', p.rev, SEL, SVG)
    expect(r).toEqual({ ok: true, solicitudId: expect.any(String), rev: p.rev + 1 })
    expect(await solicitudes(p.id)).toEqual([{ id: (r as { solicitudId: string }).solicitudId, estado: 'revision', diagrama_svg: expect.stringContaining('<rect') }])
    expect(revalidatePath).toHaveBeenCalledWith('/procesos')
    // Con el rev viejo, `rev`, y nada más cambia.
    expect(await enviarARevisionAction(p.id, 'asis', p.rev, SEL, SVG)).toEqual({ ok: false, error: 'rev' })
    expect(await solicitudes(p.id)).toHaveLength(1)
  })

  it('un id de contacto largo pero válido para el documento (hasta TOPES.id) se puede enviar', async () => {
    const doc = docSemilla(); doc.nombre = 'TEST · ids largos'
    const largo = 'u_' + 'r'.repeat(198)
    doc.participantes.find(c => c.id === 'u_rosa')!.id = largo
    const p = await crearProcesoPrueba(adminDb(), { documento: doc as never })
    comoMiembro()
    expect(await enviarARevisionAction(p.id, 'asis', p.rev, { ...SEL, final: [largo, 'u_laura'] }, SVG)).toMatchObject({ ok: true })
  })

  it('los bloqueos y códigos de la capa se devuelven tal cual (sin aprobador final; versión sin crear)', async () => {
    const p = await crearProcesoPrueba()
    comoMiembro()
    expect(await enviarARevisionAction(p.id, 'asis', p.rev, { ...SEL, final: [] }, SVG)).toEqual({ ok: false, bloqueos: ['sin_final'] })
    expect(await enviarARevisionAction(p.id, 'tobe', p.rev, SEL, SVG)).toEqual({ ok: false, error: 'sin_version' })
    // Sin SVG, `diagrama` (spec §6.5, revisión de la 7.1): no se envía sin diagrama, y nada cambia.
    expect(await enviarARevisionAction(p.id, 'asis', p.rev, SEL, null)).toEqual({ ok: false, error: 'diagrama' })
    expect(await enviarARevisionAction(p.id, 'asis', p.rev, SEL, '')).toEqual({ ok: false, error: 'diagrama' })
    expect(await solicitudes(p.id)).toEqual([])
    expect(await enviarARevisionAction(p.id, 'asis', p.rev, SEL, SVG)).toMatchObject({ ok: true })
  })

  it('si la capa de datos lanza, el error sale como genérico, devuelto', async () => {
    gate.responder = () => ({
      user: { id: userId }, perfil: { id: userId, nombre: 'Carmen', iniciales: 'CV', rol: 'admin' },
      supabase: { from: () => { throw new Error('permission denied for table procesos') } },
    })
    expect(await enviarARevisionAction('00000000-0000-4000-8000-000000000000', 'asis', 0, SEL, SVG)).toEqual({ ok: false, error: 'No se pudo enviar a revisión' })
  })
})
