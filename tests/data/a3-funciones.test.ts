import { describe, it, expect, beforeAll } from 'vitest'
import { admin, anonimo, sesion, proyectoDePrueba, filaPaso, contenidoA3, guardar, marcar, type DB } from './_a3'

let carmen: DB
let ajeno: DB
beforeAll(async () => {
  carmen = await sesion('carmen@cota.test')
  ajeno = await sesion('ajeno@cota.test')
})

describe('a3_guardar_paso (spec §4.2)', () => {
  it('primer guardado: rev 1, todo → wip, y escribe solo su clave', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data, error } = await guardar(carmen, p.id, 1, { descripcion: 'hola' }, 0)
      expect(error).toBeNull()
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'wip' })
      expect(await contenidoA3(p.id)).toEqual({ contexto: { descripcion: 'hola' } })
      expect(await filaPaso(p.id, 1)).toMatchObject({ estado: 'wip', rev: 1 })
    } finally { await p.borrar() }
  })

  it('guardar el paso 3 no toca el 1', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 1, { descripcion: 'uno' }, 0)
      const { data } = await guardar(carmen, p.id, 3, { objetivo: 'meta' }, 0)
      expect(data).toMatchObject({ resultado: 'ok', rev: 1 })
      expect(await contenidoA3(p.id)).toEqual({ contexto: { descripcion: 'uno' }, meta: { objetivo: 'meta' } })
    } finally { await p.borrar() }
  })

  it('sin contenido guarda pero no pasa a wip', async () => {
    const p = await proyectoDePrueba()
    try {
      const { data } = await guardar(carmen, p.id, 2, { metricas: [], flujo: [] }, 0, crypto.randomUUID(), false)
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'todo' })
    } finally { await p.borrar() }
  })

  it('rev atrasado: conflicto con el contenido actual, sin escribir', async () => {
    const p = await proyectoDePrueba()
    try {
      await guardar(carmen, p.id, 1, { descripcion: 'primero' }, 0)
      const { data } = await guardar(carmen, p.id, 1, { descripcion: 'atrasado' }, 0)
      expect(data).toEqual({ resultado: 'conflicto', rev: 1, contenido: { descripcion: 'primero' } })
      expect(await contenidoA3(p.id)).toEqual({ contexto: { descripcion: 'primero' } })
    } finally { await p.borrar() }
  })

  it('reintento del mismo guardado: ok con el rev actual y sin volver a escribir', async () => {
    const p = await proyectoDePrueba()
    try {
      const id = crypto.randomUUID()
      await guardar(carmen, p.id, 2, { metricas: [] }, 0, id)
      const { data } = await guardar(carmen, p.id, 2, { metricas: [] }, 0, id)
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'wip' })
      expect((await filaPaso(p.id, 2))?.rev).toBe(1)
    } finally { await p.borrar() }
  })

  it('un paso completo sigue completo al editarlo (decisión 6)', async () => {
    const p = await proyectoDePrueba()
    try {
      await marcar(carmen, p.id, 1, true)
      const { data } = await guardar(carmen, p.id, 1, { descripcion: 'retoque' }, 0)
      expect(data).toEqual({ resultado: 'ok', rev: 1, estado: 'done' })
    } finally { await p.borrar() }
  })

  it('un paso sin jsonb (6) es un error 22023', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await guardar(carmen, p.id, 6, {}, 0)
      expect(error?.code).toBe('22023')
    } finally { await p.borrar() }
  })

  it('un no-miembro no encuentra el proyecto (P0002) y no escribe', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await guardar(ajeno, p.id, 1, { descripcion: 'intruso' }, 0)
      expect(error?.code).toBe('P0002')
      expect(await contenidoA3(p.id)).toEqual({})
    } finally { await p.borrar() }
  })
})

describe('a3_tocar_paso', () => {
  it('todo → wip, idempotente, y no degrada un done', async () => {
    const p = await proyectoDePrueba()
    try {
      const r1 = await carmen.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 6 })
      expect(r1.data).toBe('wip')
      const r2 = await carmen.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 6 })
      expect(r2.data).toBe('wip')
      await marcar(carmen, p.id, 7, true)
      const r3 = await carmen.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 7 })
      expect(r3.data).toBe('done')
    } finally { await p.borrar() }
  })

  it('un no-miembro recibe P0002', async () => {
    const p = await proyectoDePrueba()
    try {
      const { error } = await ajeno.rpc('a3_tocar_paso', { p_project_id: p.id, p_paso: 6 })
      expect(error?.code).toBe('P0002')
    } finally { await p.borrar() }
  })
})

describe('a3_marcar_paso (spec §4.6)', () => {
  it('marca, recalcula avance_pasos y reabre', async () => {
    const p = await proyectoDePrueba()
    try {
      expect((await marcar(carmen, p.id, 2, true)).data).toEqual({ estado: 'done', avance_pasos: 1 })
      expect((await marcar(carmen, p.id, 5, true)).data).toEqual({ estado: 'done', avance_pasos: 2 })
      expect((await marcar(carmen, p.id, 2, false)).data).toEqual({ estado: 'wip', avance_pasos: 1 })
      const { data } = await admin.from('projects').select('avance_pasos').eq('id', p.id).single()
      expect(data?.avance_pasos).toBe(1)
    } finally { await p.borrar() }
  })

  it('un no-miembro recibe P0002 y anon no tiene EXECUTE', async () => {
    const p = await proyectoDePrueba()
    try {
      expect((await marcar(ajeno, p.id, 1, true)).error?.code).toBe('P0002')
      expect((await marcar(anonimo(), p.id, 1, true)).error?.code).toBe('42501')
      const { data } = await admin.from('projects').select('avance_pasos').eq('id', p.id).single()
      expect(data?.avance_pasos).toBe(0)
    } finally { await p.borrar() }
  })
})
