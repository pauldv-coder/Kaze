import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { Database } from '@/lib/database.types'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, crearSolicitudPrueba, limpiarProcesos, registrarProceso, clienteAndrade, docSemilla, type DB } from './_captura'

// Todas las aserciones de rechazo fijan el código (42501) Y el motivo: 42501 lo
// comparten la falta de privilegio (grant) y el rechazo de RLS, y confundirlos
// dejaría pasar un test por la razón equivocada.
const SIN_PRIVILEGIO = (tabla: string) => new RegExp(`permission denied for table ${tabla}`)
const RLS = (tabla: string) => new RegExp(`row-level security policy for table "${tabla}"`)

let miembro: DB, miembroId: string, ajeno: DB, procesoId: string, solicitudId: string
beforeAll(async () => {
  ({ db: miembro, userId: miembroId } = await sesionDe('carmen@cota.test'))
  ;({ db: ajeno } = await sesionDe('ajeno@cota.test'))
  procesoId = (await crearProcesoPrueba()).id
  solicitudId = await crearSolicitudPrueba(procesoId)
})
afterAll(() => limpiarProcesos())

type FilaProceso = Database['kaze']['Tables']['procesos']['Insert']
/** Insert como miembro que, si por un defecto llegara a entrar, deja la fila anotada para la limpieza. */
async function insertarComoMiembro(fila: FilaProceso) {
  const r = await miembro.from('procesos').insert(fila).select('id')
  for (const { id } of r.data ?? []) registrarProceso(id)
  return r
}

describe('procesos: miembro', () => {
  it('crea, lee, edita y borra', async () => {
    const { data, error } = await insertarComoMiembro({ client_id: await clienteAndrade(miembro), prefijo: 'TST', documento: docSemilla() as never, created_by: miembroId })
    expect(error).toBeNull(); expect(data).toHaveLength(1)
    const id = data![0].id
    const leido = await miembro.from('procesos').select('rev, numero_asis').eq('id', id).single()
    expect(leido.data).toEqual({ rev: 0, numero_asis: 1 })
    const up = await miembro.from('procesos').update({ rev: 1 }).eq('id', id).eq('rev', 0).select('rev')
    expect(up.data).toEqual([{ rev: 1 }])
    const del = await miembro.from('procesos').delete().eq('id', id).select('id')
    expect(del.data).toHaveLength(1)
  })
  it('NO escribe números de versión, id ni created_by', async () => {
    const cambios = [{ numero_asis: 7 }, { numero_tobe: 2 }, { created_by: miembroId }, { id: randomUUID() }]
    for (const cambio of cambios) {
      const r = await miembro.from('procesos').update(cambio).eq('id', procesoId)
      expect(r.error?.code, JSON.stringify(cambio)).toBe('42501')
      expect(r.error?.message).toMatch(SIN_PRIVILEGIO('procesos'))
    }
    const cliente = await clienteAndrade(miembro)
    for (const extra of [{ numero_tobe: 3 }, { numero_asis: 5 }]) {
      const r = await insertarComoMiembro({ client_id: cliente, prefijo: 'TST', documento: {}, ...extra })
      expect(r.error?.code, JSON.stringify(extra)).toBe('42501')
      expect(r.error?.message).toMatch(SIN_PRIVILEGIO('procesos'))
    }
    const { data } = await adminDb().from('procesos').select('numero_asis, numero_tobe, created_by').eq('id', procesoId).single()
    expect(data).toEqual({ numero_asis: 1, numero_tobe: null, created_by: null })
  })
  it('NO crea un proceso a nombre de otro perfil', async () => {
    const otro = await adminDb().from('profiles').select('id').neq('id', miembroId).order('id').limit(1).single()
    expect(otro.error).toBeNull()
    const r = await insertarComoMiembro({ client_id: await clienteAndrade(miembro), prefijo: 'TST', documento: {}, created_by: otro.data!.id })
    expect(r.error?.code).toBe('42501')
    expect(r.error?.message).toMatch(RLS('procesos'))
  })
  it('rev no puede ser negativo', async () => {
    const r = await miembro.from('procesos').update({ rev: -1 }).eq('id', procesoId)
    expect(r.error?.code).toBe('23514')
    expect(r.error?.message).toMatch(/procesos_rev_check/)
    const { data } = await adminDb().from('procesos').select('rev').eq('id', procesoId).single()
    expect(data!.rev).toBe(0)
  })
})

