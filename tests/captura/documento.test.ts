import { describe, it, expect } from 'vitest'
import { leerDocumento } from '@/lib/captura/documento'
import * as M from '@/lib/captura/modelo'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { Actividad, ProcesoDoc, TipoEvento, Version } from '@/lib/captura/tipos'
import { semillaPrototipo, grandePrototipo } from './_fixtures'

/* El documento de un proceso tal como llega a guardarProceso o sale de la base (§4.3). Un documento con
   otra forma dejaba el editor sin poder abrirse (Task 4.6c): `leerDocumento` lo lee campo a campo con los
   tipos de lib/captura/tipos.ts y anota en `descartes` todo lo que tuvo que tirar. Al guardar, un
   descarte es `estructura`. */

const semilla = (): ProcesoDoc => documentoDesdePrototipo(semillaPrototipo(), {})
const grande = (): ProcesoDoc => documentoDesdePrototipo(grandePrototipo(), {})
const conTobe = (): ProcesoDoc => { const d = semilla(); d.versiones.tobe = M.crearTobe(d.versiones.asis); return d }
const descartesDe = (x: unknown) => leerDocumento(x).descartes
/** La actividad de la versión que tiene eventos y ciclo («Investigar diferencias» en la semilla), con un
 *  formato con archivo para que las mutaciones tengan dónde tocar. */
function conTodo(m: Version): Actividad {
  const a = Object.values(m.actividades).find(x => x.eventos.length)!
  if (!a.formatos.length) a.formatos.push(M.nuevoFormato({ nombre: 'Planilla', archivo: { id: 'x', path: 'p/x.xlsx', nombre: 'x.xlsx', tipo: 't', tamano: 1 } }))
  return a
}

describe('leerDocumento: lo que el editor produce no pierde nada', () => {
  it('semilla, un proceso nuevo y uno con To-Be: sin descartes y sin cambios', () => {
    for (const d of [semilla(), M.nuevoDocumento('Nuevo'), conTobe()]) {
      const r = leerDocumento(structuredClone(d))
      expect(r.descartes).toEqual([])
      expect(r.documento).toEqual(d)
    }
  })
  it('el proceso grande: sin descartes, y lo único nuevo son campos que le faltaban (clase y porDefecto de salidas)', () => {
    const d = grande()
    const r = leerDocumento(structuredClone(d))
    expect(r.descartes).toEqual([])
    expect(r.documento).toMatchObject(d)
    const salidas = (x: ProcesoDoc) => x.versiones.asis.decisiones.flatMap(dd => dd.salidas)
    expect(salidas(r.documento).every(s => 'clase' in s && 'porDefecto' in s)).toBe(true)
    expect(leerDocumento(r.documento).documento).toEqual(r.documento)
  })
  it('lo que crean las funciones del modelo (actividad, evento de cada tipo, formato, decisión, fase, ciclos, contacto)', () => {
    const d = M.nuevoDocumento('Nuevo')
    const m = d.versiones.asis
    const f = M.nuevaFase(m, 'Fase A')
    const [k1, k2] = M.agregarActividades(m, f.id, ['Uno', 'Dos'])
    M.agregarActividades(m, null, ['Sin fase'])
    const a = m.actividades[k1]
    a.eventos = (Object.keys(M.TIPOS_EVENTO) as TipoEvento[]).map(t => M.nuevoEvento(t))
    a.formatos = [M.nuevoFormato({ nombre: 'Planilla', archivo: { id: 'x', path: 'procesos/p/x/planilla.xlsx', nombre: 'Planilla.xlsx', tipo: 'application/vnd.ms-excel', tamano: 10 } })]
    a.ciclo = { tipo: 'porCada', condicion: 'factura', paralelo: true }
    m.actividades[k2].ciclo = { tipo: 'repite', condicion: null }
    m.actividades[k2].tProceso = 'desconocido'; m.actividades[k2].tEspera = 0
    m.decisiones.push(M.nuevaDecision({ origen: k1 }))
    d.participantes.push(M.nuevoContacto(d))
    d.numSiguiente = 2
    d.versiones.tobe = M.crearTobe(m)
    const r = leerDocumento(structuredClone(d))
    expect(r.descartes).toEqual([])
    expect(r.documento).toEqual(d)
  })
  it('conserva lo que no conoce (p. ej. tareaBpmn y los ajustes del lienzo)', () => {
    const d = semilla() as ProcesoDoc & { extra: number }
    d.extra = 1
    const a = conTodo(d.versiones.asis) as Actividad & { tareaBpmn: string }
    a.tareaBpmn = 'manual'
    d.versiones.asis.diagrama = { v: 2, formas: { Task_x: { dx: 4, dy: -2 } }, etiquetas: { Gw: { dx: 1 } },
      rutas: { Flujo_1: { firma: 'a|b', puntos: [[0, 0], [10, 0]] } }, notas: [{ id: 'Nota_1', texto: 'ojo', ancla: null, x: 3 }] }
    const r = leerDocumento(structuredClone(d))
    expect(r.descartes).toEqual([])
    expect(r.documento).toEqual(d)
  })
  it('lo que falta no es un descarte: datos guardados antes de un campo', () => {
    const d = semilla() as unknown as Record<string, unknown>
    delete d.codigoDoc; delete d.numSiguiente; delete d.sesiones
    const m = (d.versiones as { asis: Record<string, unknown> }).asis
    delete m.diagrama
    const a = Object.values(m.actividades as Record<string, Record<string, unknown>>)[0]
    for (const k of ['relato', 'ciclo', 'origenClave', 'formatos', 'eventos', 'ejecucion']) delete a[k]
    expect(descartesDe(d)).toEqual([])
  })
})

