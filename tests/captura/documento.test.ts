import { describe, it, expect } from 'vitest'
import { leerDocumento, TOPES } from '@/lib/captura/documento'
import * as M from '@/lib/captura/modelo'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { Actividad, ProcesoDoc, TipoEvento, Version } from '@/lib/captura/tipos'
import { revisarDecision } from '@/lib/captura/secuencia'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { narrarActividad, narrarProceso } from '@/lib/captura/narrador'
import { anexosDe } from '@/lib/captura/anexos'
import { armarFotografia } from '@/lib/captura/fotografia'
import { personasDeSeleccion, reglasEnvio, seleccionInicial } from '@/lib/captura/aprobacion'
import { semillaPrototipo, grandePrototipo } from './_fixtures'
import { dentroDeTopes, procesoRealista } from './_procesos-grandes'
import { documentoParaGuardar } from '@/lib/data/procesos'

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

/** Ajustes del lienzo como los escribe `lienzo.js` del prototipo (formas, etiquetas v2, rutas tocadas y
 *  notas ancladas o sueltas), con ids como los de generarBPMN y bpmn-js. */
const DIAGRAMA_LIENZO = () => ({
  v: 2,
  formas: { Act_a_cuadre: { dx: 40, dy: -12, dw: 20 }, Entregable_a_cuadre: { dx: 10, dy: 0 }, Gw_d_cuadra: { dx: -8, dy: 4, dw: -2, dh: 0 } },
  etiquetas: { Gw_d_cuadra: { dx: 3, dy: -4 }, Flujo_1: { dx: 0, dy: 12 } },
  rutas: { Flujo_a_cargar_a_cuadre: { firma: '100,160,120,80|300,160,120,80', puntos: [[220, 200], [260, 200], [260, 240], [300, 240]] as [number, number][] } },
  notas: [{ id: 'TextAnnotation_0x1', texto: 'Ojo con el cierre', w: 150, h: 46, ancla: 'Act_a_cuadre', rx: 10, ry: -60 },
    { id: 'TextAnnotation_0x2', texto: '', w: 120, h: 40, x: 300, y: 80 }],
})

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
  it('los extras que el editor usa (tareaBpmn) y los ajustes del lienzo, como los escribe lienzo.js', () => {
    const d = semilla()
    conTodo(d.versiones.asis).tareaBpmn = 'bpmn:ManualTask'
    d.versiones.asis.actividades.a_descargar.tareaBpmn = null
    d.versiones.asis.diagrama = DIAGRAMA_LIENZO()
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

/* ---------- al cargar: un documento malo ya guardado se abre ---------- */

/** Lo que el editor y el servidor calculan de una versión al abrir, enviar o crear el To-Be. Si algo de
 *  esto lanza con un documento leído por `leerDocumento`, el proceso vuelve a quedar sin abrirse. */
function abrir(d: ProcesoDoc, vistas?: Set<string>) {
  const vista = M.conInfoDeVersiones(d, { asis: { numero: 1, estado: 'borrador' }, tobe: d.versiones.tobe ? { numero: 1, estado: 'borrador' } : null })
  const ficha = JSON.stringify({ ...vista, versiones: null })
  for (const m of [vista.versiones.asis, vista.versiones.tobe]) {
    if (!m) continue
    // La misma versión con la misma ficha ya se abrió (el recorrido de abajo toca una cosa a la vez).
    const clave = ficha + JSON.stringify(m) + (m === vista.versiones.tobe ? JSON.stringify(vista.versiones.asis) : '')
    if (vistas?.has(clave)) continue
    vistas?.add(clave)
    const seq = M.secuencia(m)
    m.decisiones.forEach(x => revisarDecision(x, seq))
    revisarDiagrama(vista, m, generarBPMN(vista, m))
    narrarProceso(vista, m, { anexos: anexosDe(m) })
    // El relato de un paso suelto (ficha «Así se lee»): narrarProceso ya recorre todos.
    const k0 = Object.keys(m.actividades)[0]
    if (k0) narrarActividad(vista, m, k0)
    M.avisos(vista, m); M.porPreguntar(m); M.roles(m); M.formatosDelModelo(m); M.fasesTablero(m)
    Object.values(m.actividades).forEach(a => { M.completitud(a); M.cambioFrenteAsis(vista.versiones.asis, m, a); a.eventos.forEach(e => M.fraseEvento(e)) })
    M.crearTobe(m)
    reglasEnvio(vista, m, seleccionInicial(vista.participantes, null), 0)
    personasDeSeleccion(vista, 'CBM', seleccionInicial(vista.participantes, null))
  }
  armarFotografia(d, 'asis', 1)
  M.sinInfoDeVersiones(vista)
}

/** Todas las rutas de un JSON (sin la raíz), en orden. */
function rutas(x: unknown, pre: (string | number)[] = []): (string | number)[][] {
  if (x === null || typeof x !== 'object') return []
  const hijos = Array.isArray(x) ? x.map((v, i) => [i, v] as const) : Object.entries(x)
  return hijos.flatMap(([k, v]) => [[...pre, k], ...rutas(v, [...pre, k])])
}
function conValor(doc: unknown, ruta: (string | number)[], valor: unknown): unknown {
  const d = structuredClone(doc)
  let o = d as Record<string | number, unknown>
  for (const k of ruta.slice(0, -1)) o = o[k] as Record<string | number, unknown>
  const ult = ruta[ruta.length - 1]
  if (valor === undefined) { if (Array.isArray(o)) o.splice(ult as number, 1); else delete o[ult] }
  else o[ult] = valor
  return d
}
const RAROS: unknown[] = [undefined, null, 'x', 5, true, [], {}, [null], [7], { x: 1 }, 'constructor']

describe('leerDocumento al cargar: cualquier documento malo se abre, y lo leído ya se puede guardar', () => {
  it('lo que no es un documento da uno vacío que se abre', () => {
    for (const x of [undefined, null, 'x', 5, [], {}, { versiones: null }, { versiones: { asis: {}, tobe: null } }]) {
      for (const conTobe of [false, true]) {
        const { documento } = leerDocumento(x, conTobe)
        expect(documento.versiones.asis).toEqual(M.nuevoModelo())
        expect(documento.versiones.tobe).toEqual(conTobe ? M.nuevoModelo() : null)
        expect(() => abrir(documento)).not.toThrow()
        expect(leerDocumento(documento).descartes).toEqual([])
      }
    }
  })
  it('el To-Be lo deciden las columnas: con numero_tobe existe (vacío si está roto), sin él no', () => {
    const d = conTobe()
    expect(leerDocumento(d, false).documento.versiones.tobe).toBeNull()
    expect(leerDocumento(d, true).documento.versiones.tobe).toEqual(d.versiones.tobe)
    for (const t of [null, undefined, 'x', [], 5]) {
      const malo = { ...semilla(), versiones: { asis: semilla().versiones.asis, tobe: t } }
      expect(leerDocumento(malo, true).documento.versiones.tobe).toEqual(M.nuevoModelo())
      expect(leerDocumento(malo, false).documento.versiones.tobe).toBeNull()
    }
  })
  it('las claves que el modelo no puede usar salen de fases y «Sin fase» (la primera aparición se queda)', () => {
    const d = semilla()
    const m = d.versiones.asis
    const [k0] = m.fases[0].actividades
    m.fases[0].actividades.push('k_no_existe', k0)
    m.fases[1].actividades.unshift(k0)
    m.sinFase.push('constructor', k0)
    const leido = leerDocumento(JSON.parse(JSON.stringify(d))).documento.versiones.asis
    expect(leido.fases.map(f => f.actividades)).toEqual(semilla().versiones.asis.fases.map(f => f.actividades))
    expect(leido.sinFase).toEqual(semilla().versiones.asis.sinFase)
  })
  it('una actividad guardada con una clave reservada se descarta (no llega a m.actividades)', () => {
    const d = JSON.parse(JSON.stringify(semilla()).replace('"a_descargar":{', '"constructor":{"x":1},"__proto__":{"y":2},"a_descargar":{'))
    const leido = leerDocumento(d).documento.versiones.asis
    expect(Object.keys(leido.actividades)).not.toContain('constructor')
    expect(Object.getPrototypeOf(leido.actividades)).toBe(Object.prototype)
    expect(() => abrir(leerDocumento(d).documento)).not.toThrow()
  })
  it('cada ruta de la semilla (y el To-Be entero), borrada o con cada valor raro: se abre, se puede guardar y leer dos veces da lo mismo', () => {
    const base = JSON.parse(JSON.stringify(conTobe()))
    const abiertos = new Set<string>(), vistas = new Set<string>()
    let casos = 0
    // El To-Be es una copia del As-Is con otras claves: basta con romperlo entero; sus rutas internas
    // repetirían las del As-Is (y el recorrido ya tarda decenas de segundos).
    for (const ruta of rutas(base).filter(r => !(r[0] === 'versiones' && r[1] === 'tobe' && r.length > 2))) {
      for (const valor of RAROS) {
        const malo = conValor(base, ruta, valor)
        const { documento } = leerDocumento(malo, true)
        const donde = ruta.join('.') + ' = ' + JSON.stringify(valor)
        // Muchas mutaciones se leen igual (otro tipo → el vacío): cada documento distinto se abre una vez.
        const clave = JSON.stringify(documento)
        if (!abiertos.has(clave)) {
          abiertos.add(clave)
          try { abrir(documento, vistas) } catch (e) { throw new Error(donde + ': ' + String(e)) }
        }
        expect(leerDocumento(documento).descartes, donde).toEqual([])
        // Determinista en las versiones: la guardia de la versión bloqueada compara dos lecturas.
        expect(leerDocumento(malo, true).documento.versiones, donde).toEqual(documento.versiones)
        expect(leerDocumento(documento, true).documento.versiones, donde).toEqual(documento.versiones)
        casos++
      }
    }
    expect(casos).toBeGreaterThan(4000)
  }, 300_000)
})

/* ---------- documentos hostiles (revisión adversarial de la 4.6c, spec §5.3) ---------- */

/** Un objeto anidado `n` niveles (como el que colgaba la serialización del RSC). */
function anidado(n: number): unknown {
  let x: unknown = 'fondo'
  for (let i = 0; i < n; i++) x = { a: x }
  return x
}
/** Congela todo el árbol: leer no puede modificar lo que lee (la versión bloqueada se escribe en crudo). */
function congelar<T>(x: T): T {
  if (x !== null && typeof x === 'object') { Object.values(x).forEach(congelar); Object.freeze(x) }
  return x
}
/** Una semilla con todo lo que el lector conoce: diagrama, tareaBpmn, ciclo con paralelo, formato con archivo, To-Be. */
function rica(): ProcesoDoc {
  const d = conTobe()
  d.versiones.asis.diagrama = DIAGRAMA_LIENZO()
  conTodo(d.versiones.asis).tareaBpmn = 'bpmn:SendTask'
  return d
}
/** JSON.parse conserva `"__proto__"` como clave propia, que es lo que trae un PATCH. */
const conProtoPropio = (json: string): unknown => JSON.parse(json)
/** Las rutas (con la raíz) de los objetos del documento que no son arrays. */
const objetosDe = (x: unknown): (string | number)[][] => [[] as (string | number)[], ...rutas(x)].filter(r => {
  let o: unknown = x
  for (const k of r) o = (o as Record<string | number, unknown>)[k]
  return o !== null && typeof o === 'object' && !Array.isArray(o)
})
/** Define una clave propia (también `__proto__`) en el objeto de la ruta `r` de una copia de `base`. */
function conClave(base: unknown, r: (string | number)[], k: string, v: unknown): unknown {
  const d = structuredClone(base)
  let o = d as Record<string | number, unknown>
  for (const p of r) o = o[p] as Record<string | number, unknown>
  Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true })
  return conProtoPropio(JSON.stringify(d))
}

