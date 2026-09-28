import { describe, it, expect } from 'vitest'
import { claveNueva, estadoVsmVacio, herramientaNueva, normalizarAnalisis } from '@/lib/a3/normalizar-analisis'
import { CATEGORIAS_6M } from '@/lib/a3/catalogo'
import type { Herramienta } from '@/lib/a3/tipos'

const una = (h: unknown): Herramienta => normalizarAnalisis({ herramientas: [h] }).herramientas[0]

describe('normalizarAnalisis', () => {
  it('descarta herramientas desconocidas y corta en 12', () => {
    const raw = { herramientas: [{ toolId: 'nada' }, ...Array.from({ length: 14 }, (_, i) => ({ clave: `k${i}`, toolId: 'kanban' }))] }
    const r = normalizarAnalisis(raw)
    expect(r.herramientas).toHaveLength(12)
    expect(r.herramientas[0]).toMatchObject({ clave: 'k0', toolId: 'kanban' })
    expect(normalizarAnalisis('basura')).toEqual({ herramientas: [] })
  })
  it('claves únicas: repetidas o vacías pasan a hN', () => {
    const r = normalizarAnalisis({ herramientas: [{ clave: 'a', toolId: 'pareto' }, { clave: 'a', toolId: 'vsm' }, { toolId: 'kanban' }] })
    expect(r.herramientas.map(h => h.clave)).toEqual(['a', 'h1', 'h2'])
  })
  it('5 porqués: hasta 5, nunca vacío', () => {
    expect(una({ clave: 'w', toolId: 'cincoporques', datos: { problema: 'P', porques: ['a', 'b', 'c', 'd', 'e', 'f'], causaRaiz: 'R' } }).datos)
      .toEqual({ problema: 'P', porques: ['a', 'b', 'c', 'd', 'e'], causaRaiz: 'R' })
    expect(una({ clave: 'w', toolId: 'cincoporques' }).datos).toEqual({ problema: '', porques: [''], causaRaiz: '' })
  })
  it('Ishikawa: siempre las 6M en orden, con sus causas por nombre', () => {
    const h = una({ clave: 'i', toolId: 'ishikawa', datos: { efecto: 'E', categorias: [
      { nombre: 'Entorno', causas: ['ruido'] }, { nombre: 'Inventada', causas: ['x'] },
    ] } })
    if (h.toolId !== 'ishikawa') throw new Error('tipo')
    expect(h.datos.categorias.map(c => c.nombre)).toEqual([...CATEGORIAS_6M])
    expect(h.datos.categorias[5].causas).toEqual(['ruido'])
    expect(h.datos.categorias[0].causas).toEqual([''])
    expect(h.datos.efecto).toBe('E')
  })
  it('Pareto: frecuencia decimal no negativa', () => {
    expect(una({ clave: 'p', toolId: 'pareto', datos: { filas: [{ causa: 'A', n: '54' }, { causa: 'B', n: '-2' }, { causa: 'C', n: '3,5' }] } }).datos)
      .toEqual({ filas: [{ causa: 'A', n: 54 }, { causa: 'B', n: null }, { causa: 'C', n: 3.5 }] })
  })
  it('VSM: vista, estados y etapas; estado ausente = 3 etapas vacías', () => {
    const h = una({ clave: 'v', toolId: 'vsm', datos: { vista: 'futuro', actual: {
      proveedor: 'Bancos', takt: '6,5', etapas: [{ nombre: 'Cuadre', ct: '55', espera: '1,5', ca: 68, cuello: true }],
    } } })
    if (h.toolId !== 'vsm') throw new Error('tipo')
    expect(h.datos.vista).toBe('futuro')
    expect(h.datos.actual).toEqual({
      proveedor: 'Bancos', cliente: '', control: '', infoElectronica: false, takt: 6.5,
      etapas: [{ nombre: 'Cuadre', ct: 55, co: null, disp: null, espera: 1.5, ca: 68, cuello: true }],
    })
    expect(h.datos.futuro).toEqual(estadoVsmVacio())
  })
  it('genérica: objetivo, filas campo/dato, hallazgos, conclusión', () => {
    expect(una({ clave: 'g', toolId: 'kanban', datos: { objetivo: 'O', filas: [{ campo: 'WIP', dato: '5' }], hallazgos: 'H' } }).datos)
      .toEqual({ objetivo: 'O', filas: [{ campo: 'WIP', dato: '5' }], hallazgos: 'H', conclusion: '' })
  })
  it('herramientaNueva usa los valores iniciales del prototipo (proto:1663-1671)', () => {
    expect(herramientaNueva('cincoporques', 'h1').datos).toEqual({ problema: '', porques: ['', '', ''], causaRaiz: '' })
    expect(herramientaNueva('pareto', 'h1').datos).toEqual({ filas: [{ causa: '', n: null }, { causa: '', n: null }, { causa: '', n: null }] })
    expect(herramientaNueva('kanban', 'h1').datos).toMatchObject({ filas: [{ campo: '', dato: '' }, { campo: '', dato: '' }] })
    expect(herramientaNueva('vsm', 'h1').datos).toEqual({ vista: 'actual', actual: estadoVsmVacio(), futuro: estadoVsmVacio() })
  })
  it('claveNueva toma el primer hN libre', () => {
    expect(claveNueva(['h1', 'h3'])).toBe('h2')
  })
})