describe('aprobación: miembro solo lee', () => {
  it('lee la evidencia', async () => {
    const s = await miembro.from('aprobacion_solicitudes').select('id').eq('id', solicitudId)
    expect(s.error).toBeNull(); expect(s.data).toHaveLength(1)
    const p = await miembro.from('aprobacion_personas').select('id').eq('solicitud_id', solicitudId)
    expect(p.error).toBeNull(); expect(p.data).toHaveLength(1)
  })
  it('no inserta, no cambia, no borra en aprobacion_*', async () => {
    const ins = await miembro.from('aprobacion_solicitudes').insert({ proceso_id: procesoId, version: 'tobe', numero: 1, ronda: 1, enlace_token: 'x'.repeat(32), con_vobo: false, fotografia: {}, remitente_nombre: 'x', remitente_correo: 'x@x.co' })
    expect(ins.error?.code).toBe('42501')
    expect(ins.error?.message).toMatch(SIN_PRIVILEGIO('aprobacion_solicitudes'))
    const upd = await miembro.from('aprobacion_personas').update({ decision: 'aprobado' }).eq('solicitud_id', solicitudId)
    expect(upd.error?.code).toBe('42501')
    expect(upd.error?.message).toMatch(SIN_PRIVILEGIO('aprobacion_personas'))
    const del = await miembro.from('aprobacion_solicitudes').delete().eq('proceso_id', procesoId)
    expect(del.error?.code).toBe('42501')
    expect(del.error?.message).toMatch(SIN_PRIVILEGIO('aprobacion_solicitudes'))
    const p = await adminDb().from('aprobacion_personas').select('decision').eq('solicitud_id', solicitudId)
    expect(p.data).toEqual([{ decision: 'pendiente' }])
  })
  it('no lee aprobacion_intentos', async () => {
    const r = await miembro.from('aprobacion_intentos').select('id')
    expect(r.error?.code).toBe('42501')
    expect(r.error?.message).toMatch(SIN_PRIVILEGIO('aprobacion_intentos'))
  })
})

describe('fuera de Kaze', () => {
  it('un autenticado sin perfil no ve nada', async () => {
    // Hay filas (beforeAll): el 0 lo pone RLS, no una tabla vacía.
    for (const t of ['procesos', 'aprobacion_solicitudes', 'aprobacion_personas'] as const) {
      const { data, error } = await ajeno.from(t).select('id')
      expect(error).toBeNull()
      expect(data).toHaveLength(0)
    }
    const ins = await ajeno.from('procesos').insert({ client_id: await clienteAndrade(adminDb()), prefijo: 'TST', documento: {} })
    expect(ins.error?.code).toBe('42501')
    expect(ins.error?.message).toMatch(RLS('procesos'))
  })
  it('anon recibe permission denied', async () => {
    const r = await anonDb().from('procesos').select('id')
    expect(r.error?.code).toBe('42501')
    expect(r.error?.message).toMatch(/permission denied for schema kaze/)
  })
})

// Al final a propósito: si el defecto volviera (cascade), el borrado se lleva el proceso y la
// solicitud de los demás tests.
describe('la evidencia de aprobación no se borra con el proceso', () => {
  it('un miembro no puede borrar un proceso que tiene una solicitud', async () => {
    // Las acciones de FK corren como dueño de la tabla y saltan RLS: con `cascade`, este borrado
    // (permitido al miembro) destruiría la evidencia que él mismo no puede tocar.
    const r = await miembro.from('procesos').delete().eq('id', procesoId).select('id')
    expect(r.error?.code).toBe('23503')
    expect(r.error?.message).toMatch(/aprobacion_solicitudes/)
    const admin = adminDb()
    const s = await admin.from('aprobacion_solicitudes').select('id').eq('id', solicitudId)
    expect(s.data).toHaveLength(1)
    const p = await admin.from('procesos').select('id').eq('id', procesoId)
    expect(p.data).toHaveLength(1)
  })
})