describe('lista blanca: lo que el lector no conoce se descarta (spec §5.3)', () => {
  it('una clave desconocida en cada objeto del documento es un descarte y no sale', () => {
    // En los mapas por id (actividades, formas, etiquetas, rutas) una clave nueva es una entrada nueva:
    // lo que no sale es su campo desconocido.
    const base = rica()
    for (const r of objetosDe(base)) {
      const { documento, descartes } = leerDocumento(conClave(base, r, 'zzz_desconocida', { zzz_campo: 1 }), true)
      const donde = r.join('.') || '(raíz)'
      expect(descartes, donde).not.toEqual([])
      expect(JSON.stringify(documento), donde).not.toContain('zzz_campo')
    }
  })
  it('C1 · tareaBpmn: solo null o un tipo especial de generarBPMN; constructor/__proto__/toString se descartan y el proceso se abre', () => {
    for (const ok of [null, 'bpmn:ManualTask', 'bpmn:SendTask', 'bpmn:ReceiveTask', 'bpmn:BusinessRuleTask'] as const) {
      const d = semilla(); d.versiones.asis.actividades.a_cuadre.tareaBpmn = ok
      expect(descartesDe(d), String(ok)).toEqual([])
    }
    for (const malo of ['constructor', '__proto__', 'toString', 'bpmn:Task', 'manual', 5, {}]) {
      const json = JSON.stringify(semilla()).replace('"clave":"a_cuadre",', '"clave":"a_cuadre","tareaBpmn":' + JSON.stringify(malo) + ',')
      const r = leerDocumento(conProtoPropio(json))
      expect(r.descartes, String(malo)).not.toEqual([])
      expect(r.documento.versiones.asis.actividades.a_cuadre, String(malo)).not.toHaveProperty('tareaBpmn')
      expect(() => abrir(r.documento), String(malo)).not.toThrow()
    }
  })
  it('I1 · __proto__ como clave propia en cualquier nivel es un descarte y no cambia ningún prototipo', () => {
    const base = rica()
    for (const r of objetosDe(base)) {
      const { documento, descartes } = leerDocumento(conClave(base, r, '__proto__', { dx: 1e300, nombre: 'x' }), true)
      const donde = r.join('.') || '(raíz)'
      expect(descartes, donde).not.toEqual([])
      const fuera = JSON.stringify(documento)
      expect(fuera, donde).not.toContain('__proto__')
      for (const ruta of objetosDe(JSON.parse(fuera))) {
        let x: unknown = documento
        for (const k of ruta) x = (x as Record<string | number, unknown>)[k]
        expect(Object.getPrototypeOf(x), donde + ' → ' + ruta.join('.')).toBe(Object.prototype)
      }
    }
  })
  it('C3 · un anidamiento de 2500 niveles (en una clave desconocida o en una conocida) no llega a lo leído', () => {
    const poner: ((d: Record<string, unknown>) => void)[] = [
      d => { d.basura = anidado(2500) },
      d => { (d.versiones as { asis: Record<string, unknown> }).asis.basura = anidado(2500) },
      d => { d.participantes = [anidado(2500)] },
      d => { (d.versiones as { asis: Record<string, unknown> }).asis.diagrama = { formas: { X: anidado(2500) } } },
    ]
    for (const p of poner) {
      const d = semilla() as unknown as Record<string, unknown>
      p(d)
      const r = leerDocumento(d)
      expect(r.descartes).not.toEqual([])
      expect(JSON.stringify(r.documento).length).toBeLessThan(JSON.stringify(semilla()).length + 2000)
    }
  })
  it('I2 · leer no modifica lo que lee (tampoco los ajustes del diagrama con otro tipo)', () => {
    const d = rica() as unknown as { versiones: { asis: { diagrama: Record<string, unknown> } } }
    d.versiones.asis.diagrama.formas = { Act_a_descargar: { dx: 'texto', dy: 10 }, Act_a_cargar: { dw: 1e9, zz: 1 } }
    d.versiones.asis.diagrama.notas = [{ id: 'N', w: 'ancho', h: 1e9, extra: true }]
    const antes = JSON.stringify(d)
    expect(() => leerDocumento(congelar(d), true)).not.toThrow()
    expect(JSON.stringify(d)).toBe(antes)
  })
  it('I3 · un texto de más de 50 000 caracteres en un campo conocido es un descarte; 50 000 justos pasan', () => {
    const justo = 'x'.repeat(50_000), largo = 'x'.repeat(50_001)
    const casos: [string, (d: ProcesoDoc, t: string) => void][] = [
      ['objetivo', (d, t) => { d.objetivo = t }],
      ['actividad.relato', (d, t) => { d.versiones.asis.actividades.a_cuadre.relato = t }],
      ['sesión.notas', (d, t) => { d.sesiones[0].notas = t }],
      ['resultados[]', (d, t) => { d.resultados.push(t) }],
      ['nota del diagrama', (d, t) => { d.versiones.asis.diagrama = { notas: [{ id: 'N', texto: t }] } }],
    ]
    for (const [nombre, poner] of casos) {
      const ok = semilla(); poner(ok, justo)
      expect(descartesDe(ok), nombre).toEqual([])
      const malo = semilla(); poner(malo, largo)
      const r = leerDocumento(malo)
      expect(r.descartes, nombre).not.toEqual([])
      expect(JSON.stringify(r.documento), nombre).not.toContain(largo)
    }
  })
  it('un id o una clave de más de 200 caracteres es un descarte', () => {
    const d = semilla(); d.versiones.asis.fases[0].id = 'f'.repeat(201)
    expect(descartesDe(d)).not.toEqual([])
    const e = semilla(); e.versiones.asis.fases[0].id = 'f'.repeat(200)
    expect(descartesDe(e)).toEqual([])
  })
})

