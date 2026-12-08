// tests/captura/_corpus-hostil.ts  (no termina en .test.ts: Vitest no lo corre)
/* Corpus de documentos hostiles DENTRO de los topes (spec §5.3, Task 4.6c): cada uno tiene 0 descartes en
   leerDocumento y combina las formas que ya dieron problemas (textos al tope, nombres casi iguales que
   solo difieren al final, muchos elementos, mensajes externos, decisiones con salidas lejanas). Todo lo
   que consume el documento tiene que procesar cada uno en menos de 1 s (corpus-tiempo.test.ts).
   Task 7.4b: los topes que suman formas al diagrama bajaron (en su fix round 1: 285 actividades, 30 decisiones de 4
   salidas, 40 eventos por versión y 10 por actividad, 10 notas) y el corpus sale de la tabla de TOPES: los nombres de los
   casos llevan sus números, y los realistas al tope de actividades se quedan en los de decisiones y eventos
   (`dentroDeTopes`). */
import * as M from '@/lib/captura/modelo'
import type { Contacto, ProcesoDoc, TipoEvento } from '@/lib/captura/tipos'
import { TOPES } from '@/lib/captura/documento'
import { dentroDeTopes, procesoHostil, procesoRealista } from './_procesos-grandes'
import { generarBPMN } from '@/lib/captura/bpmn/generar'

/** Un texto de `largo` caracteres que solo se distingue de sus hermanos al final (prefijo común). */
export function casiIgual(base: string, largo: number, i: number | string): string {
  const fin = ' ' + i
  return (base + ' ').repeat(Math.ceil(largo / (base.length + 1))).slice(0, largo - fin.length) + fin
}
const papeles: Contacto['papel'][] = ['', 'elabora', 'vobo', 'aprueba', 'informado']

