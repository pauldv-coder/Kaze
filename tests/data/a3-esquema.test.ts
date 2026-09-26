import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { admin, anonimo, sesion, proyectoDePrueba, type DB } from './_a3'

describe('relleno de a3_pasos desde avance_pasos (spec §3.5)', () => {
  it('en los proyectos del seed, avance_pasos = número de pasos en done', async () => {
    const { data: ps, error } = await admin.from('projects').select('id, code, avance_pasos').like('code', 'A3-%')
    if (error) throw error
    expect(ps.length).toBeGreaterThan(0)
    for (const p of ps) {
      const { count, error: e } = await admin.from('a3_pasos')
        .select('*', { count: 'exact', head: true }).eq('project_id', p.id).eq('estado', 'done')
      if (e) throw e
      expect(count, p.code).toBe(p.avance_pasos)
    }
  })

  it('rellena 1…N solo en proyectos sin filas, y no pisa los que ya tienen', async () => {
    const p = await proyectoDePrueba(3)
    try {
      const r1 = await admin.rpc('a3_rellenar_desde_avance')
      expect(r1.error).toBeNull()
      // >=3: los 3 pasos de este proyecto, más los de cualquier otro proyecto sin filas en ese instante.
      expect(r1.data).not.toBeNull()
      expect(r1.data as number).toBeGreaterThanOrEqual(3)
      const { data } = await admin.from('a3_pasos').select('paso, estado').eq('project_id', p.id).order('paso')
      expect(data).toEqual([
        { paso: 1, estado: 'done' }, { paso: 2, estado: 'done' }, { paso: 3, estado: 'done' },
      ])
      const upd = await admin.from('a3_pasos').update({ estado: 'wip' }).eq('project_id', p.id).eq('paso', 3)
      expect(upd.error).toBeNull()
      const r2 = await admin.rpc('a3_rellenar_desde_avance')
      expect(r2.error).toBeNull()
      const { data: d3 } = await admin.from('a3_pasos').select('estado').eq('project_id', p.id).eq('paso', 3).single()
      expect(d3?.estado).toBe('wip')
    } finally {
      await p.borrar()
    }
  })

  it('el guardia es "sin ninguna fila", no "por paso": una fila existente frena el relleno completo', async () => {
    const p = await proyectoDePrueba(3)
    try {
      // avance_pasos = 3 pediría done en 1,2,3 — pero el proyecto YA tiene una fila (paso 5), así que
      // el `not exists` del relleno lo salta entero: un `on conflict do nothing` por fila habría dejado
      // insertar 1,2,3 igual, porque esos pasos no chocan con la fila existente en 5.
      const insPaso5 = await admin.from('a3_pasos').insert({ project_id: p.id, paso: 5, estado: 'wip' })
      expect(insPaso5.error).toBeNull()
      const r = await admin.rpc('a3_rellenar_desde_avance')
      expect(r.error).toBeNull()
      const { data, error } = await admin.from('a3_pasos').select('paso, estado').eq('project_id', p.id).order('paso')
      if (error) throw error
      expect(data).toEqual([{ paso: 5, estado: 'wip' }])
    } finally {
      await p.borrar()
    }
  })

  it('un miembro no puede llamar al relleno (solo service_role)', async () => {
    const carmen = await sesion('carmen@cota.test')
    const { error } = await carmen.rpc('a3_rellenar_desde_avance')
    expect(error?.code).toBe('42501')
  })
})