describe('menores de la revisión adversarial', () => {
  it('actividad.clave se fuerza a la clave del mapa (distinta es un descarte)', () => {
    const d = semilla(); d.versiones.asis.actividades.a_cuadre.clave = 'otra'
    const r = leerDocumento(d)
    expect(r.descartes).not.toEqual([])
    expect(r.documento.versiones.asis.actividades.a_cuadre.clave).toBe('a_cuadre')
    const p = leerDocumento(conProtoPropio(JSON.stringify(semilla()).replace('"clave":"a_cuadre"', '"clave":"__proto__"')))
    expect(p.documento.versiones.asis.actividades.a_cuadre.clave).toBe('a_cuadre')
  })
  it('verif vacío cuenta como ausente (uno nuevo, sin descarte); uno con otra forma es un descarte', () => {
    const d = semilla(); d.participantes[0].verif = ''
    const r = leerDocumento(d)
    expect(r.descartes).toEqual([])
    expect(r.documento.participantes[0].verif).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
    for (const malo of ['abc', 'P3G', 'P3GMX', 'P3G0', 5]) {
      const x = semilla(); (x.participantes[0] as unknown as Record<string, unknown>).verif = malo
      const rx = leerDocumento(x)
      expect(rx.descartes, String(malo)).not.toEqual([])
      expect(rx.documento.participantes[0].verif, String(malo)).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/)
    }
  })
  it('num y numSiguiente: enteros ≥ 0 y razonables (aprobacion_enviar los convierte a int)', () => {
    for (const malo of [-1, 1.5, 1e308, 2 ** 31, '3']) {
      const a = semilla(); (a.participantes[0] as unknown as Record<string, unknown>).num = malo
      expect(descartesDe(a), 'num ' + malo).not.toEqual([])
      const b = semilla() as unknown as Record<string, unknown>; b.numSiguiente = malo
      expect(descartesDe(b), 'numSiguiente ' + malo).not.toEqual([])
    }
    const ok = semilla(); ok.participantes[0].num = 0; ok.numSiguiente = 1_000_000
    expect(descartesDe(ok)).toEqual([])
  })
})

