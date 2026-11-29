import { describe, expect, it } from 'vitest'
import { PlanificadorRevision, revisionDe } from '@/lib/captura/bpmn/revision'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { conInfoDeVersiones } from '@/lib/captura/modelo'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { semillaPrototipo } from './_fixtures'

/* Task 4.7b · La revisión del diagrama se calcula fuera del hilo principal (spec §5.3): un pedido en vuelo
   y, de lo que llega mientras tanto, solo el último. */

function prueba() {
  const enviados: { id: number; p: string }[] = []
  const resultados: string[] = []
  const pl = new PlanificadorRevision<string, string>((id, p) => { enviados.push({ id, p }) }, r => { resultados.push(r) })
  return { pl, enviados, resultados }
}

describe('PlanificadorRevision', () => {
  it('sin nada en vuelo, el pedido sale enseguida', () => {
    const { pl, enviados } = prueba()
    pl.pedir('a')
    expect(enviados).toEqual([{ id: 1, p: 'a' }])
  })
  it('con uno en vuelo, solo sale el último de los que llegan, cuando vuelve el anterior', () => {
    const { pl, enviados, resultados } = prueba()
    pl.pedir('a'); pl.pedir('b'); pl.pedir('c')
    expect(enviados.map(e => e.p)).toEqual(['a'])
    pl.recibir(1, 'ra')
    expect(resultados).toEqual(['ra'])
    expect(enviados.map(e => e.p)).toEqual(['a', 'c'])
    pl.recibir(2, 'rc')
    expect(resultados).toEqual(['ra', 'rc'])
    expect(enviados).toHaveLength(2)
  })
  it('una respuesta que no es la del pedido en vuelo se ignora', () => {
    const { pl, resultados, enviados } = prueba()
    pl.pedir('a')
    pl.recibir(7, 'otra')
    expect(resultados).toEqual([])
    pl.pedir('b')
    expect(enviados).toHaveLength(1)                     // 'a' sigue en vuelo
    pl.recibir(1, 'ra')
    pl.recibir(1, 'ra otra vez')                         // repetida: ya no es la que está en vuelo
    expect(resultados).toEqual(['ra'])
  })
  it('si el cálculo remoto falla, devuelve lo último pedido (para calcularlo de otro modo) y queda libre', () => {
    const { pl, enviados } = prueba()
    pl.pedir('a'); pl.pedir('b')
    expect(pl.fallar()).toBe('b')
    expect(pl.fallar()).toBeNull()
    pl.pedir('c')
    expect(enviados.map(e => e.p)).toEqual(['a', 'c'])
  })
  it('sin pendiente, fallar devuelve el que estaba en vuelo', () => {
    const { pl } = prueba()
    pl.pedir('a')
    expect(pl.fallar()).toBe('a')
  })
})

describe('revisionDe', () => {
  it('es la misma revisión que calculaba el editor (generarBPMN + revisarDiagrama de la versión)', () => {
    const doc = documentoDesdePrototipo(semillaPrototipo(), {})
    doc.versiones.asis.actividades[Object.keys(doc.versiones.asis.actividades)[0]].nombre = ''
    const p = conInfoDeVersiones(doc, { asis: { numero: 1, estado: 'borrador' }, tobe: null })
    const m = p.versiones.asis
    const r = revisionDe(p, 'asis')
    expect(r).toEqual(revisarDiagrama(p, m, generarBPMN(p, m)))
    expect(r.errores.length).toBeGreaterThan(0)
    // Una versión que no existe cae en el As-Is, como en el editor.
    expect(revisionDe(p, 'tobe')).toEqual(r)
  })
})