describe('RLS de las tablas nuevas', () => {
  let ajeno: DB
  let p: Awaited<ReturnType<typeof proyectoDePrueba>>
  let pasoRow: { project_id: string; paso: number }
  let actividadId: string
  let cambioId: string
  let reunionId: string
  let compromisoId: string

  beforeAll(async () => {
    ajeno = await sesion('ajeno@cota.test')
    p = await proyectoDePrueba()

    // Filas reales en las 5 tablas nuevas: sin esto, "ajeno ve []" pasaría también con la tabla vacía
    // y no probaría nada del RLS.
    const { data: paso, error: ePaso } = await admin.from('a3_pasos')
      .insert({ project_id: p.id, paso: 1 }).select('project_id, paso').single()
    if (ePaso) throw ePaso
    pasoRow = paso

    const { data: accion, error: eAccion } = await admin.from('actions')
      .insert({ code: `T-AC-${Date.now()}-rls`, project_id: p.id, titulo: 'Acción de prueba (RLS)', contramedida: 'C1' })
      .select('id').single()
    if (eAccion) throw eAccion

    const { data: actividad, error: eActividad } = await admin.from('actividades')
      .insert({ action_id: accion.id, orden: 1, nombre: 'Actividad de prueba (RLS)' })
      .select('id').single()
    if (eActividad) throw eActividad
    actividadId = actividad.id

    const { data: cambio, error: eCambio } = await admin.from('cambios_plan')
      .insert({
        action_id: accion.id, actividad_id: actividadId,
        fin_anterior: '2026-06-20', fin_nuevo: '2026-06-25',
        motivo: 'Cambio de prueba (RLS)', autorizo: 'Prueba',
      })
      .select('id').single()
    if (eCambio) throw eCambio
    cambioId = cambio.id

    const { data: reunion, error: eReunion } = await admin.from('reuniones')
      .insert({ project_id: p.id, fecha: '2026-06-20', tema: 'Reunión de prueba (RLS)' })
      .select('id').single()
    if (eReunion) throw eReunion
    reunionId = reunion.id

    const { data: compromiso, error: eCompromiso } = await admin.from('compromisos')
      .insert({ reunion_id: reunionId, orden: 1, texto: 'Compromiso de prueba (RLS)' })
      .select('id').single()
    if (eCompromiso) throw eCompromiso
    compromisoId = compromiso.id
  })

  afterAll(() => p.borrar())

  it('un no-miembro no ve ninguna de las filas reales recién creadas', async () => {
    const a3 = await ajeno.from('a3_pasos').select('paso')
      .eq('project_id', pasoRow.project_id).eq('paso', pasoRow.paso)
    expect(a3.error).toBeNull()
    expect(a3.data).toEqual([])

    const act = await ajeno.from('actividades').select('id').eq('id', actividadId)
    expect(act.error).toBeNull()
    expect(act.data).toEqual([])

    const cam = await ajeno.from('cambios_plan').select('id').eq('id', cambioId)
    expect(cam.error).toBeNull()
    expect(cam.data).toEqual([])

    const reu = await ajeno.from('reuniones').select('id').eq('id', reunionId)
    expect(reu.error).toBeNull()
    expect(reu.data).toEqual([])

    const com = await ajeno.from('compromisos').select('id').eq('id', compromisoId)
    expect(com.error).toBeNull()
    expect(com.data).toEqual([])
  })

  it('un no-miembro no escribe', async () => {
    const otro = await proyectoDePrueba()
    try {
      const a = await ajeno.from('a3_pasos').insert({ project_id: otro.id, paso: 1 })
      expect(a.error?.code).toBe('42501')
      const r = await ajeno.from('reuniones').insert({ project_id: otro.id, fecha: '2026-06-20', tema: 'Intrusa' })
      expect(r.error?.code).toBe('42501')
    } finally {
      await otro.borrar()
    }
  })

  it('anon no llega al esquema (42501)', async () => {
    const { error } = await anonimo().from('a3_pasos').select('*')
    // Verificado en T9 de la migración: anon recibe «permission denied for schema kaze» (sin USAGE).
    expect(error?.code).toBe('42501')
  })
})