/** Topes del diagrama (spec §5.3): |dx|, |dy| ≤ 1e5; |dw|, |dh| ≤ 1e4; notas: |x|, |y|, |rx|, |ry| ≤ 1e5 y
 *  0 ≤ w, h ≤ 1e4, hasta 500; rutas: de 2 a 1000 puntos [x, y] con |x|, |y| ≤ 1e5. */
describe('C2 · los números del diagrama están acotados', () => {
  const conDiagrama = (diagrama: unknown) => {
    const d = semilla() as unknown as { versiones: { asis: { diagrama: unknown } } }
    d.versiones.asis.diagrama = diagrama
    return d
  }
  const pasan: [string, unknown][] = [
    ['dx = 1e5', { formas: { A: { dx: 1e5, dy: -1e5 } } }], ['dw = 1e4', { formas: { A: { dw: 1e4, dh: -1e4 } } }],
    ['etiqueta dx = -1e5', { etiquetas: { A: { dx: -1e5, dy: 1e5 } } }],
    ['nota 1e4 × 1e4 en 1e5', { notas: [{ id: 'N', w: 1e4, h: 1e4, x: 1e5, y: -1e5, rx: 1e5, ry: -1e5 }] }],
    [TOPES.notas + ' notas', { notas: Array.from({ length: TOPES.notas }, (_, i) => ({ id: 'N' + i })) }],
    ['ruta ortogonal de 100 puntos en 1e5', { rutas: { F: { firma: 'a|b', puntos: Array.from({ length: 100 }, (_, j) => [Math.floor((j + 1) / 2) % 2 ? 1e5 : -1e5, Math.floor(j / 2) % 2 ? 1e5 : -1e5]) } } }],
  ]
  const fuera: [string, unknown][] = [
    ['dx = 1e300', { formas: { Inicio: { dx: 1e300 } } }], ['dx = 100001', { formas: { A: { dx: 100_001 } } }],
    ['dy = -1e6', { formas: { A: { dy: -1e6 } } }], ['dw = 1e9', { formas: { Act_x: { dw: 1e9 } } }],
    ['dw = 10001', { formas: { A: { dw: 10_001 } } }], ['dh = 1e6', { formas: { A: { dh: 1e6 } } }],
    ['etiqueta dy = 2^53', { etiquetas: { A: { dy: 2 ** 53 } } }], ['etiqueta dx en texto', { etiquetas: { A: { dx: '3' } } }],
    ['nota w = 1e7', { notas: [{ id: 'n', w: 1e7, h: 1e4 }] }], ['nota h = 10001', { notas: [{ id: 'n', h: 10_001 }] }],
    ['nota w < 0', { notas: [{ id: 'n', w: -1 }] }], ['nota x = 1e300', { notas: [{ id: 'n', x: 1e300 }] }],
    ['nota rx = -1e6', { notas: [{ id: 'n', rx: -1e6 }] }], ['nota ry = 1e6', { notas: [{ id: 'n', ry: 1e6 }] }],
    ['nota y = 1e6', { notas: [{ id: 'n', y: 1e6 }] }], ['nota w en texto', { notas: [{ id: 'n', w: '100' }] }],
    ['nota ancla constructor', { notas: [{ id: 'n', ancla: 'constructor' }] }],
    ['nota con un id que no es un id XML', { notas: [{ id: 'N"><bpmn:x a="' }] }],
    [(TOPES.notas + 1) + ' notas', { notas: Array.from({ length: TOPES.notas + 1 }, (_, i) => ({ id: 'N' + i })) }],
    ['ruta con un punto fuera', { rutas: { F: { firma: 'a|b', puntos: [[0, 0], [1e6, 0]] } } }],
    ['ruta de 101 puntos', { rutas: { F: { firma: 'a|b', puntos: Array.from({ length: 101 }, (_, i) => [i, 0]) } } }],
    ['ruta con un tramo diagonal', { rutas: { F: { firma: 'a|b', puntos: [[0, 0], [10, 0], [20, 30]] } } }],
    ['ruta en zigzag diagonal (N1)', { rutas: { F: { firma: 'a|b', puntos: Array.from({ length: 100 }, (_, i) => [i % 2 ? 99_000 : -99_000, i % 2 ? -99_000 : 99_000]) } } }],
    ['ruta de 1 punto', { rutas: { F: { firma: 'a|b', puntos: [[0, 0]] } } }],
    ['punto de 3 números', { rutas: { F: { firma: 'a|b', puntos: [[0, 0, 0], [1, 1]] } } }],
    ['v = 1e300', { v: 1e300 }], ['v = 2.5', { v: 2.5 }],
  ]
  it.each(pasan)('pasa: %s', (_, diagrama) => { expect(descartesDe(conDiagrama(diagrama))).toEqual([]) })
  it.each(fuera)('fuera de rango, descarte: %s', (_, diagrama) => { expect(descartesDe(conDiagrama(diagrama))).not.toEqual([]) })
})

describe('origenClave: null o una clave de actividad', () => {
  it('constructor, __proto__ o un número son un descarte', () => {
    for (const malo of ['constructor', 'toString', 5]) {
      const d = semilla(); (d.versiones.asis.actividades.a_cuadre as unknown as Record<string, unknown>).origenClave = malo
      expect(descartesDe(d), String(malo)).not.toEqual([])
    }
    const ok = semilla(); ok.versiones.asis.actividades.a_cuadre.origenClave = 'a_algo'
    expect(descartesDe(ok)).toEqual([])
  })
})

