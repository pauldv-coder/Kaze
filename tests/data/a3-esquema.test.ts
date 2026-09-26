import { describe, it, expect, beforeAll } from 'vitest'
import { admin, anonimo, sesion, proyectoDePrueba, type DB } from './_a3'

const TABLAS = ['a3_pasos', 'actividades', 'cambios_plan', 'reuniones', 'compromisos'] as const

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
      const { data } = await admin.from('a3_pasos').select('paso, estado').eq('project_id', p.id).order('paso')
      expect(data).toEqual([
        { paso: 1, estado: 'done' }, { paso: 2, estado: 'done' }, { paso: 3, estado: 'done' },
      ])
      await admin.from('a3_pasos').update({ estado: 'wip' }).eq('project_id', p.id).eq('paso', 3)
      const r2 = await admin.rpc('a3_rellenar_desde_avance')
      expect(r2.error).toBeNull()
      const { data: d3 } = await admin.from('a3_pasos').select('estado').eq('project_id', p.id).eq('paso', 3).single()
      expect(d3?.estado).toBe('wip')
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
  beforeAll(async () => { ajeno = await sesion('ajeno@cota.test') })

  it.each(TABLAS)('un no-miembro no lee %s', async t => {
    const { data, error } = await ajeno.from(t).select('*')
    expect(error).toBeNull()
    expect(data).toEqual([])
  })

  it('un no-miembro no escribe', async () => {
    const p = await proyectoDePrueba()
    try {
      const a = await ajeno.from('a3_pasos').insert({ project_id: p.id, paso: 1 })
      expect(a.error?.code).toBe('42501')
      const r = await ajeno.from('reuniones').insert({ project_id: p.id, fecha: '2026-06-20', tema: 'Intrusa' })
      expect(r.error?.code).toBe('42501')
    } finally {
      await p.borrar()
    }
  })

  it('anon no llega al esquema', async () => {
    const { error } = await anonimo().from('a3_pasos').select('*')
    // Verificado en T9 de la migración: anon recibe «permission denied for schema kaze».
    expect(error?.code).toBe('42501')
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
