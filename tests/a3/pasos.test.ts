import { describe, it, expect } from 'vitest'
import { PASOS, esEstadoPaso, esNumeroPaso, esPasoContenido, estadosDesdeFilas, parsearPaso, primerPasoPendiente } from '@/lib/a3/pasos'

const done = (...ns: number[]) => ns.map(paso => ({ paso, estado: 'done' }))

describe('pasos', () => {
  it('siete pasos en orden, con las etiquetas del prototipo y las claves de a3_content', () => {
    expect(PASOS.map(p => p.etiqueta)).toEqual(
      ['Contexto', 'Condición actual', 'Meta', 'Análisis', 'Contramedidas', 'Plan', 'Seguimiento'])
    // Las claves son contrato de persistencia (a3_guardar_paso y la semilla); n protege PASOS[paso - 1].
    expect(PASOS.map(p => [p.n, p.clave])).toEqual([
      [1, 'contexto'], [2, 'actual'], [3, 'meta'], [4, 'analisis'], [5, 'contramedidas'], [6, 'plan'], [7, 'seguimiento'],
    ])
  })
  it('parsearPaso acepta solo 1–7 exactos', () => {
    for (const s of ['1', '4', '7']) expect(parsearPaso(s)).toBe(Number(s))
    for (const s of ['0', '8', '04', '4a', '', ' 4', '1.0']) expect(parsearPaso(s)).toBeNull()
  })
  it('guardas de número de paso y de estado', () => {
    expect([1, 7, 0, 8, 2.5, '3', null].map(esNumeroPaso)).toEqual([true, true, false, false, false, false, false])
    expect(['todo', 'wip', 'done', 'raro', null].map(esEstadoPaso)).toEqual([true, true, true, false, false])
  })
  it('fila ausente = todo; se ignoran filas inválidas', () => {
    expect(estadosDesdeFilas([
      { paso: 2, estado: 'done' }, { paso: 5, estado: 'wip' }, { paso: 9, estado: 'done' }, { paso: 3, estado: 'raro' },
      { paso: 0, estado: 'done' }, { paso: 2.5, estado: 'done' },
    ])).toEqual({ 1: 'todo', 2: 'done', 3: 'todo', 4: 'todo', 5: 'wip', 6: 'todo', 7: 'todo' })
  })
  it('primer paso pendiente (un wip también lo es); con los 7 completos, el 1', () => {
    expect(primerPasoPendiente(estadosDesdeFilas(done(1, 2, 3, 4)))).toBe(5)
    expect(primerPasoPendiente(estadosDesdeFilas([...done(1, 2, 3, 5), { paso: 4, estado: 'wip' }]))).toBe(4)
    expect(primerPasoPendiente(estadosDesdeFilas([]))).toBe(1)
    expect(primerPasoPendiente(estadosDesdeFilas(done(1, 2, 3, 4, 5, 6, 7)))).toBe(1)
  })
  it('esPasoContenido: solo 1–5', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 0, 2.5, '1'].map(esPasoContenido)).toEqual([true, true, true, true, true, false, false, false, false, false])
  })
})
