import { describe, it, expect } from 'vitest'
import { booleano, corto, decimal, esFecha, esUuid, fechaONull, formatoDecimal, largo, lista, objeto, peso } from '@/lib/a3/texto'
import { actualizar, agregar, mover, quitar, reemplazar } from '@/lib/a3/listas'

describe('texto', () => {
  it('corto/largo: solo strings, recortados, sin trim', () => {
    expect(corto(5)).toBe('')
    expect(corto('a'.repeat(300))).toHaveLength(200)
    expect(largo('x'.repeat(5000))).toHaveLength(4000)
    expect(corto(' con espacios ')).toBe(' con espacios ')
  })
  it('corta por puntos de código y nunca deja un sustituto suelto', () => {
    const e = '😀' // dos unidades UTF-16
    expect(corto('a'.repeat(199) + e + 'b')).toBe('a'.repeat(199) + e)
    expect(corto(e.repeat(150))).toBe(e.repeat(150))
    expect(corto('x\ud83d')).toBe('x\ufffd')
  })
  it('decimal: coma o punto, y el punto de miles es-CO', () => {
    expect(decimal('6,5')).toBe(6.5)
    expect(decimal('6.5')).toBe(6.5)
    expect(decimal('1.234,5')).toBe(1234.5)
    expect(decimal('12.500')).toBe(12500) // es-CO: doce mil quinientos
    expect(decimal('1.234.567')).toBe(1234567)
    // Espacio fino y NBSP: lo que pega Excel como separador de miles (el escape, como texto).
    expect(decimal('1\u202f234,5')).toBe(1234.5)
    expect(decimal('1\u00a0234')).toBe(1234)
    expect(decimal(' 12 ')).toBe(12)
    expect(decimal(3)).toBe(3)
    for (const v of ['', 'abc', '1e999', Infinity, null, {}]) expect(decimal(v)).toBeNull()
  })
  it('formatoDecimal: coma decimal, sin miles', () => {
    expect(formatoDecimal(3.84375)).toBe('3,8')
    expect(formatoDecimal(11)).toBe('11')
    expect(formatoDecimal(2.456, 2)).toBe('2,46')
    expect(formatoDecimal(null)).toBe('')
  })
  it('fechas de calendario reales', () => {
    expect(esFecha('2026-06-20')).toBe(true)
    expect(esFecha('2026-02-30')).toBe(false)
    expect(esFecha('20-06-2026')).toBe(false)
    expect(esFecha('0000-01-01')).toBe(false) // Postgres no tiene año cero: date lo rechaza
    expect(fechaONull('x')).toBeNull()
    expect(fechaONull('2026-09-30')).toBe('2026-09-30')
  })
  it('uuid', () => {
    expect(esUuid('11111111-1111-4111-8111-111111111111')).toBe(true)
    expect(esUuid('no')).toBe(false)
  })
  it('peso: entero 0–100', () => {
    expect(peso('30')).toBe(30)
    expect(peso(140)).toBe(100)
    expect(peso(-3)).toBe(0)
    expect(peso('12,6')).toBe(13)
    expect(peso('')).toBeNull()
  })
  it('lista y objeto', () => {
    expect(lista([1, 'a', 2, 3], 2, x => (typeof x === 'number' ? x : null))).toEqual([1, 2])
    expect(lista('no', 5, x => x)).toEqual([])
    // Descarta por null, no por falsy: '' y 0 son valores válidos (un «por qué» vacío, un conteo 0).
    expect(lista(['', 'a'], 5, x => (typeof x === 'string' ? x : null))).toEqual(['', 'a'])
    expect(objeto(null)).toEqual({})
    expect(objeto([1])).toEqual({})
    expect(objeto({ a: 1 })).toEqual({ a: 1 })
  })
  it('booleano: solo el literal true', () => {
    expect([true, 'true', 1, 'on', false, null].map(booleano)).toEqual([true, false, false, false, false, false])
  })
})

describe('listas (inmutables)', () => {
  const a = ['x', 'y', 'z']
  it('reemplazar, quitar, agregar con tope, mover', () => {
    expect(reemplazar(a, 1, 'Y')).toEqual(['x', 'Y', 'z'])
    expect(quitar(a, 0)).toEqual(['y', 'z'])
    expect(agregar(a, 'w', 3)).toEqual(['x', 'y', 'z'])
    expect(agregar(a, 'w', 4)).toEqual(['x', 'y', 'z', 'w'])
    expect(mover(a, 0, 1)).toEqual(['y', 'x', 'z'])
    expect(mover(a, 0, -1)).toEqual(['x', 'y', 'z'])
    expect(mover(a, 2, 1)).toEqual(['x', 'y', 'z']) // sin la guarda de arriba, aparecería un undefined
    expect(a).toEqual(['x', 'y', 'z'])
  })
  it('actualizar mezcla un objeto', () => {
    expect(actualizar([{ a: 1, b: 1 }], 0, { b: 2 })).toEqual([{ a: 1, b: 2 }])
  })
})
