import { describe, expect, it } from 'vitest'
import { entregablesDeActividades, entregablesDeTexto, entregablesLlenos, fasesLlenas, normal, plural, vacioOPregunta } from '@/lib/captura/fases'
import { DESCONOCIDO, NA } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'

describe('vacioOPregunta', () => {
  it('vacío, null, undefined y «?» piden dato; N/A y un texto, no', () => {
    expect(vacioOPregunta(null)).toBe(true)
    expect(vacioOPregunta(undefined)).toBe(true)
    expect(vacioOPregunta('')).toBe(true)
    expect(vacioOPregunta(DESCONOCIDO)).toBe(true)
    expect(vacioOPregunta(NA)).toBe(false)
    expect(vacioOPregunta('algo')).toBe(false)
  })
})

describe('normal y plural', () => {
  it('quita tildes y mayúsculas y recorta', () => {
    expect(normal('  Explicación  ')).toBe('explicacion')
    expect(normal(null)).toBe('')
  })
  it('plural', () => {
    expect(plural(1, 'actividad pasará', 'actividades pasarán')).toBe('1 actividad pasará')
    expect(plural(3, 'actividad pasará', 'actividades pasarán')).toBe('3 actividades pasarán')
  })
})

describe('entregablesDeActividades', () => {
  it('lo que la fase no tiene, sin repetir y sin contar «?», N/A ni vacíos', () => {
    const acts = [{ entregable: 'Extracto' }, { entregable: 'EXTRACTO' }, { entregable: 'Informe final' }, { entregable: DESCONOCIDO },
      { entregable: NA }, { entregable: null }, { entregable: 'Partidas' }]
    expect(entregablesDeActividades(['partidas'], acts)).toEqual(['Extracto', 'Informe final'])
  })
  it('la tilde y la mayúscula no hacen distinto a un entregable que la fase ya tiene', () => {
    expect(entregablesDeActividades(['Explicación'], [{ entregable: 'explicacion' }])).toEqual([])
  })
})

describe('entregablesDeTexto', () => {
  it('por comas, recortado y sin vacíos', () => {
    expect(entregablesDeTexto(' a, ,b ,, c ')).toEqual({ items: ['a', 'b', 'c'], recortada: false })
    expect(entregablesDeTexto(null)).toEqual({ items: [], recortada: false })
  })
  it('un salto de línea no separa (como el prototipo)', () => {
    expect(entregablesDeTexto('a\nb').items).toEqual(['a\nb'])
  })
  it('pasa del tope de la lista interna: entran los primeros y se dice', () => {
    const t = Array.from({ length: TOPES.listaInterna + 1 }, (_, i) => 'e' + i).join(',')
    const r = entregablesDeTexto(t)
    expect(r.recortada).toBe(true)
    expect(r.items).toHaveLength(TOPES.listaInterna)
    expect(entregablesDeTexto(Array.from({ length: TOPES.listaInterna }, (_, i) => 'e' + i).join(',')).recortada).toBe(false)
  })
})

describe('topes de cantidad', () => {
  it('las fases se llenan en TOPES.lista y los entregables en TOPES.listaInterna', () => {
    expect(fasesLlenas(Array.from({ length: TOPES.lista - 1 }, (_, i) => ({ id: 'f' + i })))).toBe(false)
    expect(fasesLlenas(Array.from({ length: TOPES.lista }, (_, i) => ({ id: 'f' + i })))).toBe(true)
    expect(entregablesLlenos({ entregables: Array(TOPES.listaInterna - 1).fill('x') })).toBe(false)
    expect(entregablesLlenos({ entregables: Array(TOPES.listaInterna).fill('x') })).toBe(true)
  })
})
