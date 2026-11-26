import { describe, it, expect } from 'vitest'
import BpmnModdle from 'bpmn-moddle'
import { generarBPMN, ESPECIALES_BPMN, type AjustesDiagrama } from '@/lib/captura/bpmn/generar'
import { crearRuteador } from '@/lib/captura/bpmn/rutas'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { procesoRealista } from './_procesos-grandes'
import { TAREAS_ESPECIALES } from '@/lib/captura/leer'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { ProcesoDoc, Version } from '@/lib/captura/tipos'
import { semillaPrototipo } from './_fixtures'

/* generarBPMN con entradas hostiles que NO pasaron por leerDocumento (revisión adversarial de la 4.6c,
   spec §5.3): los mapas se leen solo por clave propia y los números del diagrama se acotan también
   aquí, para que aunque entre algo raro no lance ni bloquee el servidor. */

const semilla = (): ProcesoDoc => documentoDesdePrototipo(semillaPrototipo(), {})
const TOPE_MS = 500
/** Genera y mide; devuelve el XML. */
function generarMedido(d: ProcesoDoc, m: Version, ajustes?: AjustesDiagrama, nombre = ''): string {
  const t0 = performance.now()
  const g = generarBPMN(d, m, ajustes === undefined ? {} : { ajustes })
  const ms = performance.now() - t0
  console.log('[tiempo] generarBPMN ' + nombre + ': ' + Math.round(ms) + ' ms')
  expect(ms, nombre + ': ' + Math.round(ms) + ' ms').toBeLessThan(TOPE_MS)
  expect(g.xml, nombre).not.toBeNull()
  return g.xml ?? ''
}

describe('generarBPMN: los mapas se leen solo por clave propia', () => {
  it('ESPECIALES de generar.ts y TAREAS_ESPECIALES de leer.ts son los mismos', () => {
    expect([...ESPECIALES_BPMN].sort()).toEqual([...TAREAS_ESPECIALES].sort())
  })
  it('C1 · tareaBpmn, ejecucion o tipo de decisión con nombres de Object.prototype no lanzan', () => {
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
      const d = semilla()
      const a = d.versiones.asis.actividades.a_cuadre as unknown as Record<string, unknown>
      a.tareaBpmn = k
      a.ejecucion = k
      ;(d.versiones.asis.decisiones[0] as unknown as Record<string, unknown>).tipo = k
      const xml = generarMedido(d, d.versiones.asis, undefined, k)
      expect(xml).toContain('<bpmn:userTask id="Act_a_cuadre"')
      expect(xml).toContain('<bpmn:exclusiveGateway')
      // Un tipo de decisión desconocido se dibuja como exclusiva: sin compuerta de unión.
      expect(xml).not.toContain('Union_')
    }
  })
  it('una nota anclada a un nombre de Object.prototype queda suelta (sin NaN en el XML)', () => {
    const d = semilla()
    const xml = generarMedido(d, d.versiones.asis, { notas: [{ id: 'N1', texto: 'x', ancla: 'constructor', rx: 5, ry: 5 }, { id: 'N2', ancla: 'toString' }] }, 'ancla')
    expect(xml).not.toContain('NaN')
    expect(xml).not.toContain('targetRef="constructor"')
  })
  it('el id de una nota va escapado al XML', async () => {
    const d = semilla()
    const xml = generarMedido(d, d.versiones.asis, { notas: [{ id: 'N"><bpmn:x a="', texto: 'ojo' }] }, 'id de nota')
    expect(xml).not.toContain('N"><bpmn:x')
    const { warnings } = await new BpmnModdle().fromXML(xml)
    expect(warnings.filter(w => /unparsable|unclosed|attribute/i.test(String(w.message)))).toEqual([])
  })
})

