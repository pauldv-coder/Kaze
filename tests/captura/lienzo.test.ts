/* Lo puro del lienzo bpmn.io (`lienzo.ts`): textos en español, ejecutor de una tarea y lo que
   se lee del lienzo como ajustes. Sin DOM: el registro de elementos del Modeler se finge.
   Importar el módulo no debe cargar bpmn-js (se importa dentro de `crearModeler`). */
import { describe, expect, it } from 'vitest'
import { firmaForma } from '@/lib/captura/bpmn/generar'
import type { GeoBPMN } from '@/lib/captura/bpmn/generar'
import { EDITABLES, ejecutorDe, leerAjustes, rutaOrtogonal, traducir } from '@/app/(app)/procesos/[id]/_components/lienzo'
import type { ElementoLienzo } from '@/app/(app)/procesos/[id]/_components/lienzo'

const el = (id: string, type: string, x: number, y: number, w: number, h: number, extra: Partial<ElementoLienzo> = {}): ElementoLienzo =>
  ({ id, type, x, y, width: w, height: h, ...extra })

const nuevasEditadas = () => ({ rutas: new Set<string>(), etiquetas: new Set<string>(), soltadas: new Set<string>(), movidas: new Set<string>(), reemplazos: {} as Record<string, string> })

function modelerCon(elementos: ElementoLienzo[]) {
  const porId = new Map(elementos.map(e => [e.id, e]))
  return { get: <T>(nombre: string): T => {
    if (nombre !== 'elementRegistry') throw new Error('servicio inesperado: ' + nombre)
    return { get: (id: string) => porId.get(id), filter: (f: (e: ElementoLienzo) => boolean) => elementos.filter(f) } as T
  } }
}

const geoBase = (extra: Partial<GeoBPMN> = {}): GeoBPMN => ({
  auto: {}, final: {}, etqAuto: {}, etqFinal: {}, conectores: {},
  carriles: [{ id: 'Lane_a', nombre: 'Analista', y: 0, h: 200 }, { id: 'Lane_b', nombre: 'Jefe', y: 200, h: 200 }],
  pool: { x: 0, y: 0, w: 1000, h: 400 }, externos: [], fases: [], etqCarril: 0,
  adjuntos: {}, tipos: {}, definiciones: {}, porDefecto: {}, ...extra,
})
const gen = (geo: GeoBPMN, mapa: Record<string, never> | Record<string, { tipo: string; clave?: string }> = {}) =>
  ({ geo, mapa } as unknown as Parameters<typeof leerAjustes>[1])

describe('traducir', () => {
  it('traduce los textos de bpmn.io que conoce', () => {
    expect(traducir('Create task')).toBe('Actividad')
    expect(traducir('Change element')).toBe('Cambiar el tipo')
    expect(traducir('Script task')).toBe('Tarea de IA o automatización (script)')
  })
  it('deja pasar lo que no conoce', () => {
    expect(traducir('Texto que no está')).toBe('Texto que no está')
  })
  it('rellena {marcas} y conserva las que faltan', () => {
    expect(traducir('{a} y {b} y {c}', { a: 'uno', b: 0 })).toBe('uno y 0 y {c}')
  })
})

describe('ejecutorDe', () => {
  it('sale del tipo de tarea', () => {
    expect(ejecutorDe(el('t', 'bpmn:UserTask', 0, 0, 1, 1))).toBe('persona')
    expect(ejecutorDe(el('t', 'bpmn:ServiceTask', 0, 0, 1, 1))).toBe('sistema')
    expect(ejecutorDe(el('t', 'bpmn:BusinessRuleTask', 0, 0, 1, 1))).toBe('sistema')
    expect(ejecutorDe(el('t', 'bpmn:ScriptTask', 0, 0, 1, 1))).toBe('automatizacion')
  })
  it('una tarea genérica no tiene ejecutor', () => {
    expect(ejecutorDe(el('t', 'bpmn:Task', 0, 0, 1, 1))).toBeNull()
  })
  it('kaze:ejecucion manda sobre el tipo', () => {
    const t = el('t', 'bpmn:UserTask', 0, 0, 1, 1, { businessObject: { $attrs: { 'kaze:ejecucion': 'automatizacion' } } })
    expect(ejecutorDe(t)).toBe('automatizacion')
  })
})

describe('EDITABLES', () => {
  it('es lo que la captura sabe renombrar', () => {
    expect(EDITABLES).toEqual(['actividad', 'decision', 'salida', 'evento', 'inicio', 'carril', 'fase', 'entregable', 'nota', 'proceso'])
  })
})