describe('permisos positivos de un miembro en las tablas nuevas (spec §3.4)', () => {
  let carmen: DB
  let carmenId: string
  let otroId: string
  let p: Awaited<ReturnType<typeof proyectoDePrueba>>
  let actionId: string
  let actividadId: string
  let reunionId: string
  let cambioId: string
  let compromisoId: string

  beforeAll(async () => {
    carmen = await sesion('carmen@cota.test')
    const { data: user, error: eUser } = await carmen.auth.getUser()
    if (eUser) throw eUser
    carmenId = user.user.id

    // Otro perfil del seed (Diego): para probar que carmen no puede registrar un cambio a su nombre.
    const { data: otro, error: eOtro } = await admin.from('profiles').select('id').eq('iniciales', 'DL').single()
    if (eOtro) throw eOtro
    otroId = otro.id

    p = await proyectoDePrueba()
    const { data: accion, error: eAccion } = await admin.from('actions')
      .insert({ code: `T-AC-${Date.now()}-permisos`, project_id: p.id, titulo: 'Acción de prueba (permisos)', contramedida: 'C2' })
      .select('id').single()
    if (eAccion) throw eAccion
    actionId = accion.id

    const { data: actividad, error: eActividad } = await admin.from('actividades')
      .insert({ action_id: actionId, orden: 1, nombre: 'Actividad de prueba (permisos)' })
      .select('id').single()
    if (eActividad) throw eActividad
    actividadId = actividad.id

    const { data: reunion, error: eReunion } = await admin.from('reuniones')
      .insert({ project_id: p.id, fecha: '2026-06-20', tema: 'Reunión de prueba (permisos)' })
      .select('id').single()
    if (eReunion) throw eReunion
    reunionId = reunion.id

    // Filas en cambios_plan y compromisos también, para que la prueba de lectura cubra las 5 tablas.
    const { data: cambio, error: eCambio } = await admin.from('cambios_plan')
      .insert({
        action_id: actionId, actividad_id: actividadId,
        fin_anterior: '2026-06-20', fin_nuevo: '2026-06-25',
        motivo: 'Cambio de prueba (permisos, lectura)', autorizo: 'Prueba',
      })
      .select('id').single()
    if (eCambio) throw eCambio
    cambioId = cambio.id

    const { data: compromiso, error: eCompromiso } = await admin.from('compromisos')
      .insert({ reunion_id: reunionId, orden: 1, texto: 'Compromiso de prueba (permisos, lectura)' })
      .select('id').single()
    if (eCompromiso) throw eCompromiso
    compromisoId = compromiso.id

    // Fila en a3_pasos para el mismo proyecto, con el mismo propósito.
    const { error: ePaso } = await admin.from('a3_pasos').insert({ project_id: p.id, paso: 4 })
    if (ePaso) throw ePaso
  })

  afterAll(() => p.borrar())

  it('carmen sí ve las filas de las 5 tablas', async () => {
    const a3 = await carmen.from('a3_pasos').select('paso').eq('project_id', p.id).eq('paso', 4)
    expect(a3.error).toBeNull()
    expect(a3.data).toHaveLength(1)

    const act = await carmen.from('actividades').select('id').eq('id', actividadId)
    expect(act.error).toBeNull()
    expect(act.data).toHaveLength(1)

    const cam = await carmen.from('cambios_plan').select('id').eq('id', cambioId)
    expect(cam.error).toBeNull()
    expect(cam.data).toHaveLength(1)

    const reu = await carmen.from('reuniones').select('id').eq('id', reunionId)
    expect(reu.error).toBeNull()
    expect(reu.data).toHaveLength(1)

    const com = await carmen.from('compromisos').select('id').eq('id', compromisoId)
    expect(com.error).toBeNull()
    expect(com.data).toHaveLength(1)
  })

  it('carmen inserta, actualiza y borra en a3_pasos, actividades, reuniones y compromisos', async () => {
    const insPaso = await carmen.from('a3_pasos').insert({ project_id: p.id, paso: 2 }).select('paso')
    expect(insPaso.error).toBeNull()
    const updPaso = await carmen.from('a3_pasos').update({ estado: 'wip' })
      .eq('project_id', p.id).eq('paso', 2).select('estado')
    expect(updPaso.error).toBeNull()
    expect(updPaso.data).toEqual([{ estado: 'wip' }])
    const delPaso = await carmen.from('a3_pasos').delete().eq('project_id', p.id).eq('paso', 2).select('paso')
    expect(delPaso.error).toBeNull()
    expect(delPaso.data).toEqual([{ paso: 2 }])

    const insAct = await carmen.from('actividades')
      .insert({ action_id: actionId, orden: 2, nombre: 'Otra actividad' }).select('id').single()
    expect(insAct.error).toBeNull()
    const updAct = await carmen.from('actividades').update({ nombre: 'Renombrada' })
      .eq('id', insAct.data!.id).select('nombre')
    expect(updAct.error).toBeNull()
    expect(updAct.data).toEqual([{ nombre: 'Renombrada' }])
    const delAct = await carmen.from('actividades').delete().eq('id', insAct.data!.id).select('id')
    expect(delAct.error).toBeNull()
    expect(delAct.data).toHaveLength(1)

    const insReu = await carmen.from('reuniones')
      .insert({ project_id: p.id, fecha: '2026-06-21', tema: 'Otra reunión' }).select('id').single()
    expect(insReu.error).toBeNull()
    const updReu = await carmen.from('reuniones').update({ tema: 'Renombrada' })
      .eq('id', insReu.data!.id).select('tema')
    expect(updReu.error).toBeNull()
    expect(updReu.data).toEqual([{ tema: 'Renombrada' }])

    const insCom = await carmen.from('compromisos')
      .insert({ reunion_id: reunionId, orden: 2, texto: 'Otro compromiso' }).select('id').single()
    expect(insCom.error).toBeNull()
    const updCom = await carmen.from('compromisos').update({ hecho: true }).eq('id', insCom.data!.id).select('hecho')
    expect(updCom.error).toBeNull()
    expect(updCom.data).toEqual([{ hecho: true }])
    const delCom = await carmen.from('compromisos').delete().eq('id', insCom.data!.id).select('id')
    expect(delCom.error).toBeNull()
    expect(delCom.data).toHaveLength(1)

    const delReu = await carmen.from('reuniones').delete().eq('id', insReu.data!.id).select('id')
    expect(delReu.error).toBeNull()
    expect(delReu.data).toHaveLength(1)
  })

  it('carmen inserta en cambios_plan solo con su propio autor_id', async () => {
    const propio = await carmen.from('cambios_plan').insert({
      action_id: actionId, actividad_id: actividadId,
      fin_anterior: '2026-06-20', fin_nuevo: '2026-06-25',
      motivo: 'Prueba', autorizo: 'Prueba', autor_id: carmenId,
    }).select('id')
    expect(propio.error).toBeNull()
    expect(propio.data).toHaveLength(1)

    const otro = await carmen.from('cambios_plan').insert({
      action_id: actionId, actividad_id: actividadId,
      fin_anterior: '2026-06-20', fin_nuevo: '2026-06-26',
      motivo: 'Prueba', autorizo: 'Prueba', autor_id: otroId,
    })
    expect(otro.error?.code).toBe('42501')

    const sinAutor = await carmen.from('cambios_plan').insert({
      action_id: actionId, actividad_id: actividadId,
      fin_anterior: '2026-06-20', fin_nuevo: '2026-06-27',
      motivo: 'Prueba', autorizo: 'Prueba', autor_id: null,
    })
    expect(sinAutor.error?.code).toBe('42501')
  })
})

