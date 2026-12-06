import { describe, expect, it } from 'vitest'
import {
  actividadesLlenas, AVISO_TOPE_ACTIVIDADES, datosDe, limpiarLinea, lineasDe, nombresQueCaben, porcentaje, TITULO_TOPE_ACTIVIDADES, usosDe,
} from '@/lib/captura/listar'
import { completitud, nuevaActividad } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { Actividad } from '@/lib/captura/tipos'
import { semillaPrototipo } from './_fixtures'

const semilla = () => documentoDesdePrototipo(semillaPrototipo(), {}).versiones.asis
const conN = (n: number): { actividades: Record<string, Actividad> } => {
  const actividades: Record<string, Actividad> = {}
  for (let i = 0; i < n; i++) { const a = nuevaActividad('A' + i); actividades[a.clave] = a }
  return { actividades }
}

describe('porcentaje y usosDe', () => {
  it('porcentaje redondea y vale 0 sin total', () => {
    expect(porcentaje(1, 3)).toBe(33)
    expect(porcentaje(2, 3)).toBe(67)
    expect(porcentaje(0, 0)).toBe(0)
  })
  it('usosDe cuenta las decisiones que salen de la actividad o llegan a ella', () => {
    const m = semilla()
    expect(usosDe(m, 'a_investigar')).toBe(2)   // destino de las dos
    expect(usosDe(m, 'a_revisar')).toBe(2)      // origen de una, destino de otra
    expect(usosDe(m, 'a_archivar')).toBe(0)
  })
})

describe('datosDe', () => {
  it('suma lo respondido y el total de todas las fichas', () => {
    const m = semilla()
    const esperado = Object.values(m.actividades).reduce((t, a) => ({ resp: t.resp + completitud(a).resp, total: t.total + completitud(a).total }), { resp: 0, total: 0 })
    expect(datosDe(m)).toEqual(esperado)
    expect(datosDe(m).total).toBeGreaterThan(0)
    expect(datosDe({ actividades: {} })).toEqual({ resp: 0, total: 0 })
  })
})

describe('las líneas pegadas', () => {
  it('sin viñetas ni numeración, recortadas y sin vacías', () => {
    expect(limpiarLinea('  - Recibir')).toBe('Recibir')
    expect(limpiarLinea('• Validar')).toBe('Validar')
    expect(limpiarLinea('12) Registrar ')).toBe('Registrar')
    expect(limpiarLinea('3- Pagar')).toBe('Pagar')
    expect(lineasDe('1. Uno\r\n\n  \n* Dos\n· Tres\n')).toEqual(['Uno', 'Dos', 'Tres'])
    expect(lineasDe('')).toEqual([])
  })
})

describe('topes (spec §5.3)', () => {
  it('llena con TOPES.actividades', () => {
    expect(actividadesLlenas(conN(TOPES.actividades - 1))).toBe(false)
    expect(actividadesLlenas(conN(TOPES.actividades))).toBe(true)
    expect(TITULO_TOPE_ACTIVIDADES).toBe('Hasta 250 actividades')
    expect(AVISO_TOPE_ACTIVIDADES).toBe('«Actividades» admite hasta 250: se agregaron las primeras.')
  })
  it('caben las primeras hasta el tope, y se dice si sobró algo', () => {
    expect(nombresQueCaben(conN(TOPES.actividades - 2), ['a', 'b', 'c'])).toEqual({ nombres: ['a', 'b'], recortada: true })
    expect(nombresQueCaben(conN(TOPES.actividades - 3), ['a', 'b', 'c'])).toEqual({ nombres: ['a', 'b', 'c'], recortada: false })
    expect(nombresQueCaben(conN(TOPES.actividades), ['a'])).toEqual({ nombres: [], recortada: true })
    expect(nombresQueCaben(conN(0), [])).toEqual({ nombres: [], recortada: false })
  })
  it('cada nombre queda en TOPES.texto', () => {
    const r = nombresQueCaben(conN(0), ['x'.repeat(TOPES.texto + 5)])
    expect(r.nombres[0]).toHaveLength(TOPES.texto)
    expect(r.recortada).toBe(false)
  })
})