export function corpusHostil(): [string, ProcesoDoc][] {
  const corpus: [string, ProcesoDoc][] = []

  // 1. Mensajes externos con nombres que solo difieren después del carácter 40 (C1 de la 2.ª re-revisión): los eventos de
  // la versión al tope, repartidos entre las 40 actividades, cada uno con otra organización (más que TOPE_POOLS).
  {
    const d = procesoRealista(40)
    const acts = Object.values(d.versiones.asis.actividades)
    const total = TOPES.eventosPorVersion
    acts.forEach((a, i) => {
      const n = Math.floor(total * (i + 1) / acts.length) - Math.floor(total * i / acts.length)
      a.eventos = Array.from({ length: n }, (_, j) => ({ ...M.nuevoEvento('mensaje', j % 2 ? 'antes' : 'despues'),
        id: 'e_' + i + '_' + j, externo: true, quien: 'Proveedor externo de servicios generales ' + (i * 50 + j), texto: casiIgual('Solicitud de cotización', 300, i * 50 + j) }))
    })
    corpus.push([total + ' mensajes a pools externos casi iguales', d])
  }
  // 2. Textos al tope (49 000) en todo lo que el narrador y el SIPOC comparan o deduplican.
  {
    const d = procesoRealista(80)
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      for (const c of ['receptor', 'entregable', 'entradas', 'apoyo', 'herramientas', 'documentos', 'responsable', 'departamento'] as const) a[c] = casiIgual(c, 49_000, i)
      a.frecuencia = casiIgual('Cada mes', 49_000, i % 3)
    })
    d.proveedores = Array.from({ length: 20 }, (_, i) => casiIgual('Proveedor', 49_000, i))
    d.resultados = Array.from({ length: 20 }, (_, i) => casiIgual('Resultado', 49_000, i))
    corpus.push(['80 actividades con textos de 49 000 casi iguales', d])
  }
  // 3. Las actividades al tope con receptores, entregables y entradas de 8000 casi iguales.
  {
    const d = dentroDeTopes(procesoRealista(TOPES.actividades))
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      a.receptor = casiIgual('Receptor', 8000, i); a.entregable = casiIgual('Entregable', 8000, i); a.entradas = casiIgual('Entrada', 8000, i)
    })
    corpus.push([TOPES.actividades + ' actividades con receptores de 8000', d])
  }
  // 4. Las actividades al tope con nombre, responsable (un carril cada una), departamento y fases de nombres casi iguales.
  {
    const d = dentroDeTopes(procesoRealista(TOPES.actividades))
    const m = d.versiones.asis
    Object.values(m.actividades).forEach((a, i) => {
      a.nombre = casiIgual('Revisar la conciliación', 1000, i); a.responsable = casiIgual('Analista contable senior', 1000, i)
      a.departamento = casiIgual('Contabilidad general', 1000, i)
    })
    m.fases.forEach((f, i) => { f.nombre = casiIgual('Fase de cierre contable', 1000, i) })
    corpus.push([TOPES.actividades + ' actividades con nombres y responsables casi iguales', d])
  }
  // 5. La ficha al tope: 1000 contactos, departamentos, proveedores, resultados, referencias, sesiones y preguntas.
  {
    const d = procesoRealista(35)
    const n = TOPES.lista
    d.participantes = Array.from({ length: n }, (_, i) => ({ id: 'u_' + i, num: i + 1, nombre: casiIgual('Persona', 2000, i), rol: casiIgual('Cargo', 2000, i),
      departamento: casiIgual('Área', 2000, i), correo: 'p' + i + '@ejemplo.co', papel: papeles[i % papeles.length], verif: 'ABCD' }))
    d.numSiguiente = n + 1
    d.departamentos = Array.from({ length: n }, (_, i) => casiIgual('Departamento', 2000, i))
    d.proveedores = Array.from({ length: n }, (_, i) => casiIgual('Proveedor', 2000, i))
    d.resultados = Array.from({ length: n }, (_, i) => casiIgual('Resultado', 2000, i))
    d.referencias = Array.from({ length: n }, (_, i) => ({ id: 'r_' + i, codigo: casiIgual('PR', 200, i), nombre: casiIgual('Referencia', 2000, i), tipo: 'interna', enlace: null }))
    d.sesiones = Array.from({ length: n }, (_, i) => ({ id: 's_' + i, fecha: '2026-11-01', participantes: ['u_' + i], notas: casiIgual('Notas', 2000, i) }))
    d.preguntas = Array.from({ length: n }, (_, i) => ({ id: 'q_' + i, texto: casiIgual('Pregunta', 2000, i), origen: 'a_0001', resuelta: i % 2 === 0, fecha: '2026-11-01' }))
    corpus.push(['ficha al tope (1000 de cada lista)', d])
  }
  // 6. Formatos al tope: las actividades al tope × 50 formatos de nombres y códigos casi iguales.
  {
    const d = dentroDeTopes(procesoRealista(TOPES.actividades))
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      a.formatos = Array.from({ length: TOPES.formatosPorActividad }, (_, j) => M.nuevoFormato({ id: 'fm_' + i + '_' + j,
        nombre: casiIgual('Formato de conciliación', 200, (i * 7 + j) % 3000), codigo: casiIgual('FT-CON', 60, (i * 7 + j) % 3000), version: '1' }))
    })
    corpus.push([String(TOPES.actividades * TOPES.formatosPorActividad).replace(/\B(?=(\d{3})+$)/g, ' ') + ' formatos casi iguales', d])
  }
  // 7. Todo al tope para el diagrama: un carril y una fase por actividad, los eventos de la versión y las decisiones al
  // tope con todas sus salidas, lejanas.
  corpus.push(['diagrama al tope', procesoHostil({ actividades: TOPES.actividades, eventosPorActividad: 4, eventosPorVersion: TOPES.eventosPorVersion,
    decisiones: TOPES.decisiones, salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades, actividadesPorFase: 1 })])
  // 8. Decisiones con preguntas y condiciones largas casi iguales, y eventos con textos al tope.
  {
    const d = procesoHostil({ actividades: TOPES.actividades, eventosPorActividad: 4, eventosPorVersion: TOPES.eventosPorVersion, decisiones: TOPES.decisiones,
      salidasPorDecision: TOPES.salidasPorDecision, roles: 50 })
    const m = d.versiones.asis
    m.decisiones.forEach((x, i) => { x.pregunta = casiIgual('¿Cuadra el saldo?', 2000, i); x.salidas.forEach((s, j) => { s.condicion = casiIgual('Sí, cuadra', 1000, i * 20 + j) }) })
    const tipos: TipoEvento[] = ['condicion', 'fecha', 'hito', 'aviso']
    Object.values(m.actividades).forEach((a, i) => a.eventos.forEach((e, j) => { e.tipo = tipos[j % 4]; e.texto = casiIgual('Espera', 4000, i * 4 + j); e.quien = casiIgual('Externo', 2000, i) }))
    corpus.push(['decisiones y eventos con textos largos casi iguales', d])
  }
  // 9. Todo usa todo: cada actividad usa (en sus entradas) lo que entregan todas las demás.
  corpus.push([TOPES.actividades + ' actividades que usan lo que entregan todas', todoUsaTodo()])
  // 10–11. Todo al tope desde la tabla de TOPES (con el diagrama guardado); y con los textos al tope en
  // las primeras 10 actividades (todo a la vez serían cientos de MB).
  corpus.push(['todo al tope (TOPES), con el diagrama guardado', documentoAlTope()])
  corpus.push(['todo al tope, con textos de 50 000 en 10 actividades', documentoAlTope({ conTextoAlTope: 10 })])
  return corpus
}

