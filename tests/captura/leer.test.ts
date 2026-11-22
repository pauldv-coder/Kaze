import { describe, it, expect } from 'vitest'
import * as L from '@/lib/captura/leer'

/* Lectores comunes de fotografia.ts y documento.ts: los dos leen jsonb que puede venir de cualquier forma. */
describe('lectores de JSON sin tipar', () => {
  const raros: unknown[] = [undefined, null, 0, 1, NaN, Infinity, '', 'x', true, false, [], [1], {}, { a: 1 }]

  it('esObj solo acepta objetos que no son arrays; obj y objetos nunca devuelven otra cosa', () => {
    expect(raros.filter(L.esObj)).toEqual([{}, { a: 1 }])
    for (const v of raros) expect(L.esObj(L.obj(v))).toBe(true)
    expect(L.objetos([null, 'x', [], {}, { a: 1 }, 3])).toEqual([{}, { a: 1 }])
    expect(L.objetos('x')).toEqual([])
  })
  it('texto y número siguen tipos.ts: null, «?» y N/A son valores; NaN e Infinity no son números', () => {
    expect(raros.filter(L.esTexto)).toEqual([null, '', 'x'])
    expect(raros.filter(L.finito)).toEqual([0, 1])
    expect([...raros, 'desconocido', 'na', 'otro'].filter(L.esNumero)).toEqual([null, 0, 1, 'desconocido', 'na'])
    expect(L.numero('otro')).toBeNull()
    expect(L.numero('na')).toBe('na')
  })
  it('cadena, texto, cadenas y booleano completan con el valor por defecto', () => {
    expect(L.cadena(5)).toBe('')
    expect(L.cadena(5, 'h')).toBe('h')
    expect(L.texto(5)).toBeNull()
    expect(L.cadenas(['a', 1, null, 'b'])).toEqual(['a', 'b'])
    expect(L.cadenas({ 0: 'a' })).toEqual([])
    expect(L.booleano('true', false)).toBe(false)
    expect(L.booleano(true, false)).toBe(true)
  })
  it('una y esUna solo aceptan las opciones dadas', () => {
    expect(L.una('ley', L.TIPOS_REFERENCIA, 'otra')).toBe('ley')
    expect(L.una('LEY', L.TIPOS_REFERENCIA, 'otra')).toBe('otra')
    const esPapel = L.esUna(L.PAPELES)
    expect(['', 'vobo', 'aprueba', 'jefe', null].filter(esPapel)).toEqual(['', 'vobo', 'aprueba'])
    expect(L.TIPOS_EVENTO_IDS).toEqual(['tiempo', 'fecha', 'mensaje', 'condicion', 'aviso', 'hito', 'limite', 'error'])
  })
})