describe('C2 · números enormes en los ajustes no bloquean ni matan el proceso', () => {
  const casos: [string, AjustesDiagrama][] = [
    ['dx 1e300 en Inicio', { formas: { Inicio: { dx: 1e300 } } }],
    ['dx -1e300 en una tarea', { formas: { Act_a_cuadre: { dx: -1e300, dy: 1e300 } } }],
    ['nota 1e7 × 1e4', { notas: [{ id: 'n', w: 1e7, h: 1e4 }] }],
    ['nota en x 1e300', { notas: [{ id: 'n', x: 1e300, y: 1e300 }] }],
    ['dw 1e9', { formas: { Act_a_cuadre: { dw: 1e9 } } }],
    ['dw/dh 1e6', { formas: { Act_a_cuadre: { dw: 1e6, dh: 1e6 } } }],
    ['etiqueta 2^53', { v: 2, etiquetas: { Gw_d_cuadra: { dx: 2 ** 53, dy: 2 ** 53 } } }],
    ['ruta con puntos 1e300', { rutas: { Flujo_x: { firma: 'a|b', puntos: [[1e300, 0], [0, 1e300]] } } }],
    ['__proto__ en formas', JSON.parse('{"formas":{"__proto__":{"dx":1e300,"dw":1e9}}}') as AjustesDiagrama],
    ['todo al tope (lo que deja pasar leerDocumento)', {
      formas: Object.fromEntries(Object.keys(semilla().versiones.asis.actividades).map(k => ['Act_' + k, { dx: 1e5, dy: 1e5, dw: 1e4, dh: 1e4 }])),
      notas: Array.from({ length: 500 }, (_, i) => ({ id: 'N' + i, w: 1e4, h: 1e4, x: (i % 10) * 1e4, y: Math.floor(i / 10) * 1e4 })),
    }],
  ]
  /** Cada número de geometría del XML (Bounds y waypoints) es finito y está dentro del lienzo acotado. */
  const coordenadas = (xml: string) => [...xml.matchAll(/ (?:x|y|width|height)="([^"]*)"/g)].map(m => Number(m[1]))
  it.each(casos)('%s', (nombre, ajustes) => {
    const d = semilla()
    const xml = generarMedido(d, d.versiones.asis, ajustes, nombre)
    expect(xml).not.toContain('NaN')
    expect(xml).not.toContain('Infinity')
    const fuera = coordenadas(xml).filter(v => !Number.isFinite(v) || Math.abs(v) > 2e6)
    expect(fuera, nombre).toEqual([])
  })
  it('una ruta guardada con su firma vigente pero puntos enormes no se usa', () => {
    const d = semilla()
    const g0 = generarBPMN(d, d.versiones.asis, {})
    if (!g0.geo) throw new Error('sin diagrama')
    const geo = g0.geo
    const fr = (r: { x: number; y: number; w: number; h: number }) => [r.x, r.y, r.w, r.h].map(Math.round).join(',')
    const [id, c] = Object.entries(geo.conectores).find(([, k]) => !k.mensaje && geo.final[k.src] && geo.final[k.tgt])!
    const firma = fr(geo.final[c.src]) + '|' + fr(geo.final[c.tgt])
    // Con puntos válidos, la ruta guardada sí se usa (la firma está bien calculada)...
    const usada = generarMedido(d, d.versiones.asis, { rutas: { [id]: { firma, puntos: [[11, 22], [33, 22]] } } }, 'ruta válida')
    expect(usada).toContain('<di:waypoint x="11" y="22"/><di:waypoint x="33" y="22"/>')
    // ...y con puntos enormes, no.
    const xml = generarMedido(d, d.versiones.asis, { rutas: { [id]: { firma, puntos: [[1e300, 0], [0, 1e300]] } } }, 'ruta enorme')
    expect(coordenadas(xml).filter(v => !Number.isFinite(v) || Math.abs(v) > 2e6)).toEqual([])
  })
})