/** Cada mutación deja un documento que el editor no puede pintar (o que un lector de la base no esperaría). */
const MALOS: [string, (d: ProcesoDoc) => void][] = (() => {
  const v = (d: ProcesoDoc) => d.versiones.asis as unknown as Record<string, unknown>
  const fase0 = (d: ProcesoDoc) => d.versiones.asis.fases[0] as unknown as Record<string, unknown>
  const act = (d: ProcesoDoc) => conTodo(d.versiones.asis) as unknown as Record<string, unknown>
  const dec0 = (d: ProcesoDoc) => d.versiones.asis.decisiones[0] as unknown as Record<string, unknown>
  const raiz = (d: ProcesoDoc) => d as unknown as Record<string, unknown>
  const lista: [string, (d: ProcesoDoc) => void][] = []
  for (const k of ['fases', 'sinFase', 'actividades', 'decisiones']) {
    lista.push(['versión sin ' + k, d => { delete v(d)[k] }])
    for (const x of [null, 'x', 5]) lista.push([k + ' = ' + JSON.stringify(x), d => { v(d)[k] = x }])
  }
  lista.push(['fases es un objeto', d => { v(d).fases = {} }], ['actividades es un array', d => { v(d).actividades = [] }],
    ['decisiones es un objeto', d => { v(d).decisiones = {} }], ['sinFase es un objeto', d => { v(d).sinFase = { 0: 'a' } }])
  lista.push(['una fase que no es un objeto', d => { (v(d).fases as unknown[]).push('x') }],
    ['fase.actividades no es un array', d => { fase0(d).actividades = 'a_descargar' }],
    ['fase.actividades con un número', d => { (fase0(d).actividades as unknown[]).push(5) }],
    ['fase.entregables no es un array', d => { fase0(d).entregables = 'x' }],
    ['fase.nombre no es texto', d => { fase0(d).nombre = 5 }],
    ['sinFase con null', d => { (v(d).sinFase as unknown[]).push(null) }])
  lista.push(['clave de fase que no existe', d => { d.versiones.asis.fases[0].actividades.push('k_no_existe') }],
    ['clave en sinFase que no existe', d => { d.versiones.asis.sinFase.push('k_no_existe') }],
    ['la misma actividad en dos fases', d => { d.versiones.asis.fases[1].actividades.push(d.versiones.asis.fases[0].actividades[0]) }],
    ['la misma actividad dos veces en una fase', d => { d.versiones.asis.fases[0].actividades.push(d.versiones.asis.fases[0].actividades[0]) }],
    ['una actividad en una fase y en sinFase', d => { d.versiones.asis.sinFase.push(d.versiones.asis.fases[0].actividades[0]) }])
  for (const k of ['constructor', '__proto__', 'toString', '__fin']) {
    lista.push(['actividad con clave reservada ' + k, d => {
      Object.defineProperty(d.versiones.asis.actividades, k, { value: M.nuevaActividad('X', { clave: k }), enumerable: true })
      d.versiones.asis.sinFase.push(k)
    }])
  }
  lista.push(['una actividad que no es un objeto', d => { (v(d).actividades as Record<string, unknown>).a_x = 'x' }],
    ['una actividad null', d => { (v(d).actividades as Record<string, unknown>).a_x = null }])
  for (const [k, x] of [['eventos', 5], ['eventos', {}], ['formatos', 'x'], ['formatos', {}], ['ciclo', 'x'], ['ciclo', []], ['nombre', 5],
    ['nombre', null], ['responsable', 5], ['tProceso', 'mucho'], ['tEspera', true], ['ejecucion', 'robot'], ['receptorExterno', 'no'],
    ['unidad', null], ['estado', 3], ['relato', {}], ['clave', 7]] as const) {
    lista.push(['actividad.' + k + ' = ' + JSON.stringify(x), d => { act(d)[k] = x }])
  }
  lista.push(['un evento null', d => { (act(d).eventos as unknown[]).push(null) }],
    ['un evento de tipo desconocido', d => { (act(d).eventos as unknown[]).push({ ...M.nuevoEvento('tiempo'), tipo: 'raro' }) }],
    ['evento.momento desconocido', d => { (act(d).eventos as Record<string, unknown>[])[0].momento = 'luego' }],
    ['evento.n en texto', d => { (act(d).eventos as Record<string, unknown>[])[0].n = '3' }],
    ['evento.interrumpe en texto', d => { (act(d).eventos as Record<string, unknown>[])[0].interrumpe = 'sí' }],
    ['un formato que no es objeto', d => { (act(d).formatos as unknown[]).push('x') }],
    ['formato.archivo en texto', d => { (act(d).formatos as Record<string, unknown>[])[0].archivo = 'x' }],
    ['formato.archivo.tamano en texto', d => { (act(d).formatos as Record<string, unknown>[])[0].archivo = { id: 'x', path: 'p', nombre: 'n', tipo: 't', tamano: '1' } }],
    ['ciclo.tipo desconocido', d => { act(d).ciclo = { tipo: 'siempre', condicion: null } }],
    ['ciclo.paralelo en texto', d => { act(d).ciclo = { tipo: 'porCada', condicion: null, paralelo: 'sí' } }])
  for (const [k, x] of [['salidas', null], ['salidas', 'x'], ['salidas', {}], ['contexto', 'x'], ['aceptados', 'x'], ['pregunta', 5], ['origen', 5], ['clave', null]] as const) {
    lista.push(['decisión.' + k + ' = ' + JSON.stringify(x), d => { dec0(d)[k] = x }])
  }
  lista.push(['una decisión null', d => { (v(d).decisiones as unknown[]).push(null) }],
    ['una salida null', d => { (dec0(d).salidas as unknown[]).push(null) }],
    ['salida.porDefecto en texto', d => { (dec0(d).salidas as Record<string, unknown>[])[0].porDefecto = 'sí' }],
    ['salida.destino es un número', d => { (dec0(d).salidas as Record<string, unknown>[])[0].destino = 3 }])
  for (const x of [null, 'x', 5, []]) lista.push(['diagrama = ' + JSON.stringify(x), d => { v(d).diagrama = x }])
  lista.push(['diagrama.notas no es un array', d => { v(d).diagrama = { notas: 'x' } }],
    ['una nota null', d => { v(d).diagrama = { notas: [null] } }],
    ['una nota sin id', d => { v(d).diagrama = { notas: [{ texto: 'x' }] } }],
    ['diagrama.formas en texto', d => { v(d).diagrama = { formas: 'x' } }],
    ['un ajuste de forma null', d => { v(d).diagrama = { formas: { Task_1: null } } }],
    ['un ajuste de forma con dx en texto', d => { v(d).diagrama = { formas: { Task_1: { dx: '4' } } } }],
    ['una ruta con puntos null', d => { v(d).diagrama = { rutas: { F_1: { firma: 'a|b', puntos: [null, [1, 2]] } } } }],
    ['una ruta sin firma', d => { v(d).diagrama = { rutas: { F_1: { puntos: [[0, 0], [1, 1]] } } } }],
    ['diagrama.v en texto', d => { v(d).diagrama = { v: '2' } }])
  // La ficha del proceso: el editor la pinta en Resumen y la usan el envío y el Word.
  for (const [k, x] of [['nombre', 5], ['nombre', null], ['objetivo', []], ['participantes', 'x'], ['participantes', [null]], ['referencias', {}],
    ['resultados', [1]], ['departamentos', 'Contabilidad'], ['inicio', 'x'], ['codigoDoc', 5], ['clienteExterno', 'sí'], ['numSiguiente', '6'],
    ['sesiones', [5]], ['preguntas', 'x']] as const) {
    lista.push(['proceso.' + k + ' = ' + JSON.stringify(x), d => { raiz(d)[k] = x }])
  }
  lista.push(['contacto.papel desconocido', d => { (d.participantes[0] as unknown as Record<string, unknown>).papel = 'jefe' }],
    ['contacto.num en texto', d => { (d.participantes[0] as unknown as Record<string, unknown>).num = '1' }],
    ['inicio.tipo desconocido', d => { raiz(d).inicio = { tipo: 'manual', detalle: null } }],
    ['referencia.tipo desconocido', d => { raiz(d).referencias = [{ id: 'r', codigo: null, nombre: 'x', tipo: 'norma', enlace: null }] }],
    ['pregunta.resuelta en texto', d => { raiz(d).preguntas = [{ id: 'q', texto: 'x', origen: '', resuelta: 'no', fecha: '' }] }])
  lista.push(['versiones.tobe en texto', d => { (raiz(d).versiones as Record<string, unknown>).tobe = 'x' }],
    ['versiones.asis null', d => { (raiz(d).versiones as Record<string, unknown>).asis = null }])
  return lista
})()