describe('leerAjustes', () => {
  const auto = { x: 100, y: 20, w: 100, h: 80 }

  it('sin cambios no guarda diferencias', () => {
    const geo = geoBase({ auto: { Act_a: auto } })
    const m = modelerCon([el('Act_a', 'bpmn:Task', 100, 20, 100, 80)])
    const { ajustes, cambiosCarril } = leerAjustes(m, gen(geo), {}, nuevasEditadas())
    expect(ajustes).toEqual({ formas: {}, etiquetas: {}, rutas: {}, notas: [], v: 2 })
    expect(cambiosCarril).toEqual([])
  })

  it('una forma movida y cambiada de tamaño guarda dx, dy, dw y dh', () => {
    const geo = geoBase({ auto: { Act_a: auto } })
    const m = modelerCon([el('Act_a', 'bpmn:Task', 130.4, 15, 120, 80)])
    const { ajustes } = leerAjustes(m, gen(geo), {}, nuevasEditadas())
    expect(ajustes.formas).toEqual({ Act_a: { dx: 30, dy: -5, dw: 20 } })
  })

  it('pasar una actividad a otro carril cambia su responsable y no guarda el desplazamiento vertical', () => {
    const geo = geoBase({ auto: { Act_a: auto } })
    const m = modelerCon([
      el('Lane_a', 'bpmn:Lane', 0, 0, 1000, 200), el('Lane_b', 'bpmn:Lane', 0, 200, 1000, 200),
      el('Act_a', 'bpmn:Task', 100, 220, 100, 80),
    ])
    const { ajustes, cambiosCarril } = leerAjustes(m, gen(geo, { Act_a: { tipo: 'actividad', clave: 'A1' } }), {}, nuevasEditadas())
    expect(cambiosCarril).toEqual([{ clave: 'A1', rol: 'Jefe' }])
    expect(ajustes.formas).toEqual({})
  })

  it('una forma cuyo tipo se cambió se busca por el id que tenía', () => {
    const geo = geoBase({ auto: { Act_a: auto } })
    const m = modelerCon([el('Act_a_nueva', 'bpmn:UserTask', 110, 20, 100, 80)])
    const ed = nuevasEditadas(); ed.reemplazos = { Act_a_nueva: 'Act_a' }
    const { ajustes } = leerAjustes(m, gen(geo), {}, ed)
    expect(ajustes.formas).toEqual({ Act_a: { dx: 10, dy: 0 } })
  })

  it('un entregable sigue a su tarea salvo que la persona lo haya movido', () => {
    const geo = geoBase({
      auto: { Act_x: auto, Entregable_x: { x: 100, y: 120, w: 36, h: 50 } },
      final: { Act_x: { x: 100, y: 20, w: 100, h: 80 } },
    })
    const elementos = [el('Act_x', 'bpmn:Task', 140, 20, 100, 80), el('Entregable_x', 'bpmn:DataObjectReference', 140, 120, 36, 50)]
    const previas = { formas: { Entregable_x: { dx: 3, dy: 4 } } }
    const sinMover = leerAjustes(modelerCon(elementos), gen(geo), previas, nuevasEditadas())
    expect(sinMover.ajustes.formas.Entregable_x).toEqual({ dx: 3, dy: 4 })
    const ed = nuevasEditadas(); ed.movidas.add('Entregable_x')
    const movido = leerAjustes(modelerCon([elementos[0], el('Entregable_x', 'bpmn:DataObjectReference', 150, 130, 36, 50)]), gen(geo), previas, ed)
    expect(movido.ajustes.formas.Entregable_x).toEqual({ dx: 10, dy: 10 })
  })

  it('una ruta tocada guarda sus puntos y la firma de sus extremos; una no tocada conserva la previa si no cambiaron las formas', () => {
    const s = el('S', 'bpmn:Task', 0, 0, 100, 80), t = el('T', 'bpmn:Task', 200, 0, 100, 80)
    const c1 = el('C1', 'bpmn:SequenceFlow', 0, 0, 0, 0, { source: s, target: t, waypoints: [{ x: 100.4, y: 40 }, { x: 200, y: 40.6 }] })
    const c2 = el('C2', 'bpmn:SequenceFlow', 0, 0, 0, 0, { source: s, target: t, waypoints: [{ x: 100, y: 40 }, { x: 200, y: 40 }] })
    const firma = firmaForma({ x: 0, y: 0, w: 100, h: 80 }) + '|' + firmaForma({ x: 200, y: 0, w: 100, h: 80 })
    const geo = geoBase({ conectores: { C1: { puntos: [], src: 'S', tgt: 'T' }, C2: { puntos: [], src: 'S', tgt: 'T' } } })
    const ed = nuevasEditadas(); ed.rutas.add('C1')
    const previas = { rutas: { C2: { firma, puntos: [[1, 2], [3, 4]] as [number, number][] }, C1: { firma: 'x', puntos: [[9, 9], [9, 9]] as [number, number][] } } }
    const { ajustes } = leerAjustes(modelerCon([s, t, c1, c2]), gen(geo), previas, ed)
    // Redondeada, la ruta queda con un tramo en diagonal (40 → 41): se guarda enderezada (fix round 1 de F5).
    expect(ajustes.rutas.C1).toEqual({ puntos: [[100, 40], [200, 40], [200, 41]], firma })
    expect(ajustes.rutas.C2).toEqual(previas.rutas.C2)
    // Si la forma de un extremo cambió, la ruta previa se descarta.
    const sMovida = el('S', 'bpmn:Task', 0, 50, 100, 80)
    const c2b = { ...c2, source: sMovida }
    const otra = leerAjustes(modelerCon([sMovida, t, c2b]), gen(geo), previas, nuevasEditadas())
    expect(otra.ajustes.rutas.C2).toBeUndefined()
  })

  it('una etiqueta de forma movida guarda su diferencia contra el lugar automático', () => {
    const geo = geoBase({
      auto: { Gw_1: { x: 300, y: 20, w: 50, h: 50 } }, final: { Gw_1: { x: 300, y: 20, w: 50, h: 50 } },
      etqAuto: { Gw_1: { x: 280, y: 75, w: 90, h: 14 } },
    })
    const gw = el('Gw_1', 'bpmn:ExclusiveGateway', 300, 20, 50, 50, { label: el('Gw_1_label', 'label', 295, 90, 90, 14) })
    const { ajustes } = leerAjustes(modelerCon([gw]), gen(geo), {}, nuevasEditadas())
    expect(ajustes.etiquetas).toEqual({ Gw_1: { dx: 15, dy: 15 } })
  })

  it('una anotación unida a una forma se guarda relativa a ella; una suelta, en absoluto', () => {
    const tarea = el('Act_a', 'bpmn:Task', 100, 20, 100, 80)
    const nota = el('Nota_1', 'bpmn:TextAnnotation', 120, 140, 100, 30, { businessObject: { text: 'ojo', $attrs: {} } })
    const asoc = el('As_1', 'bpmn:Association', 0, 0, 0, 0, { source: tarea, target: nota, waypoints: [] })
    nota.incoming = [asoc]; tarea.outgoing = [asoc]
    const suelta = el('Nota_2', 'bpmn:TextAnnotation', 400.4, 50, 80, 40)
    const { ajustes } = leerAjustes(modelerCon([tarea, nota, suelta, asoc]), gen(geoBase()), {}, nuevasEditadas())
    expect(ajustes.notas).toEqual([
      { id: 'Nota_1', texto: 'ojo', w: 100, h: 30, ancla: 'Act_a', rx: 20, ry: 120 },
      { id: 'Nota_2', texto: '', w: 80, h: 40, x: 400, y: 50 },
    ])
  })
})