/** Documentos hostiles: los de la revisión y los del recorrido de abajo. Abrir cada uno (todo lo que hace
 *  el editor y el envío) tiene que tardar poco: C2 era un DoS (bloqueaba el event loop del servidor). */
const TOPE_MS = 500
const conAsis = (asis: Record<string, unknown>): unknown => ({ ...semilla(), versiones: { asis: { ...semilla().versiones.asis, ...asis }, tobe: null } })

describe('documentos hostiles: se abren rápido y sin lanzar', () => {
  it('los casos de la revisión (C1, C2, C3, I1) se leen y abren cada uno en menos de ' + TOPE_MS + ' ms', () => {
    const casos: [string, unknown][] = [
      ['tareaBpmn constructor', conProtoPropio(JSON.stringify(semilla()).replace('"clave":"a_cuadre",', '"clave":"a_cuadre","tareaBpmn":"constructor",'))],
      ['dx 1e300', conAsis({ diagrama: { formas: { Inicio: { dx: 1e300 } } } })],
      ['nota 1e7 × 1e4', conAsis({ diagrama: { notas: [{ id: 'n', w: 1e7, h: 1e4 }] } })],
      ['dw 1e9', conAsis({ diagrama: { formas: { Act_a_cuadre: { dw: 1e9 } } } })],
      ['dw/dh 1e6', conAsis({ diagrama: { formas: { Act_a_cuadre: { dw: 1e6, dh: 1e6 } } } })],
      ['2500 niveles', conAsis({ basura: anidado(2500) })],
      ['__proto__ en formas', conProtoPropio('{"versiones":{"asis":{"fases":[],"sinFase":[],"actividades":{},"decisiones":[],"diagrama":{"formas":{"__proto__":{"dx":1e300}}}},"tobe":null}}')],
      ['todo al tope', conAsis({ diagrama: {
        formas: Object.fromEntries(Object.keys(semilla().versiones.asis.actividades).map(k => ['Act_' + k, { dx: 1e5, dy: 1e5, dw: 1e4, dh: 1e4 }])),
        notas: Array.from({ length: 500 }, (_, i) => ({ id: 'N' + i, w: 1e4, h: 1e4, x: (i % 10) * 1e4, y: Math.floor(i / 10) * 1e4 })) } })],
    ]
    for (const [nombre, x] of casos) {
      const t0 = performance.now()
      const { documento } = leerDocumento(x, false)
      abrir(documento)
      const ms = performance.now() - t0
      console.log('[tiempo] ' + nombre + ': ' + Math.round(ms) + ' ms')
      expect(ms, nombre + ': ' + Math.round(ms) + ' ms').toBeLessThan(TOPE_MS)
    }
  }, 60_000)
  it('recorrido hostil: claves nuevas en cada objeto y números extremos en cada número del diagrama', () => {
    const base = JSON.parse(JSON.stringify(rica())) as unknown
    const valoresClave: [string, unknown][] = [['tareaBpmn', 'constructor'], ['__proto__', { dx: 1e300 }], ['constructor', 1], ['x', anidado(300)]]
    const extremos = [1e300, -1e300, 2 ** 53, 100_001, 1e6]
    let lento = 0, casos = 0
    const medir = (malo: unknown, donde: string) => {
      const t0 = performance.now()
      const { documento } = leerDocumento(malo, true)
      try { abrir(documento) } catch (e) { throw new Error(donde + ': ' + String(e)) }
      lento = Math.max(lento, performance.now() - t0)
      expect(leerDocumento(documento).descartes, donde).toEqual([])
      expect(leerDocumento(documento, true).documento.versiones, donde).toEqual(documento.versiones)
      casos++
    }
    for (const r of objetosDe(base).filter(x => !(x[0] === 'versiones' && x[1] === 'tobe' && x.length > 2))) {
      for (const [k, v] of valoresClave) medir(conClave(base, r, k, v), (r.join('.') || '(raíz)') + '.' + k)
    }
    for (const r of rutas(base).filter(x => x[0] === 'versiones' && x[2] === 'diagrama')) {
      let o: unknown = base
      for (const p of r) o = (o as Record<string | number, unknown>)[p]
      if (typeof o !== 'number') continue
      for (const v of extremos) medir(conValor(base, r, v), r.join('.') + ' = ' + v)
    }
    console.log('[tiempo] recorrido hostil: ' + casos + ' casos, el más lento ' + Math.round(lento) + ' ms')
    expect(casos).toBeGreaterThan(300)
    expect(lento, 'el más lento: ' + Math.round(lento) + ' ms').toBeLessThan(TOPE_MS)
  }, 300_000)
})

describe('ronda 3 de la revisión adversarial', () => {
  it('N-I2 · un texto demasiado largo o un número fuera de rango se rotula «fuera de tope», no «otro tipo»', () => {
    const d = semilla(); d.objetivo = 'x'.repeat(50_001)
    const r = leerDocumento(d).descartes
    expect(r.join(' | ')).toMatch(/objetivo: fuera de tope/)
    expect(r.join(' | ')).not.toMatch(/otro tipo/)
    const e = semilla() as unknown as { versiones: { asis: { diagrama: unknown } } }
    e.versiones.asis.diagrama = { formas: { A: { dx: 1e300 } } }
    expect(leerDocumento(e).descartes.join(' | ')).toMatch(/dx: fuera de tope/)
    const f = semilla(); (f as unknown as Record<string, unknown>).objetivo = 5
    expect(leerDocumento(f).descartes.join(' | ')).toMatch(/objetivo: otro tipo/)
  })
  it('una fase con id «__sin» (el de la columna «Sin fase») es un descarte', () => {
    const d = semilla(); d.versiones.asis.fases[0].id = '__sin'
    const r = leerDocumento(d)
    expect(r.descartes).not.toEqual([])
    expect(r.documento.versiones.asis.fases[0].id).not.toBe('__sin')
  })
})

/** Topes de cantidad (spec §5.3): los que suman formas al diagrama, tan bajos como para que el SVG de envío del documento
 *  con todo al tope quepa en 2 MB con margen (Task 7.4b y el punto medio de su fix round 1). Al guardar, pasarse es
 *  estructura; al cargar, se recorta a los primeros, y el aviso dice que es un tope. */
