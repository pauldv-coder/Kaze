import { describe, it, expect, beforeAll } from 'vitest'
import { admin, sesion, proyectoDePrueba, filaPaso, contenidoA3, accionesPlan, guardar, marcar, type DB } from './_a3'
import type { Json } from '@/lib/database.types'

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

  it('bloqueo por C2 con trabajo no retira C1 intacta (atomicidad)', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P2', 'C2', true)]), 0)
      const antes = await accionesPlan(p.id)
      const c2 = antes.find(a => a.contramedida === 'C2')!
      await admin.from('actions').update({ estado: 'doing' }).eq('id', c2.id)

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false), prop('P2', 'C2', false)]), 1)
      expect(data).toMatchObject({ resultado: 'bloqueado', contramedida: 'C2', rev: 1 })

      // Nada se retiró: mismos ids que antes del intento (ni C1 ni C2 se tocaron).
      const despues = await accionesPlan(p.id)
      expect(despues.map(a => a.id).sort()).toEqual(antes.map(a => a.id).sort())
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)
    } finally { await p.borrar() }
  })

  it('con dos contramedidas bloqueadas, nombra la primera en orden', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P3', 'C3', true)]), 0)
      for (const a of await accionesPlan(p.id)) {
        await admin.from('actions').update({ estado: 'doing' }).eq('id', a.id)
      }
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false), prop('P3', 'C3', false)]), 1)
      expect(data).toMatchObject({ resultado: 'bloqueado', contramedida: 'C1', rev: 1 })
    } finally { await p.borrar() }
  })

  it('con el paso 6 done (línea base) bloquea el retiro aunque la acción esté intacta, y lo permite al reabrirlo', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      await marcar(carmen, p.id, 6, true)

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(data).toMatchObject({
        resultado: 'bloqueado', contramedida: 'C1',
        motivo: 'El plan está completo (línea base): reabre el Paso 6 para retirar C1.',
        rev: 1,
      })
      // El contenido que devuelve es el guardado (la propuesta sigue al plan), no el rechazado.
      const devuelto = (data as { contenido: { propuestas: { alPlan: boolean }[] } }).contenido
      expect(devuelto.propuestas[0].alPlan).toBe(true)
      expect(await accionesPlan(p.id)).toHaveLength(1)
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)

      // Al reabrir el paso 6, el mismo guardado sí retira la acción.
      await marcar(carmen, p.id, 6, false)
      const { data: data2 } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(data2).toMatchObject({ resultado: 'ok', rev: 2 })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it.each([
    ['vacío', ''],
    ['solo espacios', '   '],
    ['solo tabuladores y saltos', '\t\n\r'],
    ['solo NBSP', '  '],
  ])('título %s cae al valor por defecto', async (_nombre, titulo) => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: titulo }), 0)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Contramedida C1')
    } finally { await p.borrar() }
  })

  it('recorta NBSP en los bordes del título', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: ' Poka-yoke ' }), 0)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Poka-yoke')
    } finally { await p.borrar() }
  })

  it('con rev atrasado devuelve conflicto aunque el cambio se bloquearía', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const [accion] = await accionesPlan(p.id)
      await admin.from('actions').update({ estado: 'doing' }).eq('id', accion.id)
      // Otro guardado (guardado_id distinto) avanza rev a 2 mientras tanto.
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: 'Renombrada' }), 1)

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 0)
      expect(data).toMatchObject({ resultado: 'conflicto', rev: 2 })
    } finally { await p.borrar() }
  })

  it('reintento con el mismo guardado_id no vuelve a sincronizar tras borrar la acción a mano', async () => {
    const p = await proyectoDePrueba()
    try {
      const id = crypto.randomUUID()
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0, id)
      const [accion] = await accionesPlan(p.id)
      const { error } = await admin.from('actions').delete().eq('id', accion.id)
      if (error) throw error

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0, id)
      expect(data).toMatchObject({ resultado: 'ok', rev: 1 })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('una acción sin contramedida no se toca ni se reclama al sincronizar C1', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data: kanban, error } = await admin.from('actions')
        .insert({ code: `T-AC-${Date.now()}`, project_id: p.id, titulo: 'Acción del Kanban', estado: 'todo' })
        .select('id, titulo, contramedida').single()
      if (error) throw error

      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      expect((await accionesPlan(p.id)).map(a => a.contramedida)).toEqual(['C1'])

      const { data: kanbanDespues, error: e2 } = await admin.from('actions')
        .select('id, titulo, contramedida').eq('id', kanban.id).single()
      if (e2) throw e2
      expect(kanbanDespues).toMatchObject({ titulo: 'Acción del Kanban', contramedida: null })
    } finally { await p.borrar() }
  })

  it.each([
    ['objeto vacío', {}],
    ['objeto con clave', { a: 1 }],
    ['null', null],
  ])('propuestas como %s no crea acciones ni falla', async (_nombre, propuestas) => {
    const p = await proyectoDePrueba()
    try {
      const contenido: Json = { titulos: {}, propuestas, flujoFuturo: [] }
      const { data, error } = await guardar(carmen, p.id, 5, contenido, 0)
      expect(error).toBeNull()
      expect(data).toMatchObject({ resultado: 'ok' })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('alPlan como string o number, y una cm desconocida, se ignoran sin error', async () => {
    const p = await proyectoDePrueba()
    try {
      const propuestas = [
        { id: 'P1', nombre: 'Propuesta P1', resultado: '', dificultad: 'Baja', impacto: 'Alto', cm: 'C1', alPlan: 'true' },
        { id: 'P2', nombre: 'Propuesta P2', resultado: '', dificultad: 'Baja', impacto: 'Alto', cm: 'C2', alPlan: 1 },
        { id: 'P3', nombre: 'Propuesta P3', resultado: '', dificultad: 'Baja', impacto: 'Alto', cm: 'C9', alPlan: true },
      ]
      const contenido: Json = { titulos: {}, propuestas, flujoFuturo: [] }
      const { data, error } = await guardar(carmen, p.id, 5, contenido, 0)
      expect(error).toBeNull()
      expect(data).toMatchObject({ resultado: 'ok' })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })
})
