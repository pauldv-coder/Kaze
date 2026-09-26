import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, crearSolicitudPrueba, limpiarProcesos, clienteAndrade, docSemilla, type DB } from './_captura'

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

describe('procesos: miembro', () => {
  it('crea, lee, edita y borra', async () => {
    const { data, error } = await miembro.from('procesos').insert({ client_id: await clienteAndrade(miembro), prefijo: 'TST', documento: docSemilla() as never, created_by: miembroId }).select('id, rev, numero_asis').single()
    expect(error).toBeNull(); expect(data!.numero_asis).toBe(1)
    const up = await miembro.from('procesos').update({ rev: 1 }).eq('id', data!.id).eq('rev', 0).select('rev')
    expect(up.data).toEqual([{ rev: 1 }])
    const del = await miembro.from('procesos').delete().eq('id', data!.id).select('id')
    expect(del.data).toHaveLength(1)
  })
  it('NO puede cambiar numero_asis ni numero_tobe', async () => {
    const a = await miembro.from('procesos').update({ numero_asis: 7 }).eq('id', procesoId)
    expect(a.error?.code).toBe('42501')
    expect(a.error?.message).toMatch(SIN_PRIVILEGIO('procesos'))
    const b = await miembro.from('procesos').insert({ client_id: await clienteAndrade(miembro), prefijo: 'TST', documento: {}, numero_tobe: 3 })
    expect(b.error?.code).toBe('42501')
    expect(b.error?.message).toMatch(SIN_PRIVILEGIO('procesos'))
    const { data } = await adminDb().from('procesos').select('numero_asis').eq('id', procesoId).single()
    expect(data!.numero_asis).toBe(1)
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
