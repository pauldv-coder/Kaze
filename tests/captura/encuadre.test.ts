import { describe, it, expect } from 'vitest'
import { encuadre, ajustarLienzo, MARGEN_LIENZO, type LienzoAjustable } from '@/lib/captura/bpmn/encuadre'

/** Lo que la pantalla muestra de `x` con ese viewbox: px desde el borde izquierdo del lienzo. */
const aPantalla = (v: { x: number; width: number }, ancho: number, x: number) => (x - v.x) * (ancho / v.width)

describe('encuadre', () => {
  it('el borde izquierdo del diagrama queda a la derecha de la paleta (más el margen), también cuando el ancho manda', () => {
    const outer = { width: 1000, height: 500 }, inner = { x: 40, y: 20, width: 2000, height: 300 }
    const v = encuadre({ inner, outer }, 70)
    expect(aPantalla(v, outer.width, inner.x)).toBeGreaterThanOrEqual(70)
    expect(outer.width - aPantalla(v, outer.width, inner.x + inner.width)).toBeGreaterThanOrEqual(MARGEN_LIENZO - 0.001)
  })
  it('un diagrama que cabe no se amplía (tope 1:1) y queda centrado en el espacio libre', () => {
    const outer = { width: 1000, height: 600 }, inner = { x: 0, y: 0, width: 200, height: 100 }
    const v = encuadre({ inner, outer }, 70)
    expect(v.width).toBe(1000)
    const izq = aPantalla(v, 1000, 0), der = 1000 - aPantalla(v, 1000, 200)
    expect(izq - 70).toBeCloseTo(der - MARGEN_LIENZO, 5)
  })
  it('un lienzo angosto (400 px) sigue dejando libre la paleta', () => {
    const outer = { width: 360, height: 300 }, inner = { x: -100, y: -50, width: 3000, height: 1200 }
    const v = encuadre({ inner, outer }, 70)
    expect(aPantalla(v, 360, inner.x)).toBeGreaterThanOrEqual(70 - 0.001)
    expect(360 - aPantalla(v, 360, inner.x + inner.width)).toBeGreaterThanOrEqual(MARGEN_LIENZO - 0.001)
  })
  it('ajustarLienzo sin medidas (lienzo oculto) cae al fit-viewport de bpmn-js', () => {
    const llamadas: unknown[][] = []
    const c: LienzoAjustable = {
      viewbox: () => ({ x: 0, y: 0, width: 0, height: 0, inner: { x: 0, y: 0, width: 0, height: 0 }, outer: { width: 0, height: 0 } }),
      zoom: (...a) => { llamadas.push(a) },
    }
    ajustarLienzo(c)
    expect(llamadas).toEqual([['fit-viewport', 'auto']])
  })
})