/** Las actividades al tope: cada una entrega «Informe i» y en sus entradas usa los informes de todas. */
export function todoUsaTodo(): ProcesoDoc {
  const d = dentroDeTopes(procesoRealista(TOPES.actividades))
  const acts = Object.values(d.versiones.asis.actividades)
  const todos = acts.map((_, i) => 'Informe ' + i).join(', ')
  acts.forEach((a, i) => { a.entregable = 'Informe ' + i; a.entradas = todos })
  return d
}

/* ---------- «todo al tope», generado desde la tabla de TOPES ---------- */

/** Ajustes del lienzo al tope para el documento `d`: formas, etiquetas y rutas de los ids reales del
 *  diagrama (las rutas con su firma vigente, ortogonales, de TOPES.puntosRuta puntos en zigzag de hasta
 *  ±0,99·TOPES.desplazamiento) y, hasta TOPES.ajustes, ids de relleno; TOPES.notas notas al máximo.
 *  Todo dentro de los topes: 0 descartes. */
export function diagramaAlTope(d: ProcesoDoc): ProcesoDoc['versiones']['asis']['diagrama'] {
  const m = d.versiones.asis
  const g = generarBPMN(d, m)
  if (!g.geo) throw new Error('sin diagrama')
  const geo = g.geo
  const D = TOPES.desplazamiento * 0.99, T = TOPES.tamano
  const fr = (r: { x: number; y: number; w: number; h: number }) => [r.x, r.y, r.w, r.h].map(Math.round).join(',')
  const ids = Object.keys(geo.final)
  const llenar = <V>(reales: string[], valor: (i: number) => V): Record<string, V> => {
    const o: Record<string, V> = {}
    for (let i = 0; i < TOPES.ajustes; i++) o[i < reales.length ? reales[i] : 'Relleno_' + i] = valor(i)
    return o
  }
  // Ortogonal: cada punto cambia solo la x o solo la y del anterior.
  const zigzag = (i: number): [number, number][] => {
    const v = (k: number) => (k % 2 ? D : -D) * (((i + k) % 7) + 1) / 7
    return Array.from({ length: TOPES.puntosRuta }, (_, j): [number, number] => [v(Math.floor((j + 1) / 2)), v(Math.floor(j / 2))])
  }
  const conectores = Object.entries(geo.conectores).filter(([, c]) => !c.mensaje && geo.final[c.src] && geo.final[c.tgt])
  const rutas: Record<string, { firma: string; puntos: [number, number][] }> = {}
  for (let i = 0; i < TOPES.rutas; i++) {
    const c = conectores[i]
    rutas[c ? c[0] : 'Flujo_relleno_' + i] = { firma: c ? fr(geo.final[c[1].src]) + '|' + fr(geo.final[c[1].tgt]) : 'x|y', puntos: zigzag(i) }
  }
  return {
    v: 2,
    formas: llenar(ids, i => ({ dx: i % 2 ? D : -D, dy: i % 3 ? D : -D, dw: T, dh: -T })),
    etiquetas: llenar(ids, i => ({ dx: i % 2 ? D : -D, dy: i % 3 ? -D : D })),
    rutas,
    notas: Array.from({ length: TOPES.notas }, (_, i) => (i % 2 && ids[i]
      ? { id: 'TextAnnotation_' + i, texto: casiIgual('Nota', 2000, i), w: T, h: T, ancla: ids[i], rx: D, ry: -D }
      : { id: 'TextAnnotation_' + i, texto: casiIgual('Nota', 2000, i), w: T, h: T, x: i % 2 ? D : -D, y: i % 3 ? D : -D })),
  }
}

/** El documento con TODAS las cantidades de TOPES al máximo: actividades, decisiones, salidas, eventos (los
 *  de la versión repartidos en las primeras actividades, cada una con TOPES.eventosPorActividad), formatos,
 *  fases (con sus entregables), cada lista de la ficha y de las sesiones, y el diagrama (diagramaAlTope).
 *  Cada actividad entrega a un receptor externo distinto (los pools, hasta TOPE_POOLS).
 *  Los textos miden `largo` (las organizaciones de los eventos, al menos 60); los de las primeras `conTextoAlTope`
 *  actividades, TOPES.texto (todo al tope a la vez serían cientos de MB, que no caben en la base ni en la
 *  prueba). Con `nombres`, las actividades se llaman
 *  con nombres de ese largo, casi iguales (Task 7.4b: el peor caso del SVG de envío, e2e/svg-al-tope.spec.ts). */