describe('las cantidades tienen tope', () => {
  const casos: [string, number, (d: ProcesoDoc, n: number) => void, (d: ProcesoDoc) => number][] = [
    ['actividades', 285, (d, n) => {
      const m = d.versiones.asis
      for (let i = Object.keys(m.actividades).length; i < n; i++) { const k = 'a_x' + i; m.actividades[k] = M.nuevaActividad('X', { clave: k }); m.sinFase.push(k) }
    }, d => Object.keys(d.versiones.asis.actividades).length],
    // Fix round 1 de la 7.4b (m3): el de una actividad (10) es menor que el de la versión (40), así que muerde solo: aquí la
    // versión lleva solo los de esta actividad (los de la semilla en otras se quitan) y no llega a su tope.
    ['eventos de una actividad', 10, (d, n) => { Object.values(d.versiones.asis.actividades).forEach(x => { x.eventos = [] }); const a = d.versiones.asis.actividades.a_cuadre; a.eventos = Array.from({ length: n }, (_, i) => ({ ...M.nuevoEvento('tiempo'), id: 'e' + i })) },
      d => d.versiones.asis.actividades.a_cuadre.eventos.length],
    ['eventos de una versión', 40, (d, n) => {
      const m = d.versiones.asis
      Object.values(m.actividades).forEach(a => { a.eventos = [] })
      const p = TOPES.eventosPorActividad
      for (let i = 0; i < Math.ceil(n / p); i++) { const k = 'a_e' + i; m.actividades[k] = M.nuevaActividad('E', { clave: k, eventos: Array.from({ length: Math.min(p, n - i * p) }, (_, j) => ({ ...M.nuevoEvento('aviso'), id: 'e' + j })) }); m.sinFase.push(k) }
    }, d => Object.values(d.versiones.asis.actividades).reduce((t, a) => t + a.eventos.length, 0)],
    ['formatos de una actividad', 50, (d, n) => { d.versiones.asis.actividades.a_cuadre.formatos = Array.from({ length: n }, (_, i) => M.nuevoFormato({ id: 'fm' + i, nombre: 'F' + i })) },
      d => d.versiones.asis.actividades.a_cuadre.formatos.length],
    ['decisiones', 30, (d, n) => { d.versiones.asis.decisiones = Array.from({ length: n }, (_, i) => M.nuevaDecision({ clave: 'd' + i, origen: 'a_cuadre' })) },
      d => d.versiones.asis.decisiones.length],
    ['salidas de una decisión', 4, (d, n) => { d.versiones.asis.decisiones[0].salidas = Array.from({ length: n }, () => ({ condicion: 'c', destino: null, porDefecto: false, clase: null })) },
      d => d.versiones.asis.decisiones[0].salidas.length],
    ['notas del diagrama', 10, (d, n) => { d.versiones.asis.diagrama = { notas: Array.from({ length: n }, (_, i) => ({ id: 'TextAnnotation_' + i, texto: 'Nota ' + i })) } },
      d => (d.versiones.asis.diagrama.notas ?? []).length],
    ['fases', 1000, (d, n) => { const m = d.versiones.asis; for (let i = m.fases.length; i < n; i++) m.fases.push({ ...M.nuevaFase(M.nuevoModelo()), id: 'f' + i }) },
      d => d.versiones.asis.fases.length],
    ['contactos', 1000, (d, n) => { d.participantes = Array.from({ length: n }, (_, i) => ({ ...M.nuevoContacto(d), id: 'u' + i, num: i + 1 })); d.numSiguiente = n + 1 },
      d => d.participantes.length],
    ['sesiones', 1000, (d, n) => { d.sesiones = Array.from({ length: n }, (_, i) => ({ id: 's' + i, fecha: '', participantes: [], notas: '' })) }, d => d.sesiones.length],
    ['preguntas', 1000, (d, n) => { d.preguntas = Array.from({ length: n }, (_, i) => ({ id: 'q' + i, texto: '', origen: '', resuelta: false, fecha: '' })) }, d => d.preguntas.length],
    ['referencias', 1000, (d, n) => { d.referencias = Array.from({ length: n }, (_, i) => ({ id: 'r' + i, codigo: null, nombre: '', tipo: 'otra', enlace: null })) }, d => d.referencias.length],
    ['resultados', 1000, (d, n) => { d.resultados = Array.from({ length: n }, (_, i) => 'r' + i) }, d => d.resultados.length],
    ['departamentos', 1000, (d, n) => { d.departamentos = Array.from({ length: n }, (_, i) => 'd' + i) }, d => d.departamentos.length],
  ]
  it.each(casos)('%s: %i pasan; uno más es «fuera de tope» y al cargar se recorta', (_, tope, poner, contar) => {
    const ok = semilla(); poner(ok, tope)
    expect(descartesDe(ok)).toEqual([])
    const malo = semilla(); poner(malo, tope + 1)
    const r = leerDocumento(malo)
    expect(r.descartes.join(' | ')).toMatch(/fuera de tope/)
    expect(contar(r.documento)).toBe(tope)
  })
})

/** Task 7.4b: los topes bajaron (de 500 a 285 actividades, de 500 a 30 decisiones, de 20 a 4 salidas, de 2000 a 40 eventos
 *  por versión, de 500 a 10 por actividad y de 500 a 10 notas). Un proceso guardado con los de antes, legítimo entonces, se
 *  abre igual: el lector lo recorta a los primeros, como a cualquier documento fuera de tope; el diagrama y su revisión se
 *  calculan, y lo cargado se puede guardar (seguir editando). Una versión en revisión o aprobada no se recorta en la base: se
 *  escribe en crudo (§5.4). */