describe('leerDocumento: lo que no tiene la forma de tipos.ts queda en descartes', () => {
  it('el caso de la revisión: { versiones: { asis: {}, tobe: null } }', () => {
    expect(descartesDe({ versiones: { asis: {}, tobe: null } })).not.toEqual([])
  })
  it.each(MALOS)('%s', (_, mutar) => {
    const d = semilla()
    mutar(d)
    expect(descartesDe(JSON.parse(JSON.stringify(d)))).not.toEqual([])
  })
  it('lo mismo en el To-Be', () => {
    for (const [nombre, mutar] of MALOS.filter(([n]) => !n.startsWith('proceso.') && !n.startsWith('contacto.') && !n.startsWith('inicio.')
      && !n.startsWith('referencia.') && !n.startsWith('pregunta.') && !n.startsWith('versiones.'))) {
      const d = conTobe()
      const asis = d.versiones.asis
      d.versiones.asis = d.versiones.tobe!
      mutar(d)
      const malo = { ...d, versiones: { asis, tobe: d.versiones.asis } }
      expect(descartesDe(JSON.parse(JSON.stringify(malo))), nombre).not.toEqual([])
    }
  })
  it('lo que no es un documento', () => {
    for (const x of [undefined, null, 'x', 5, [], {}, { versiones: [] }, { versiones: { asis: [] } }]) expect(descartesDe(x)).not.toEqual([])
  })
})
