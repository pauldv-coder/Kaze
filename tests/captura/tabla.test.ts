import { describe, expect, it } from 'vitest'
import { columnasDeTabla, esListaPegada, filasDeTabla } from '@/lib/captura/tabla'
import { secuencia } from '@/lib/captura/modelo'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { semillaPrototipo } from './_fixtures'

const semilla = () => documentoDesdePrototipo(semillaPrototipo(), {}).versiones.asis
const claves = (f: Parameters<typeof filasDeTabla>[2]) => { const m = semilla(); return filasDeTabla(m, secuencia(m), f).map(s => s.clave) }

describe('filasDeTabla', () => {
  it('«todas» deja toda la secuencia, con la sin fase al final', () => {
    const k = claves('todas')
    expect(k).toHaveLength(9)
    expect(k[0]).toBe('a_descargar')
    expect(k[8]).toBe('a_tesoreria')
  })
  it('«ia» deja las sugerencias y «sinfase» las que no tienen número', () => {
    expect(claves('ia')).toEqual(['a_tesoreria'])
    expect(claves('sinfase')).toEqual(['a_tesoreria'])
  })
  it('«preguntas» deja la pregunta abierta y las de datos «?», no las completas sin «?»', () => {
    const k = claves('preguntas')
    expect(k).toContain('a_investigar')
    expect(k).toContain('a_cargar')       // tEspera «desconocido»
    expect(k).not.toContain('a_descargar')
  })
  it('«incompletas» deja las que no están completas', () => {
    const k = claves('incompletas')
    expect(k).toContain('a_tesoreria')
    expect(k).toContain('a_investigar')
  })
  it('una clave de la secuencia sin actividad se salta', () => {
    const m = semilla()
    const seq = secuencia(m)
    delete m.actividades.a_cargar
    expect(filasDeTabla(m, seq, 'todas').map(s => s.clave)).not.toContain('a_cargar')
  })
})

describe('columnasDeTabla y esListaPegada', () => {
  it('«Cambio» solo con As-Is con qué comparar', () => {
    expect(columnasDeTabla(false)).toEqual(['N.º', 'Actividad', 'Fase', 'Responsable', 'Entregable', 'Proceso', 'Espera', 'Datos', 'Estado'])
    expect(columnasDeTabla(true).slice(-2)).toEqual(['Estado', 'Cambio'])
  })
  it('una línea no es lista; varias sí, y el salto final no cuenta', () => {
    expect(esListaPegada('Una sola')).toBe(false)
    expect(esListaPegada('Una sola\n')).toBe(false)
    expect(esListaPegada('Una\nDos')).toBe(true)
    expect(esListaPegada('Una\r\nDos')).toBe(true)
    expect(esListaPegada('  \n  ')).toBe(false)
  })
})