describe('un documento guardado con los topes de antes (Task 7.4b)', () => {
  const conTopesDeAntes = (): ProcesoDoc => {
    const d = procesoRealista(300)                       // 300 actividades, 60 decisiones y 50 eventos
    const m = d.versiones.asis
    Object.values(m.actividades).slice(0, 30).forEach((a, i) => a.eventos.push({ ...M.nuevoEvento('hito'), id: 'e_h' + i }))
    m.decisiones[0].salidas = Array.from({ length: 6 }, (_, j) => ({ condicion: 'Caso ' + j, destino: 'a_' + String(j + 1).padStart(4, '0'), porDefecto: j === 0, clase: null }))
    m.diagrama = { v: 2, notas: Array.from({ length: 15 }, (_, i) => ({ id: 'TextAnnotation_' + i, texto: 'Nota ' + i, x: 100 + i * 10, y: 100 })) }
    return d
  }
  const eventos = (m: Version) => Object.values(m.actividades).reduce((t, a) => t + a.eventos.length, 0)

  it('se abre con los primeros de cada lista, hasta los topes de ahora', () => {
    const d = conTopesDeAntes()
    const r = leerDocumento(JSON.parse(JSON.stringify(d)))
    const m = r.documento.versiones.asis
    expect(Object.keys(m.actividades)).toEqual(Object.keys(d.versiones.asis.actividades).slice(0, TOPES.actividades))
    expect(m.decisiones.map(x => x.clave)).toEqual(d.versiones.asis.decisiones.slice(0, TOPES.decisiones).map(x => x.clave))
    expect(m.decisiones[0].salidas.map(s => s.condicion)).toEqual(['Caso 0', 'Caso 1', 'Caso 2', 'Caso 3'].slice(0, TOPES.salidasPorDecision))
    expect(eventos(m)).toBe(TOPES.eventosPorVersion)
    expect(((m.diagrama.notas ?? []) as { id: string }[]).map(n => n.id)).toEqual(Array.from({ length: TOPES.notas }, (_, i) => 'TextAnnotation_' + i))
    // Lo único que se pierde es lo que pasa de un tope (y, en las fases, las actividades que ya no están).
    expect(r.descartes.length).toBeGreaterThan(0)
    expect(r.descartes.filter(x => !/fuera de tope|actividad que no existe/.test(x))).toEqual([])
  })

  it('se pinta (diagrama y revisión) y lo cargado se guarda', () => {
    const { documento } = leerDocumento(JSON.parse(JSON.stringify(conTopesDeAntes())))
    const g = generarBPMN(documento, documento.versiones.asis)
    expect(g.xml).not.toBeNull()
    expect(() => revisarDiagrama(documento, documento.versiones.asis, g)).not.toThrow()
    expect(documentoParaGuardar(documento)).toMatchObject({ ok: true })
  })

  /* Fix round 1 (m4): lo que apunta a algo que el recorte quita se suelta al cargar (spec §5.3). La decisión que sale de
     una actividad recortada se queda, sin origen («decisión sin actividad de origen: ubícala», como al borrar una
     actividad); la salida, el evento y el origen del To-Be que van a una recortada quedan sin destino; y la nota anclada
     a una forma que el recorte quitó (la tarea o el entregable de una actividad recortada, sus eventos, un evento o una
     decisión de más) queda suelta, en la posición que tenía guardada. Lo que apunta a algo que se queda no se toca. */
  describe('lo que apuntaba a algo recortado se suelta (fix round 1, m4)', () => {
    const conReferencias = () => {
      const d = conTopesDeAntes()
      const m = d.versiones.asis
      const claves = Object.keys(m.actividades)
      const fuera = claves[TOPES.actividades + 3], dentro = claves[3]        // la 4.ª de más se recorta; a_0003 se queda
      const decFuera = m.decisiones[TOPES.decisiones].clave                // una decisión de más: se recorta
      m.decisiones[1].origen = fuera                                         // una decisión que se queda, desde la recortada
      m.decisiones[2].salidas[0].destino = fuera                             // y una salida hacia ella
      m.actividades[dentro].eventos.unshift({ ...M.nuevoEvento('limite'), id: 'e_va', destino: fuera })
      // La primera actividad, con un evento más que su tope: el último (e_x9) se recorta.
      m.actividades[claves[0]].eventos.push(...Array.from({ length: TOPES.eventosPorActividad }, (_, i) => ({ ...M.nuevoEvento('tiempo'), id: 'e_x' + i })))
      // e_m0283: el mensaje de a_0283, que se queda, pero sus eventos pasan del tope de la versión; e_m0293, el de la recortada.
      const anclas: Record<string, string> = {
        tarea: 'Act_' + fuera, entregable: 'Entregable_' + fuera, eventoDeLaRecortada: 'Ev_e_m0293', eventoDeMas: 'Ev_e_m0283',
        eventoDeMasEnLaActividad: 'Ev_e_x' + (TOPES.eventosPorActividad - 1),
        decisionDeMas: 'Dec_' + decFuera, decisionSuelta: 'Dec_' + m.decisiones[1].clave, queda: 'Act_' + dentro,
      }
      m.diagrama = { v: 2, notas: Object.entries(anclas).map(([id, ancla], i) => ({ id: 'Nota_' + id, texto: 'Ojo', ancla, rx: 10, ry: -40, x: 100 + i * 10, y: 80 })) }
      d.versiones.tobe = { ...M.nuevoModelo(), actividades: {
        t_1: M.nuevaActividad('Viene de la recortada', { clave: 't_1', origenClave: fuera }),
        t_2: M.nuevaActividad('Viene de una que se queda', { clave: 't_2', origenClave: dentro }),
      }, sinFase: ['t_1', 't_2'] }
      return { d, fuera, dentro, anclas }
    }
    const notasDe = (m: Version) => (m.diagrama.notas ?? []) as { id: string; ancla?: string }[]

    it('antes del recorte, cada ancla es una forma del diagrama (los ids de generarBPMN)', () => {
      const { d, anclas } = conReferencias()
      const xml = generarBPMN(d, d.versiones.asis).xml ?? ''
      for (const a of Object.values(anclas)) expect(xml).toContain('id="' + a + '"')
    })

    it('ninguna referencia queda colgando: ni a una actividad que no está ni a una forma que no se dibuja', () => {
      const { d, fuera, dentro, anclas } = conReferencias()
      const r = leerDocumento(JSON.parse(JSON.stringify(d)))
      const v = r.documento.versiones.asis
      expect(Object.hasOwn(v.actividades, fuera)).toBe(false)
      const existe = (k: string | null) => k === null || k === '__fin' || Object.hasOwn(v.actividades, k)
      expect(v.decisiones.filter(x => !existe(x.origen)).map(x => x.clave)).toEqual([])
      expect(v.decisiones.flatMap(x => x.salidas).filter(s => !existe(s.destino))).toEqual([])
      expect(Object.values(v.actividades).flatMap(a => a.eventos).filter(e => !existe(e.destino))).toEqual([])
      const asis = d.versiones.asis
      expect(v.decisiones[1]).toMatchObject({ clave: asis.decisiones[1].clave, pregunta: asis.decisiones[1].pregunta, origen: null })
      expect(v.decisiones[2].salidas.map(s => s.destino)).toEqual([null, asis.decisiones[2].salidas[1].destino])
      expect(v.actividades[dentro].eventos.find(e => e.id === 'e_va')).toMatchObject({ tipo: 'limite', destino: null })
      // Las notas siguen todas; solo la anclada a algo que se queda conserva el ancla (las otras, su posición guardada).
      const xml = generarBPMN(r.documento, v).xml ?? ''
      const notas = notasDe(v)
      expect(notas.map(n => n.id)).toEqual(Object.keys(anclas).map(k => 'Nota_' + k))
      expect(notas.filter(n => n.ancla !== undefined).map(n => n.id)).toEqual(['Nota_queda'])
      for (const n of notas) if (n.ancla) expect(xml).toContain('id="' + n.ancla + '"')
      expect(notas.find(n => n.id === 'Nota_tarea')).toMatchObject({ x: 100, y: 80 })
      // El To-Be: el origen en una actividad del As-Is recortada se suelta; el otro, no.
      const t = r.documento.versiones.tobe!.actividades
      expect([t.t_1.origenClave, t.t_2.origenClave]).toEqual([null, dentro])
      // Cada cosa soltada queda anotada como consecuencia de un tope.
      const sueltas = r.descartes.filter(x => /se suelta/.test(x))
      expect(sueltas.length).toBe(3 + 7 + 1)                                // origen, salida, evento; 7 anclas; el To-Be
      expect(r.descartes.filter(x => !/fuera de tope|actividad que no existe/.test(x))).toEqual([])
    })

    it('el id de la forma es el de generarBPMN: lo que sigue dibujándose con ese id conserva su nota', () => {
      // c_1 se queda (la última dentro del tope); c-1 y b-1 se recortan. generarBPMN dibuja c_1 y c-1 como Act_c_1, y b-1
      // como Act_b_1: la nota de Act_c_1 sigue anclada (la dibuja c_1); la de Act_b_1 se suelta.
      const d = dentroDeTopes(procesoRealista(TOPES.actividades - 1))
      const m = d.versiones.asis
      for (const k of ['c_1', 'c-1', 'b-1']) m.actividades[k] = M.nuevaActividad('Paso ' + k, { clave: k })
      m.fases[m.fases.length - 1].actividades.push('c_1', 'c-1', 'b-1')
      m.diagrama = { v: 2, notas: [{ id: 'Nota_c', texto: 'c', ancla: 'Act_c_1', rx: 0, ry: -60 }, { id: 'Nota_b', texto: 'b', ancla: 'Act_b_1', rx: 0, ry: -60, x: 50, y: 50 }] }
      const r = leerDocumento(JSON.parse(JSON.stringify(d)))
      const v = r.documento.versiones.asis
      expect(Object.keys(v.actividades).slice(-1)).toEqual(['c_1'])
      expect(notasDe(v).map(n => [n.id, n.ancla])).toEqual([['Nota_c', 'Act_c_1'], ['Nota_b', undefined]])
      expect(generarBPMN(r.documento, v).xml).toContain('targetRef="Act_c_1"')
    })

    it('lo cargado se pinta, se revisa y se guarda', () => {
      const { documento } = leerDocumento(JSON.parse(JSON.stringify(conReferencias().d)))
      const g = generarBPMN(documento, documento.versiones.asis)
      expect(g.xml).not.toBeNull()
      expect(g.avisos.map(a => a.texto).join(' | ')).not.toMatch(/actividad eliminada/)
      expect(() => revisarDiagrama(documento, documento.versiones.asis, g)).not.toThrow()
      expect(documentoParaGuardar(documento)).toMatchObject({ ok: true })
    })
  })
})