/* Fix round 1 de F5: mover un punto de quiebre deja tramos en diagonal, que el lector del documento no admite (una ruta
   guardada es ortogonal). La ruta se endereza en lugar de rechazar el cambio entero. */
describe('rutaOrtogonal', () => {
  it('una ruta ya ortogonal queda igual', () => {
    expect(rutaOrtogonal([[0, 0], [50, 0], [50, 40], [90, 40]])).toEqual([[0, 0], [50, 0], [50, 40], [90, 40]])
  })
  it('un tramo en diagonal se parte en un codo (primero horizontal) y quedan fuera los puntos repetidos', () => {
    expect(rutaOrtogonal([[0, 0], [30, 40], [30, 40], [90, 40]])).toEqual([[0, 0], [30, 0], [30, 40], [90, 40]])
  })
  it('lo que no cabe en una ruta guardada (más de TOPES.puntosRuta puntos, fuera de rango o menos de 2) no se guarda', () => {
    const larga = Array.from({ length: 80 }, (_, i): [number, number] => [i * 10, (i % 2) * 10])
    expect(rutaOrtogonal(larga)).toBeNull()
    expect(rutaOrtogonal([[0, 0], [2e5, 0]])).toBeNull()
    expect(rutaOrtogonal([[5, 5]])).toBeNull()
  })
  it('leerAjustes guarda la ruta tocada enderezada', () => {
    const s = el('S', 'bpmn:Task', 0, 0, 100, 80), t = el('T', 'bpmn:Task', 300, 0, 100, 80)
    const c = el('C', 'bpmn:SequenceFlow', 0, 0, 0, 0, { source: s, target: t, waypoints: [{ x: 100, y: 40 }, { x: 180, y: 90 }, { x: 300, y: 40 }] })
    const geo = geoBase({ conectores: { C: { puntos: [], src: 'S', tgt: 'T' } } })
    const ed = nuevasEditadas(); ed.rutas.add('C')
    const r = leerAjustes(modelerCon([s, t, c]), gen(geo), {}, ed)
    expect(r.ajustes.rutas.C.puntos).toEqual([[100, 40], [180, 40], [180, 90], [300, 90], [300, 40]])
  })
})
