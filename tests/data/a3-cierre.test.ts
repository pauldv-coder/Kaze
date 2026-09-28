import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, type DB } from './_a3'

let carmen: DB
let ajeno: DB
beforeAll(async () => {
  carmen = await sesion('carmen@cota.test')
  ajeno = await sesion('ajeno@cota.test')
})

let k = 0
// Una acción por contramedida y proyecto (unique): para una segunda acción, otra cm o null.
async function accion(projectId: string, vence: string | null, contramedida: string | null = 'C1') {
  const { data, error } = await admin.from('actions').insert({
    code: `T-AC-${Date.now()}-${++k}`, project_id: projectId, titulo: 'Acción', estado: 'todo',
    contramedida, vence,
  }).select('id').single()
  if (error) throw error
  return data.id
}
async function lineaBase(projectId: string) {
  const { error } = await admin.from('a3_pasos').upsert({ project_id: projectId, paso: 6, estado: 'done' })
  if (error) throw error
}
async function venceDe(actionId: string) {
  const { data, error } = await admin.from('actions').select('vence').eq('id', actionId).single()
  if (error) throw error
  return data.vence
}
async function finDe(actividadId: string) {
  const { data, error } = await admin.from('actividades').select('fin').eq('id', actividadId).single()
  if (error) throw error
  return data.fin
}
// Los helpers lanzan si la lectura falla: un error no puede pasar por «no hay cambios».
async function cambios(actionId: string) {
  const { data, error } = await admin.from('cambios_plan').select('*').eq('action_id', actionId)
    .order('created_at').order('id')
  if (error) throw error
  return data
}
const cerrar = (db: DB, args: { p_action_id: string; p_fin?: string; p_actividad_id?: string; p_motivo?: string; p_autorizo?: string }) =>
  db.rpc('plan_cambiar_cierre', args)

describe('plan_cambiar_cierre (spec §4.5)', () => {
  it('sin línea base: cambia la fecha sin registro', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-30', registrado: false, anterior: '2026-06-20' })
      expect(await venceDe(a)).toBe('2026-06-30')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('la primera fecha nunca cuenta como cambio, aun con línea base', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, null)
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-30', registrado: false, anterior: null })
      expect(await venceDe(a)).toBe('2026-06-30')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('la primera fecha de una actividad tampoco, aunque su acción ya tenga cierre', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-07-01')
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: a, orden: 1, nombre: 'Sin fecha aún' }).select('id').single()
      if (error) throw error
      const { data } = await cerrar(carmen, { p_action_id: a, p_actividad_id: act.id, p_fin: '2026-06-18' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-18', registrado: false, anterior: null })
      expect(await finDe(act.id)).toBe('2026-06-18')
      expect(await venceDe(a)).toBe('2026-07-01')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, sin motivo o sin quién autorizó (tras el recorte): falta_motivo y no cambia nada', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const faltan: { p_motivo?: string; p_autorizo?: string }[] = [
        { p_motivo: 'Proveedor', p_autorizo: '  ' },
        { p_motivo: '\t \n', p_autorizo: 'R. Andrade' },
        { p_motivo: 'Proveedor', p_autorizo: '\u00a0' },
        {},
      ]
      for (const f of faltan) {
        const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30', ...f })
        expect(data).toEqual({ resultado: 'falta_motivo', fin: '2026-06-20' })
      }
      expect(await venceDe(a)).toBe('2026-06-20')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base y motivo: cambia y registra recortado, con el autor', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-30', p_motivo: ' Proveedor tarde \n', p_autorizo: '\tR. Andrade\u00a0' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-30', registrado: true, anterior: '2026-06-20' })
      const [c] = await cambios(a)
      const { data: yo } = await carmen.auth.getUser()
      expect(c).toMatchObject({
        fin_anterior: '2026-06-20', fin_nuevo: '2026-06-30', motivo: 'Proveedor tarde', autorizo: 'R. Andrade',
        actividad_id: null, autor_id: yo.user?.id,
      })
    } finally { await p.borrar() }
  })

  it('con línea base, vaciar una fecha existente: fecha_requerida', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a })
      expect(data).toEqual({ resultado: 'fecha_requerida', fin: '2026-06-20' })
      expect(await venceDe(a)).toBe('2026-06-20')
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('funciona igual para actividades', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-07-01')
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: a, orden: 1, nombre: 'Redactar checklist', fin: '2026-06-16' }).select('id').single()
      if (error) throw error
      const { data } = await cerrar(carmen, { p_action_id: a, p_actividad_id: act.id, p_fin: '2026-06-18', p_motivo: 'Vacaciones', p_autorizo: 'C. Vidal' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-18', registrado: true, anterior: '2026-06-16' })
      expect(await finDe(act.id)).toBe('2026-06-18')
      expect(await venceDe(a)).toBe('2026-07-01')
      expect((await cambios(a))[0]).toMatchObject({ actividad_id: act.id, fin_anterior: '2026-06-16' })
    } finally { await p.borrar() }
  })

  it('con línea base, la misma fecha no es un cambio: ok sin registro', async () => {
    const p = await proyectoDePrueba()
    try {
      await lineaBase(p.id)
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a, p_fin: '2026-06-20' })
      expect(data).toEqual({ resultado: 'ok', fin: '2026-06-20', registrado: false, anterior: '2026-06-20' })
      expect(await cambios(a)).toEqual([])
    } finally { await p.borrar() }
  })

  it('sin línea base, vaciar la fecha la deja en null', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await accion(p.id, '2026-06-20')
      const { data } = await cerrar(carmen, { p_action_id: a })
      expect(data).toEqual({ resultado: 'ok', fin: null, registrado: false, anterior: '2026-06-20' })
      expect(await venceDe(a)).toBeNull()
    } finally { await p.borrar() }
  })

  it('acción inexistente, o actividad de otra acción: KZ001 y nada cambia', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error: e1 } = await cerrar(carmen, { p_action_id: crypto.randomUUID(), p_fin: '2026-06-30' })
      expect(e1?.code).toBe('KZ001')
      const a = await accion(p.id, '2026-06-20')
      const b = await accion(p.id, '2026-06-25', 'C2')
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: b, orden: 1, nombre: 'De otra acción', fin: '2026-06-16' }).select('id').single()
      if (error) throw error
      const { error: e2 } = await cerrar(carmen, { p_action_id: a, p_actividad_id: act.id, p_fin: '2026-06-18' })
      expect(e2?.code).toBe('KZ001')
      expect(await finDe(act.id)).toBe('2026-06-16')
      expect(await venceDe(a)).toBe('2026-06-20')
    } finally { await p.borrar() }
  })

  it('un no-miembro no ve la acción: KZ001, y no cambia nada', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await accion(p.id, '2026-06-20')
      const { error } = await cerrar(ajeno, { p_action_id: a, p_fin: '2026-06-30' })
      expect(error?.code).toBe('KZ001')
      expect(await venceDe(a)).toBe('2026-06-20')
    } finally { await p.borrar() }
  })
})
