import { describe, it, expect } from 'vitest'
import { PASOS, avanceDe, esPasoContenido, estadosDesdeFilas, parsearPaso, primerPasoPendiente } from '@/lib/a3/pasos'

const done = (...ns: number[]) => ns.map(paso => ({ paso, estado: 'done' }))

describe('pasos', () => {
  it('siete pasos en orden, con las etiquetas del prototipo', () => {
    expect(PASOS.map(p => p.etiqueta)).toEqual(
      ['Contexto', 'Condición actual', 'Meta', 'Análisis', 'Contramedidas', 'Plan', 'Seguimiento'])
  })
  it('parsearPaso acepta solo 1–7 exactos', () => {
    expect(parsearPaso('4')).toBe(4)
    for (const s of ['0', '8', '04', '4a', '', ' 4', '1.0']) expect(parsearPaso(s)).toBeNull()
  })
  it('fila ausente = todo; se ignoran filas inválidas', () => {
    expect(estadosDesdeFilas([
      { paso: 2, estado: 'done' }, { paso: 5, estado: 'wip' }, { paso: 9, estado: 'done' }, { paso: 3, estado: 'raro' },
    ])).toEqual({ 1: 'todo', 2: 'done', 3: 'todo', 4: 'todo', 5: 'wip', 6: 'todo', 7: 'todo' })
  })
  it('primer paso pendiente; con los 7 completos, el 1', () => {
    expect(primerPasoPendiente(estadosDesdeFilas(done(1, 2, 3, 4)))).toBe(5)
    expect(primerPasoPendiente(estadosDesdeFilas([]))).toBe(1)
    expect(primerPasoPendiente(estadosDesdeFilas(done(1, 2, 3, 4, 5, 6, 7)))).toBe(1)
  })
  it('avanceDe cuenta los done', () => {
    expect(avanceDe(estadosDesdeFilas([...done(1, 5), { paso: 2, estado: 'wip' }]))).toBe(2)
  })
  it('esPasoContenido: solo 1–5', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 0, 2.5].map(esPasoContenido)).toEqual([true, true, true, true, true, false, false, false, false])
  })
})