export function documentoAlTope(o: { largo?: number; conTextoAlTope?: number; nombres?: number } = {}): ProcesoDoc {
  const largo = o.largo ?? 40, conTexto = o.conTextoAlTope ?? 0
  const lista = TOPES.lista
  const d = procesoHostil({ actividades: TOPES.actividades, eventosPorActividad: 0, decisiones: TOPES.decisiones,
    salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades, actividadesPorFase: 1 })
  const m = d.versiones.asis
  const texto = (base: string, i: number, k: number) => casiIgual(base, i < conTexto ? TOPES.texto : largo, k)
  const tipos: TipoEvento[] = ['mensaje', 'limite', 'tiempo', 'aviso', 'error', 'condicion', 'fecha', 'hito']
  const claves = Object.keys(m.actividades)
  let eventos = 0
  claves.forEach((k, i) => {
    const a = m.actividades[k]
    a.receptorExterno = true
    if (o.nombres) a.nombre = casiIgual('Revisar y conciliar el extracto bancario del mes', o.nombres, i)
    for (const c of ['descripcion', 'responsable', 'departamento', 'apoyo', 'entradas', 'entregable', 'receptor', 'criterio', 'frecuencia', 'herramientas',
      'documentos', 'reglas', 'problemas', 'relato', 'fuente', 'evidencia'] as const) a[c] = texto(c, i, i)
    const n = Math.min(TOPES.eventosPorActividad, TOPES.eventosPorVersion - eventos)
    a.eventos = Array.from({ length: n }, (_, j) => ({ ...M.nuevoEvento(tipos[j % tipos.length]), id: 'e_' + i + '_' + j, externo: j % 2 === 0,
      quien: casiIgual('Organización', Math.max(60, largo), (i * 50 + j) % 40), texto: texto('Evento', i, j), n: 1,
      destino: j % 8 === 1 || j % 8 === 4 ? claves[(i * 37 + j) % claves.length] : null }))
    eventos += n
    a.formatos = Array.from({ length: TOPES.formatosPorActividad }, (_, j) => M.nuevoFormato({ id: 'fm_' + i + '_' + j, nombre: texto('Formato', i, i * 50 + j),
      codigo: casiIgual('FT', 60, i * 50 + j), version: '1', enlace: 'https://ejemplo.co/' + j }))
  })
  m.decisiones.forEach((x, i) => {
    x.pregunta = texto('¿Pregunta?', i, i); x.decide = texto('Quien decide', i, i); x.aceptados = Array.from({ length: TOPES.listaInterna }, (_, j) => 'a' + j)
    x.salidas.forEach((s, j) => { s.condicion = texto('Condición', i, i * 20 + j) })
  })
  // Las fases de las actividades más fases vacías hasta el tope, cada una con sus entregables al tope.
  for (let i = m.fases.length; i < lista; i++) m.fases.push({ id: 'f_vacia_' + i, nombre: 'Vacía ' + i, objetivo: null, entrada: null, entregables: [], salida: null, actividades: [] })
  m.fases.forEach((f, i) => { f.nombre = texto('Fase', i, i); f.objetivo = texto('Objetivo', i, i); f.entregables = Array.from({ length: TOPES.listaInterna }, (_, j) => 'E' + j) })
  d.participantes = Array.from({ length: lista }, (_, i) => ({ id: 'u_' + i, num: i + 1, nombre: texto('Persona', i, i), rol: texto('Cargo', i, i),
    departamento: texto('Área', i, i), correo: 'p' + i + '@ejemplo.co', papel: papeles[i % papeles.length], verif: 'ABCD' }))
  d.numSiguiente = lista + 1
  d.departamentos = Array.from({ length: lista }, (_, i) => texto('Departamento', i, i))
  d.proveedores = Array.from({ length: lista }, (_, i) => texto('Proveedor', i, i))
  d.resultados = Array.from({ length: lista }, (_, i) => texto('Resultado', i, i))
  d.referencias = Array.from({ length: lista }, (_, i) => ({ id: 'r_' + i, codigo: casiIgual('PR', 60, i), nombre: texto('Referencia', i, i), tipo: 'interna' as const, enlace: null }))
  d.sesiones = Array.from({ length: lista }, (_, i) => ({ id: 's_' + i, fecha: '2026-11-01', participantes: Array.from({ length: TOPES.listaInterna }, (_, j) => 'u_' + j), notas: texto('Notas', i, i) }))
  d.preguntas = Array.from({ length: lista }, (_, i) => ({ id: 'q_' + i, texto: texto('Pregunta', i, i), origen: 'a_0001', resuelta: i % 2 === 0, fecha: '2026-11-01' }))
  for (const c of ['objetivo', 'alcance', 'exclusiones', 'disparador', 'cliente', 'dueno'] as const) d[c] = casiIgual(c, conTexto ? TOPES.texto : largo, 0)
  m.diagrama = diagramaAlTope(d)
  return d
}