describe('cambios_plan es solo inserción', () => {
  it('un miembro no puede actualizar ni borrar', async () => {
    const carmen = await sesion('carmen@cota.test')
    const cero = '00000000-0000-0000-0000-000000000000'
    const u = await carmen.from('cambios_plan').update({ motivo: 'x' }).eq('id', cero)
    expect(u.error?.code).toBe('42501')
    const d = await carmen.from('cambios_plan').delete().eq('id', cero)
    expect(d.error?.code).toBe('42501')
  })
})

describe('integridad referencial de cambios_plan (spec §3.3)', () => {
  it('no se puede borrar una actividad con cambios registrados; borrar el proyecto sí, sin dejar huérfanos', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data: accion, error: eAccion } = await admin.from('actions')
        .insert({ code: `T-AC-${Date.now()}-fk`, project_id: p.id, titulo: 'Acción de prueba (FK)', contramedida: 'C3' })
        .select('id').single()
      if (eAccion) throw eAccion

      const { data: actividad, error: eActividad } = await admin.from('actividades')
        .insert({ action_id: accion.id, orden: 1, nombre: 'Actividad de prueba (FK)' })
        .select('id').single()
      if (eActividad) throw eActividad

      const { data: cambio, error: eCambio } = await admin.from('cambios_plan')
        .insert({
          action_id: accion.id, actividad_id: actividad.id,
          fin_anterior: '2026-06-20', fin_nuevo: '2026-06-25',
          motivo: 'Cambio de prueba (FK)', autorizo: 'Prueba',
        })
        .select('id').single()
      if (eCambio) throw eCambio

      const borrado = await admin.from('actividades').delete().eq('id', actividad.id)
      expect(borrado.error?.code).toBe('23503')

      await p.borrar()

      const { data: huerfano, error: eHuerfano } = await admin.from('cambios_plan').select('id').eq('id', cambio.id)
      if (eHuerfano) throw eHuerfano
      expect(huerfano).toEqual([])
    } finally {
      await p.borrar()
    }
  })
})

describe('a3_content siempre es un objeto (constraint projects_a3_content_objeto)', () => {
  it('un update a un arreglo falla con 23514 (check violation)', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await admin.from('projects').update({ a3_content: [] }).eq('id', p.id)
      expect(error?.code).toBe('23514')
    } finally {
      await p.borrar()
    }
  })
})