describe('crearRuteador: el índice de celdas tiene tope', () => {
  it('obstáculos gigantes o en 1e300 no cuelgan ni agotan la memoria', () => {
    const t0 = performance.now()
    const r = crearRuteador({
      obstaculos: [{ x: 1e300, y: 0, w: 10, h: 10, id: 'a' }, { x: 0, y: 0, w: 1e9, h: 1e9, id: 'b' }, { x: -1e300, y: -1e300, w: 1e300, h: 1e300, id: 'c' },
        { x: NaN, y: 0, w: 10, h: 10, id: 'd' }],
      canales: {}, area: { x1: 0, y1: 0, x2: 2000, y2: 1000 },
    })
    expect(performance.now() - t0).toBeLessThan(TOPE_MS)
    expect(typeof r.dentro(100, 100)).toBe('boolean')
  })
})

describe('crearRuteador: un obstáculo con NaN no desactiva el tope de celdas', () => {
  it('NaN primero y después obstáculos que llenan el rango entero de la llave', () => {
    const t0 = performance.now()
    const enormes = Array.from({ length: 20 }, (_, i) => ({ x: -2e5, y: -2e5, w: 4e5, h: 4e5, id: 'g' + i }))
    crearRuteador({ obstaculos: [{ x: NaN, y: NaN, w: 10, h: 10, id: 'nan' }, ...enormes], canales: {}, area: { x1: 0, y1: 0, x2: 2000, y2: 1000 } })
    expect(performance.now() - t0).toBeLessThan(TOPE_MS)
  })
})

describe('crearRuteador: lo que recorre `dentro` cuenta para el presupuesto (M2)', () => {
  it('consultar una celda con 3000 obstáculos gasta 3000, y con presupuesto chico la ruta se agota', () => {
    const muchos = Array.from({ length: 3000 }, (_, i) => ({ x: 10 + (i % 50), y: 10 + Math.floor(i / 50), w: 1, h: 1, id: 'o' + i }))
    const r = crearRuteador({ obstaculos: muchos, canales: {}, area: { x1: 0, y1: 0, x2: 2000, y2: 1000 } })
    const antes = r.trabajo()
    r.dentro(60, 60)
    expect(r.trabajo() - antes).toBe(3000)
    const chico = crearRuteador({ obstaculos: muchos, canales: {}, area: { x1: 0, y1: 0, x2: 2000, y2: 1000 }, presupuesto: 20_000 })
    chico.ruta({ rect: { x: 0, y: 0, w: 5, h: 5 }, lados: ['E'] }, { rect: { x: 100, y: 100, w: 5, h: 5 }, lados: ['O'] })
    expect(chico.agotado()).toBe(true)
  })
})

describe('N1 · revisarDiagrama con rutas guardadas enormes (sin pasar por leerDocumento)', () => {
  it('250 rutas de 1000 puntos en zigzag diagonal con su firma: la revisión de cruces tiene tope de trabajo', () => {
    const d = procesoRealista(300)
    const g0 = generarBPMN(d, d.versiones.asis)
    if (!g0.geo) throw new Error('sin diagrama')
    const geo = g0.geo
    const fr = (r: { x: number; y: number; w: number; h: number }) => [r.x, r.y, r.w, r.h].map(Math.round).join(',')
    const rutas: Record<string, { firma: string; puntos: [number, number][] }> = {}
    Object.entries(geo.conectores).filter(([, c]) => !c.mensaje && geo.final[c.src] && geo.final[c.tgt]).slice(0, 250).forEach(([id, c]) => {
      rutas[id] = { firma: fr(geo.final[c.src]) + '|' + fr(geo.final[c.tgt]), puntos: Array.from({ length: 1000 }, (_, i): [number, number] => [i % 2 ? 99_000 : -99_000, i % 2 ? -99_000 : 99_000]) }
    })
    const g = generarBPMN(d, d.versiones.asis, { ajustes: { rutas } })
    let ms = Infinity
    for (let i = 0; i < 2; i++) { const t0 = performance.now(); revisarDiagrama(d, d.versiones.asis, g); ms = Math.min(ms, performance.now() - t0) }
    console.log('[tiempo] N1 revisarDiagrama: ' + Math.round(ms) + ' ms')
    expect(ms).toBeLessThan(TOPE_MS)
  }, 120_000)
})
