import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { adminDb, sesionDe, crearProcesoPrueba, limpiarProcesos, registrarProceso, clienteAndrade, type DB } from './_captura'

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
// El redirect() real lanza NEXT_REDIRECT; se imita para que el flujo de la acción sea el mismo.
const NAV = 'NEXT_REDIRECT_SIMULADO'
vi.mock('next/navigation', () => ({ redirect: vi.fn((url: string) => { throw new Error(`${NAV}:${url}`) }) }))

import { crearProcesoAction, eliminarProcesoAction } from '@/app/(app)/procesos/actions'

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
