import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, filaPaso, contenidoA3, accionesPlan, guardar, type DB } from './_a3'

let carmen: DB
beforeAll(async () => { carmen = await sesion('carmen@cota.test') })

const prop = (id: string, cm: string, alPlan: boolean) =>
  ({ id, nombre: `Propuesta ${id}`, resultado: '', dificultad: 'Baja', impacto: 'Alto', cm, alPlan })
const paso5 = (propuestas: ReturnType<typeof prop>[], titulos: Record<string, string> = {}) =>
  ({ titulos, propuestas, flujoFuturo: [] })

describe('a3_guardar_paso(5) sincroniza actions (spec §4.3)', () => {
  it('crea una acción por contramedida con alguna propuesta al plan', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data } = await guardar(carmen, p.id, 5,
        paso5([prop('P1', 'C1', true), prop('M1', 'C1', true), prop('T1', 'C2', false)], { C1: 'Trabajo estandarizado' }), 0)
      expect(data).toMatchObject({ resultado: 'ok', rev: 1 })
      const acc = await accionesPlan(p.id)
      expect(acc).toHaveLength(1)
      expect(acc[0]).toMatchObject({ contramedida: 'C1', titulo: 'Trabajo estandarizado', estado: 'todo' })
      expect(acc[0].code).toMatch(/^AC-\d+$/)
    } finally { await p.borrar() }
  })

  it('título por defecto, y renombrar desde el paso 5 renombra la acción', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C2', true)]), 0)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Contramedida C2')
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C2', true)], { C2: '  Poka-yoke  ' }), 1)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Poka-yoke')
    } finally { await p.borrar() }
  })

  it('retira la acción intacta cuando su contramedida se queda sin propuestas al plan', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('cambiar la contramedida de una propuesta mueve la acción', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C3', true)]), 1)
      expect((await accionesPlan(p.id)).map(a => a.contramedida)).toEqual(['C3'])
    } finally { await p.borrar() }
  })

  const TRABAJO: Record<string, (actionId: string) => Promise<void>> = {
    actividades: async id => {
      const { error } = await admin.from('actividades').insert({ action_id: id, orden: 1, nombre: 'Levantar criterios' })
      if (error) throw error
    },
    notas: async id => {
      const { error } = await admin.from('action_notes').insert({ action_id: id, texto: 'Avance' })
      if (error) throw error
    },
    cambios: async id => {
      const { error } = await admin.from('cambios_plan').insert({
        action_id: id, fin_anterior: '2026-06-20', fin_nuevo: '2026-06-27', motivo: 'Proveedor', autorizo: 'R. Andrade',
      })
      if (error) throw error
    },
    estado: async id => {
      const { error } = await admin.from('actions').update({ estado: 'doing' }).eq('id', id)
      if (error) throw error
    },
  }

  it.each(Object.keys(TRABAJO))('bloquea el retiro si la acción tiene %s, y no guarda nada', async clave => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const [accion] = await accionesPlan(p.id)
      await TRABAJO[clave](accion.id)

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(data).toMatchObject({
        resultado: 'bloqueado', contramedida: 'C1', motivo: 'C1 ya tiene trabajo; no se puede retirar del plan', rev: 1,
      })
      // El contenido que devuelve es el guardado (leído bajo el bloqueo), no el rechazado.
      const devuelto = (data as { contenido: { propuestas: { alPlan: boolean }[] } }).contenido
      expect(devuelto.propuestas[0].alPlan).toBe(true)
      expect(await accionesPlan(p.id)).toHaveLength(1)
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)
      const c = await contenidoA3(p.id) as { contramedidas: { propuestas: { alPlan: boolean }[] } }
      expect(c.contramedidas.propuestas[0].alPlan).toBe(true)
    } finally { await p.borrar() }
  })

  it('nunca toca acciones sin contramedida', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await admin.from('actions')
        .insert({ code: `T-AC-${Date.now()}`, project_id: p.id, titulo: 'Acción del Kanban', estado: 'todo' })
      if (error) throw error
      await guardar(carmen, p.id, 5, paso5([]), 0)
      const { count } = await admin.from('actions').select('*', { count: 'exact', head: true }).eq('project_id', p.id)
      expect(count).toBe(1)
    } finally { await p.borrar() }
  })

  it('el código nuevo salta los AC-n que ya existen', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const k = Number((await accionesPlan(p.id))[0].code.slice(3))
      const { error } = await admin.from('actions').insert([
        { code: `AC-${k + 1}`, project_id: p.id, titulo: 'Ocupa k+1', estado: 'todo' },
        { code: `AC-${k + 2}`, project_id: p.id, titulo: 'Ocupa k+2', estado: 'todo' },
      ])
      if (error) throw error
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P2', 'C2', true)]), 1)
      const c2 = (await accionesPlan(p.id)).find(a => a.contramedida === 'C2')!
      expect(Number(c2.code.slice(3))).toBeGreaterThanOrEqual(k + 3)
    } finally { await p.borrar() }
  })
})