describe('N2 · los mapas del diagrama tienen tope', () => {
  it.each(['formas', 'etiquetas'] as const)('%s: TOPES.ajustes entradas pasan; una más es «fuera de tope» y se recorta', grupo => {
    const valor = { dx: 1 }
    const con = (n: number) => {
      const d = semilla() as unknown as { versiones: { asis: { diagrama: Record<string, unknown> } } }
      d.versiones.asis.diagrama = { [grupo]: Object.fromEntries(Array.from({ length: n }, (_, i) => ['Id_' + i, valor])) }
      return d
    }
    expect(descartesDe(con(TOPES.ajustes))).toEqual([])
    const r = leerDocumento(con(TOPES.ajustes + 1))
    expect(r.descartes.join(' | ')).toMatch(/fuera de tope/)
    expect(Object.keys((r.documento.versiones.asis.diagrama as Record<string, Record<string, unknown>>)[grupo])).toHaveLength(TOPES.ajustes)
  })
})

describe('listas anidadas y rutas guardadas con tope propio (ronda 4)', () => {
  const casos: [string, number, (d: ProcesoDoc, n: number) => void, (d: ProcesoDoc) => number][] = [
    ['entregables de una fase', TOPES.listaInterna, (d, n) => { d.versiones.asis.fases[0].entregables = Array.from({ length: n }, (_, i) => 'E' + i) }, d => d.versiones.asis.fases[0].entregables.length],
    ['participantes de una sesión', TOPES.listaInterna, (d, n) => { d.sesiones[0].participantes = Array.from({ length: n }, (_, i) => 'u' + i) }, d => d.sesiones[0].participantes.length],
    ['aceptados de una decisión', TOPES.listaInterna, (d, n) => { d.versiones.asis.decisiones[0].aceptados = Array.from({ length: n }, (_, i) => 'a' + i) }, d => d.versiones.asis.decisiones[0].aceptados.length],
    ['rutas guardadas', TOPES.rutas, (d, n) => { d.versiones.asis.diagrama = { rutas: Object.fromEntries(Array.from({ length: n }, (_, i) => ['F' + i, { firma: 'a|b', puntos: [[0, 0], [5, 0]] }])) } },
      d => Object.keys(d.versiones.asis.diagrama.rutas ?? {}).length],
  ]
  it.each(casos)('%s: %i pasan; uno más es «fuera de tope» y se recorta', (_, tope, poner, contar) => {
    const ok = semilla(); poner(ok, tope)
    expect(descartesDe(ok)).toEqual([])
    const malo = semilla(); poner(malo, tope + 1)
    const r = leerDocumento(malo)
    expect(r.descartes.join(' | ')).toMatch(/fuera de tope/)
    expect(contar(r.documento)).toBe(tope)
  })
})
