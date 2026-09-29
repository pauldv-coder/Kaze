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
      // upsert que ignora duplicados: la secuencia es global, así que k+1 o k+2 pueden ser AC-n fijos del
      // seed (AC-39, AC-41…). Ocupados igual cumplen la precondición; los propios caen con la cascada.
      const { error } = await admin.from('actions').upsert([
        { code: `AC-${k + 1}`, project_id: p.id, titulo: 'Ocupa k+1', estado: 'todo' },
        { code: `AC-${k + 2}`, project_id: p.id, titulo: 'Ocupa k+2', estado: 'todo' },
      ], { onConflict: 'code', ignoreDuplicates: true })
      if (error) throw error
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P2', 'C2', true)]), 1)
      expect(data).toMatchObject({ resultado: 'ok' })
      const c2 = (await accionesPlan(p.id)).find(a => a.contramedida === 'C2')!
      expect(Number(c2.code.slice(3))).toBeGreaterThanOrEqual(k + 3)
    } finally { await p.borrar() }
  })

  it('bloqueo por C2 con trabajo no retira C1 intacta, y tampoco aplica renombres ni altas nuevas (atomicidad)', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P2', 'C2', true), prop('P4', 'C4', true)]), 0)
      const antes = await accionesPlan(p.id)
      const c2 = antes.find(a => a.contramedida === 'C2')!
      await TRABAJO.estado(c2.id)
      const contenidoAntes = await contenidoA3(p.id)

      // El guardado bloqueado intenta retirar C1 y C2, renombrar C1 (que sale del plan, así que el bucle de
      // renombrado ni la mira) y C4 (que SÍ se queda deseada, así que sin atomicidad sí se renombraría), y
      // además dar de alta C3: nada de eso debe aplicarse (todo o nada).
      const { data } = await guardar(carmen, p.id, 5,
        paso5([prop('P1', 'C1', false), prop('P2', 'C2', false), prop('P3', 'C3', true), prop('P4', 'C4', true)],
          { C1: 'Renombrada', C4: 'Renombrada' }), 1)
      expect(data).toMatchObject({ resultado: 'bloqueado', contramedida: 'C2', rev: 1 })

      // Nada se retiró, nada se renombró (ni C1 ni C4) y no apareció C3: mismos ids y mismos títulos que
      // antes del intento.
      const despues = await accionesPlan(p.id)
      expect(despues.map(a => a.id).sort()).toEqual(antes.map(a => a.id).sort())
      expect(despues.find(a => a.contramedida === 'C1')?.titulo).toBe('Contramedida C1')
      expect(despues.find(a => a.contramedida === 'C4')?.titulo).toBe('Contramedida C4')
      expect(despues.some(a => a.contramedida === 'C3')).toBe(false)
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)
      expect(await contenidoA3(p.id)).toEqual(contenidoAntes)
    } finally { await p.borrar() }
  })

  it('con dos contramedidas bloqueadas, nombra la primera en orden', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true), prop('P3', 'C3', true)]), 0)
      for (const a of await accionesPlan(p.id)) {
        await TRABAJO.estado(a.id)
      }
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false), prop('P3', 'C3', false)]), 1)
      expect(data).toMatchObject({ resultado: 'bloqueado', contramedida: 'C1', rev: 1 })
    } finally { await p.borrar() }
  })

  it('con el paso 6 done (línea base) bloquea el retiro aunque la acción esté intacta, y lo permite al reabrirlo', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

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
      expect((await marcar(carmen, p.id, 6, false)).error).toBeNull()
      const { data: data2 } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(data2).toMatchObject({ resultado: 'ok', rev: 2 })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con el paso 6 done, el motivo es el de línea base aunque la acción también tenga trabajo', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const [accion] = await accionesPlan(p.id)
      await TRABAJO.estado(accion.id)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      // Si el bloqueo de "línea base" y el de "ya tiene trabajo" se intercambiaran, este motivo cambiaría.
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false)]), 1)
      expect(data).toMatchObject({
        resultado: 'bloqueado', contramedida: 'C1',
        motivo: 'El plan está completo (línea base): reabre el Paso 6 para retirar C1.',
      })
    } finally { await p.borrar() }
  })

  it('con el paso 6 done, un guardado que solo renombra una contramedida que se queda funciona normal', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: 'Nuevo título' }), 1)
      expect(data).toMatchObject({ resultado: 'ok', rev: 2 })
      expect((await accionesPlan(p.id))[0].titulo).toBe('Nuevo título')
    } finally { await p.borrar() }
  })

  it.each([
    ['vacío', ''],
    ['solo espacios', '   '],
    ['solo tabuladores y saltos', '\t\n\r'],
    ['solo NBSP', '\u00a0\u00a0'],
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
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: '\u00a0Poka-yoke\u00a0' }), 0)
      expect((await accionesPlan(p.id))[0].titulo).toBe('Poka-yoke')
    } finally { await p.borrar() }
  })

  it.each([
    ['un número', { C1: 5 }],
    ['un objeto', { C1: { a: 1 } }],
  ])('un título que no sea texto (%s) cae al valor por defecto', async (_nombre, titulos) => {
    const p = await proyectoDePrueba()
    try {
      const contenido: Json = { titulos, propuestas: [prop('P1', 'C1', true)], flujoFuturo: [] }
      const { data, error } = await guardar(carmen, p.id, 5, contenido, 0)
      expect(error).toBeNull()
      expect(data).toMatchObject({ resultado: 'ok' })
      expect((await accionesPlan(p.id))[0].titulo).toBe('Contramedida C1')
    } finally { await p.borrar() }
  })

  it('el recorte no quita EM SPACE (U+2003): no es parte del límite', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: '\u2003Andon' }), 0)
      expect((await accionesPlan(p.id))[0].titulo).toBe('\u2003Andon')
    } finally { await p.borrar() }
  })

  it('con rev atrasado devuelve conflicto aunque el cambio se bloquearía', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)]), 0)
      const [accion] = await accionesPlan(p.id)
      await TRABAJO.estado(accion.id)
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

  const alPlan = (cm: string) => paso5([prop('P1', cm, true)])
  const cambiosDe = async (projectId: string) => {
    const { data, error } = await admin.from('cambios_plan')
      .select('tipo, fin_anterior, fin_nuevo, motivo, autorizo, autor_id, action_id')
      .in('action_id', (await accionesPlan(projectId)).map(a => a.id))
    if (error) throw error
    return data
  }

  it('con línea base, agregar una contramedida sin motivo: falta_motivo y no crea nada', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      const { data } = await guardar(carmen, p.id, 5, alPlan('C2'), 1)
      expect(data).toMatchObject({ resultado: 'falta_motivo', contramedidas: ['C2'], rev: 1 })
      // Devuelve el contenido guardado (leído bajo el bloqueo), no el rechazado.
      expect((data as { contenido: { propuestas: unknown[] } }).contenido.propuestas).toEqual([])
      expect(await accionesPlan(p.id)).toEqual([])
      expect((await filaPaso(p.id, 5))?.rev).toBe(1)

      // Con un motivo pero sin quién autorizó (o al revés, o en blanco) sigue faltando.
      for (const j of [{ motivo: 'Riesgo nuevo' }, { autorizo: 'R. Andrade' }, { motivo: ' ', autorizo: 'R. Andrade' }]) {
        const r = await guardar(carmen, p.id, 5, alPlan('C2'), 1, crypto.randomUUID(), true, j)
        expect(r.data).toMatchObject({ resultado: 'falta_motivo' })
      }
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base y motivo: crea la acción y la registra como alta', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      const { data } = await guardar(carmen, p.id, 5, alPlan('C2'), 1, crypto.randomUUID(), true,
        { motivo: '  Riesgo nuevo\n', autorizo: '\tR. Andrade ' })
      expect(data).toMatchObject({ resultado: 'ok', rev: 2 })
      const [accion] = await accionesPlan(p.id)
      expect(accion).toMatchObject({ contramedida: 'C2', titulo: 'Contramedida C2' })

      const { data: yo } = await carmen.auth.getUser()
      expect(await cambiosDe(p.id)).toEqual([{
        tipo: 'alta', fin_anterior: null, fin_nuevo: null, motivo: 'Riesgo nuevo', autorizo: 'R. Andrade',
        autor_id: yo.user?.id, action_id: accion.id,
      }])
    } finally { await p.borrar() }
  })

  it('el alta con línea base se puede deshacer reabriendo el paso 6', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()
      await guardar(carmen, p.id, 5, alPlan('C2'), 1, crypto.randomUUID(), true,
        { motivo: 'Riesgo nuevo', autorizo: 'R. Andrade' })
      expect(await accionesPlan(p.id)).toHaveLength(1)

      // La fila 'alta' que acaba de nacer NO es trabajo: reabriendo el paso 6 se puede desmarcar.
      expect((await marcar(carmen, p.id, 6, false)).error).toBeNull()
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C2', false)]), 2)
      expect(data).toMatchObject({ resultado: 'ok' })
      expect(await accionesPlan(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, varias altas a la vez: una fila por acción', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, paso5([]), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()
      const dos = paso5([prop('P4', 'C4', true), prop('P2', 'C2', true)])

      const { data: sinMotivo } = await guardar(carmen, p.id, 5, dos, 1)
      expect(sinMotivo).toMatchObject({ resultado: 'falta_motivo', contramedidas: ['C2', 'C4'] })

      await guardar(carmen, p.id, 5, dos, 1, crypto.randomUUID(), true,
        { motivo: 'Dos frentes', autorizo: 'R. Andrade' })
      const acciones = await accionesPlan(p.id)
      expect(acciones.map(a => a.contramedida)).toEqual(['C2', 'C4'])
      const cambios = await cambiosDe(p.id)
      expect(cambios).toHaveLength(2)
      expect(cambios.map(c => c.action_id).sort()).toEqual(acciones.map(a => a.id).sort())
    } finally { await p.borrar() }
  })

  it('sin línea base no se registra el alta, aunque venga con motivo', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data } = await guardar(carmen, p.id, 5, alPlan('C1'), 0, crypto.randomUUID(), true,
        { motivo: 'Riesgo nuevo', autorizo: 'R. Andrade' })
      expect(data).toMatchObject({ resultado: 'ok' })
      expect(await accionesPlan(p.id)).toHaveLength(1)
      expect(await cambiosDe(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, un guardado que no agrega contramedidas no pide motivo', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, alPlan('C1'), 0)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      // Solo renombra la que ya está en el plan.
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', true)], { C1: 'Otro título' }), 1)
      expect(data).toMatchObject({ resultado: 'ok', rev: 2 })
      expect((await accionesPlan(p.id))[0].titulo).toBe('Otro título')
      expect(await cambiosDe(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('con línea base, un retiro bloqueado gana sobre el alta: no se crea ni se registra nada', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, alPlan('C1'), 0)
      const [c1] = await accionesPlan(p.id)
      await TRABAJO.estado(c1.id)
      expect((await marcar(carmen, p.id, 6, true)).error).toBeNull()

      // Quita C1 (con trabajo) y mete C3 a la vez, con justificación.
      const { data } = await guardar(carmen, p.id, 5, paso5([prop('P1', 'C1', false), prop('P3', 'C3', true)]), 1,
        crypto.randomUUID(), true, { motivo: 'Cambio de enfoque', autorizo: 'R. Andrade' })
      // Con línea base gana el bloqueo de línea base, no la guardia de trabajo: lo dice el motivo.
      expect(data).toMatchObject({
        resultado: 'bloqueado', contramedida: 'C1', motivo: expect.stringContaining('línea base'),
      })
      expect((await accionesPlan(p.id)).map(a => a.contramedida)).toEqual(['C1'])
      expect(await cambiosDe(p.id)).toEqual([])
    } finally { await p.borrar() }
  })

  it('la forma de cambios_plan: alta sin fechas, fecha con las dos', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 5, alPlan('C1'), 0)
      const [accion] = await accionesPlan(p.id)
      const base = { action_id: accion.id, motivo: 'M', autorizo: 'A' }
      const { data: act, error } = await admin.from('actividades')
        .insert({ action_id: accion.id, orden: 1, nombre: 'Una actividad' }).select('id').single()
      if (error) throw error
      const malas = [
        { ...base, tipo: 'alta', fin_anterior: '2026-06-20', fin_nuevo: '2026-06-27' },
        { ...base, tipo: 'alta', fin_nuevo: '2026-06-27' },   // una sola fecha
        { ...base, tipo: 'alta', actividad_id: act.id },      // un alta es de la acción
        { ...base, tipo: 'fecha' },
        { ...base, tipo: 'fecha', fin_nuevo: '2026-06-27' },  // una sola fecha
        { ...base, tipo: 'raro' },
      ]
      for (const fila of malas) {
        const { error } = await admin.from('cambios_plan').insert(fila)
        expect(error).not.toBeNull()
      }
    } finally { await p.borrar() }
  })
})
