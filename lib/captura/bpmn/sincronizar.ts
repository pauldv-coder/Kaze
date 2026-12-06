/* Del lienzo a la captura. Lo que se dibuja con las herramientas de bpmn.io llega a la ficha:
   - una tarea nueva es una actividad, en la fase y el lugar de la secuencia donde se dejó, con el
     carril como responsable y el tipo de tarea como «quién la ejecuta»;
   - una decisión (compuerta) queda en la actividad anterior, con una salida por cada conector;
   - un evento queda en la actividad anterior («al terminar»); si está en el camino de una
     decisión, en la actividad a la que lleva («antes de empezar»); sobre el borde de una tarea,
     es un límite de tiempo o una excepción de esa tarea;
   - un entregable (objeto de datos) va a la actividad que lo produce o que lo recibe;
   - un conector desde una decisión es una salida; desde una tarea hacia otra que no es la
     siguiente, pide una decisión y se crea en esa actividad;
   - cambiar el tipo (llave inglesa) cambia quién la ejecuta, el tipo de decisión o de evento.
   Lo que la captura no puede guardar se explica en un aviso y no se queda en el dibujo.
   fotoLienzo lee el lienzo sin tocar el modelo; sincronizar aplica los cambios a una copia.

   Portado de `reference/captura/prototipo/src/sincronizar.js` (Task 5.2). Cambios frente al prototipo, y solo estos:
   · Tipos. `fotoLienzo` recibe el Modeler con tipos mínimos locales (solo `elementRegistry.filter`), y
     `sincronizar`, la versión (`Version`) y lo que usa del diagrama importado (`mapa` y `geo`).
   · Los mapas por id (`mapa`, `geo.*`, `reemplazos`, las formas de la foto) se leen solo por clave propia
     (spec §5.3: un id «constructor» no es una entrada), y las claves de actividad, igual.
   · Los textos que llegan del lienzo (nombres, preguntas, condiciones) se acotan a `TOPES.texto`, como
     `aplicarNombre` (lib/captura/editor.ts): un rótulo enorme dejaba el documento sin poder guardarse.
   · `topeDelLienzo` es nuevo: el cambio que deja la versión fuera de los topes del documento se rechaza
     (la pestaña lo deshace en el lienzo) con el mismo texto que apaga los «agregar» de las otras pestañas. */
import {
  clonar, eliminarActividad, faseDe, nuevaActividad, nuevaDecision, nuevoEvento, ponerEnFase, secuencia, tieneValor, uid,
} from '../modelo'
import { leerVersion, TOPES } from '../documento'
import { TAREAS_ESPECIALES } from '../leer'
import { TITULO_TOPE_ACTIVIDADES } from '../listar'
import type { EntradaMapa, GeoBPMN } from './generar'
import type { Actividad, Ciclo, Decision, Evento, ProcesoDoc, TareaEspecial, TipoEvento, Version } from '../tipos'

/* ---------- tipos ---------- */

/** Lo que se usa de un elemento del lienzo (shapes y conexiones de diagram-js). */
interface ObjetoNegocio {
  name?: unknown
  loopCharacteristics?: { $type: string; isSequential?: boolean } | null
  eventDefinitions?: { $type: string }[]
  cancelActivity?: boolean
  $attrs?: Record<string, string>
  default?: { id: string } | null
}
export interface ElementoFoto {
  id: string; type: string; x: number; y: number; width: number; height: number
  waypoints?: unknown[]; parent?: unknown
  host?: { id: string } | null; source?: { id: string } | null; target?: { id: string } | null
  businessObject?: ObjetoNegocio
}
interface RegistroFoto { filter(fn: (e: ElementoFoto) => boolean): ElementoFoto[] }

export interface CajaLienzo { id: string; orig: string; x: number; y: number; w: number; h: number }
export type CicloLienzo = 'repite' | 'porCada' | 'porCadaSec'
export interface FormaLienzo extends CajaLienzo {
  tipo: string; nombre: string; host: string | null; def: string | null; cancel: boolean
  ciclo: CicloLienzo | null; clave: string | null; porDefecto: string | null
}
export interface ConexionLienzo { id: string; tipo: string; src: string | null; tgt: string | null; nombre: string }
export interface FotoLienzo { formas: FormaLienzo[]; conexiones: ConexionLienzo[]; lanes: CajaLienzo[]; grupos: CajaLienzo[] }

/** Lo que `sincronizar` lee del diagrama que se importó en el lienzo. */
export interface DiagramaImportado { mapa: Record<string, EntradaMapa>; geo: GeoBPMN | null }
export interface ResultadoSincronizar {
  /** Lo que cambió en la captura; vacío = nada estructural cambió. */
  hechos: string[]
  mensajes: string[]
  /** El id que tendrá en el diagrama regenerado lo último que se agregó (para seleccionarlo). */
  enfocar: string | null
  /** id del lienzo → id que tendrá en el diagrama regenerado. */
  nuevos: Record<string, string>
}

/* ---------- utilidades ---------- */

const propio = <T>(o: Record<string, T> | null | undefined, k: string | null | undefined): T | undefined =>
  o && k != null && Object.hasOwn(o, k) ? o[k] : undefined

const TAREA = /^bpmn:(Task|UserTask|ServiceTask|ScriptTask|ManualTask|SendTask|ReceiveTask|BusinessRuleTask|CallActivity|SubProcess)$/
const esTarea = (t: string): boolean => TAREA.test(t)
const esCompuerta = (t: string | null | undefined): boolean => /Gateway$/.test(t || '')
const esIntermedio = (t: string): boolean => t === 'bpmn:IntermediateCatchEvent' || t === 'bpmn:IntermediateThrowEvent'
const limpio = (s: unknown): string => String(s).replace(/[^A-Za-z0-9_]/g, '_')
/** Un texto del lienzo, recortado y dentro del tope de un campo. */
const corto = (s: string): string => s.trim().slice(0, TOPES.texto)
export const EJECUCION_DE_TIPO: Record<string, Actividad['ejecucion']> = { 'bpmn:ServiceTask': 'sistema', 'bpmn:BusinessRuleTask': 'sistema', 'bpmn:ScriptTask': 'automatizacion' }
const CANONICA: Record<Actividad['ejecucion'], string> = { persona: 'bpmn:UserTask', sistema: 'bpmn:ServiceTask', automatizacion: 'bpmn:ScriptTask' }
const esEspecial = (t: string): t is TareaEspecial => TAREAS_ESPECIALES.some(x => x === t)
const TIPO_DECISION: Record<string, string> = { 'bpmn:ExclusiveGateway': 'exclusiva', 'bpmn:InclusiveGateway': 'inclusiva', 'bpmn:ParallelGateway': 'paralela' }
const TIPO_INICIO: Record<string, ProcesoDoc['inicio']['tipo']> = { 'bpmn:MessageEventDefinition': 'mensaje', 'bpmn:TimerEventDefinition': 'tiempo', 'bpmn:ConditionalEventDefinition': 'condicion' }
/** La tarea especial (`tareaBpmn`) de un tipo del lienzo, o null si es la de su ejecución. */
const tareaDe = (tipo: string, ej: Actividad['ejecucion']): TareaEspecial | null => (esEspecial(tipo) && CANONICA[ej] !== tipo ? tipo : null)

/* ---------- lectura del lienzo ---------- */

export function fotoLienzo(modeler: { get<T>(nombre: string): T }, reemplazos?: Record<string, string> | null): FotoLienzo {
  const reg = modeler.get<RegistroFoto>('elementRegistry')
  const rz = reemplazos || {}
  const orig = (id: string): string => { let x = id, n = 0; while (Object.hasOwn(rz, x) && n++ < 30) x = rz[x]; return x }
  const caja = (e: ElementoFoto): CajaLienzo => ({ id: e.id, orig: orig(e.id), x: e.x, y: e.y, w: e.width, h: e.height })
  const lanes = reg.filter(e => e.type === 'bpmn:Lane').map(caja)
  const grupos = reg.filter(e => e.type === 'bpmn:Group').map(caja)
  const formas = reg.filter(e => !e.waypoints && e.type !== 'label' && !!e.parent && !/^bpmn:(Lane|Participant|Group|Collaboration|Process)$/.test(e.type)).map((e): FormaLienzo => {
    const bo = e.businessObject || {}
    const lc = bo.loopCharacteristics
    const def = (bo.eventDefinitions || [])[0]
    return Object.assign(caja(e), {
      tipo: e.type, nombre: String(bo.name || ''), host: e.host ? orig(e.host.id) : null,
      def: def ? def.$type : null, cancel: bo.cancelActivity !== false,
      ciclo: lc ? (lc.$type === 'bpmn:StandardLoopCharacteristics' ? 'repite' as const : lc.isSequential ? 'porCadaSec' as const : 'porCada' as const) : null,
      clave: propio(bo.$attrs, 'kaze:clave') || null, porDefecto: bo.default ? bo.default.id : null,
    })
  })
  const conexiones = reg.filter(e => !!e.waypoints).map((e): ConexionLienzo => ({
    id: e.id, tipo: e.type, src: e.source ? orig(e.source.id) : null, tgt: e.target ? orig(e.target.id) : null,
    nombre: String((e.businessObject && e.businessObject.name) || ''),
  }))
  return { formas, conexiones, lanes, grupos }
}

export function tipoEvento(f: Pick<FormaLienzo, 'tipo' | 'def'>): TipoEvento {
  if (f.tipo === 'bpmn:BoundaryEvent') return f.def === 'bpmn:ErrorEventDefinition' ? 'error' : 'limite'
  if (f.def === 'bpmn:TimerEventDefinition') return 'tiempo'
  if (f.def === 'bpmn:MessageEventDefinition') return f.tipo === 'bpmn:IntermediateThrowEvent' ? 'aviso' : 'mensaje'
  if (f.def === 'bpmn:ConditionalEventDefinition') return 'condicion'
  return 'hito'
}
const cicloDe = (a: Actividad): CicloLienzo | null => (!a.ciclo || !a.ciclo.tipo ? null : a.ciclo.tipo === 'repite' ? 'repite' : a.ciclo.paralelo ? 'porCada' : 'porCadaSec')
const cicloNuevo = (c: CicloLienzo, condicion: string | null): Ciclo =>
  c === 'repite' ? { tipo: 'repite', condicion, paralelo: false } : { tipo: 'porCada', condicion, paralelo: c === 'porCada' }

/* ---------- aplicar al modelo ---------- */

/* p, m: copia del proceso y de la versión (dentro de «cambiar»). gen: el diagrama que se importó.
   Devuelve { hechos, mensajes, enfocar, nuevos } — hechos vacío = nada estructural cambió. */
export function sincronizar(p: Pick<ProcesoDoc, 'inicio'>, m: Version, gen: DiagramaImportado, foto: FotoLienzo): ResultadoSincronizar {
  const mapa = gen.mapa || {}
  const geo = gen.geo
  const final = geo?.final || {}
  const con0 = geo?.conectores || {}
  const adj0 = geo?.adjuntos || {}
  const tipos0 = geo?.tipos || {}
  const def0 = geo?.porDefecto || {}
  const hechos: string[] = [], mensajes: string[] = []
  const nuevos: Record<string, string> = {}           // id del lienzo → id que tendrá en el diagrama regenerado
  let enfocar: string | null = null
  const F = new Map<string, FormaLienzo>(); foto.formas.forEach(f => { F.set(f.orig, f) })
  const ref = (id: string | null | undefined): EntradaMapa | undefined => propio(mapa, id)
  const act = (k: string | null | undefined): Actividad | undefined => propio(m.actividades, k)
  const flujos = foto.conexiones.filter(c => c.tipo === 'bpmn:SequenceFlow')
  const entradas = (id: string) => flujos.filter(c => c.tgt === id)
  const salidas = (id: string) => flujos.filter(c => c.src === id)
  const centro = (f: CajaLienzo) => ({ x: f.x + f.w / 2, y: f.y + f.h / 2 })
  const esNueva = (f: FormaLienzo): boolean => !propio(final, f.orig) && !ref(f.orig)
  const aviso = (t: string) => { if (mensajes.indexOf(t) < 0) mensajes.push(t) }

  const seqAhora = () => secuencia(m).filter(s => s.numero != null)
  const codigo = (k: string): string => { const s = seqAhora().find(x => x.clave === k); return s && s.codigo ? s.codigo : '«' + (act(k)?.nombre || 'actividad') + '»' }
  const siguienteDe = (k: string): string => { const sq = seqAhora(); const i = sq.findIndex(s => s.clave === k); return i >= 0 && i < sq.length - 1 ? sq[i + 1].clave : '__fin' }
  const anteriorEnSecuencia = (k: string): string | null => { const sq = seqAhora(); const i = sq.findIndex(s => s.clave === k); return i > 0 ? sq[i - 1].clave : null }
  const decisionPorClave = (k: string): Decision | undefined => m.decisiones.find(d => d.clave === k)
  const eventoPorRef = (r: EntradaMapa | undefined): Evento | undefined => {
    if (!r || r.tipo !== 'evento') return undefined
    const a = act(r.actividad)
    return a ? (a.eventos || []).find(e => e.id === r.evento) : undefined
  }

  const claveNueva = new Map<string, string>()                              // tarea nueva del lienzo → clave
  const decisionNueva = new Map<string, Decision>()                         // compuerta nueva → decisión
  const eventoNuevo = new Map<string, { clave: string; evento: Evento }>()  // evento nuevo → { clave, evento }

  /* Actividad a la que pertenece una forma (generada o nueva). */
  const dueno = (id: string | null): string | null => {
    if (id == null) return null
    const r = ref(id)
    if (r) {
      if (r.tipo === 'actividad') return act(r.clave) ? r.clave : null
      if (r.tipo === 'evento') return act(r.actividad) ? r.actividad : null
      if (r.tipo === 'decision') { const d = decisionPorClave(r.clave); return d && d.origen && act(d.origen) ? d.origen : null }
      if (r.tipo === 'entregable') return r.clave
      if (r.tipo === 'inicio') return '__inicio'
      if (r.tipo === 'fin') return '__fin'
    }
    if (claveNueva.has(id)) return claveNueva.get(id)!
    if (eventoNuevo.has(id)) return eventoNuevo.get(id)!.clave
    if (decisionNueva.has(id)) return decisionNueva.get(id)!.origen || null
    return null
  }
  /* A qué actividad lleva un conector que termina en esta forma. */
  const destinoDe = (id: string | null, vistos?: Set<string>): string | null => {
    const f = id == null ? undefined : F.get(id)
    if (!f || id == null) return null
    if (f.tipo === 'bpmn:EndEvent') return '__fin'
    if (esTarea(f.tipo)) { const r = ref(id); return claveNueva.get(id) || (r && r.tipo === 'actividad' ? r.clave : null) }
    if (esIntermedio(f.tipo)) {
      const v = vistos || new Set<string>()
      if (v.has(id)) return null
      v.add(id)
      const s = salidas(id)[0]
      if (s) return destinoDe(s.tgt, v)
      return dueno(id)
    }
    return null
  }
  /* La actividad cuyo centro queda justo a la izquierda de x (la «anterior» por posición). */
  const claveDeTarea = (t: FormaLienzo): string | null => {
    const n = claveNueva.get(t.orig)
    if (n) return n
    const r = ref(t.orig)
    return r && r.tipo === 'actividad' && act(r.clave) ? r.clave : null
  }
  const anteriorPorPosicion = (x: number, excluir?: string): string | null => {
    let mejor: { x: number; clave: string } | null = null
    foto.formas.forEach(t => {
      if (!esTarea(t.tipo) || t.orig === excluir) return
      const clave = claveDeTarea(t)
      if (!clave) return
      const c = centro(t)
      if (c.x < x && (!mejor || c.x > mejor.x)) mejor = { x: c.x, clave }
    })
    return mejor ? (mejor as { clave: string }).clave : null
  }
  const faseEn = (c: { x: number; y: number }): string | null => {
    const g = foto.grupos.find(x => c.x >= x.x && c.x <= x.x + x.w && c.y >= x.y && c.y <= x.y + x.h)
    const r = g && ref(g.orig)
    return r && r.tipo === 'fase' && m.fases.some(f => f.id === r.id) ? r.id : null
  }
  const rolEn = (c: { x: number; y: number }): string | null => {
    const l = foto.lanes.find(x => c.y >= x.y && c.y < x.y + x.h)
    const r = l && ref(l.orig)
    return r && r.tipo === 'carril' ? r.rol : null
  }
  const numeroDe = (k: string): number => { const s = seqAhora().find(x => x.clave === k); return s && s.numero != null ? s.numero : Infinity }

  /* ===== 1. Lo que se borró ===== */
  Object.keys(final).forEach(id => {
    if (F.has(id)) return
    const r = ref(id)
    if (!r) return
    if (r.tipo === 'actividad') { const a = act(r.clave); if (a) { hechos.push('Eliminó «' + a.nombre + '»'); eliminarActividad(m, r.clave) } }
    else if (r.tipo === 'decision') { const i = m.decisiones.findIndex(d => d.clave === r.clave); if (i >= 0) { m.decisiones.splice(i, 1); hechos.push('Eliminó una decisión') } }
    else if (r.tipo === 'evento') { const a = act(r.actividad); if (a && (a.eventos || []).some(e => e.id === r.evento)) { a.eventos = a.eventos.filter(e => e.id !== r.evento); hechos.push('Eliminó un evento de ' + codigo(r.actividad)) } }
    else if (r.tipo === 'entregable') { const a = act(r.clave); if (a && a.entregable != null) { a.entregable = null; hechos.push('Quitó el entregable de ' + codigo(r.clave)) } }
    else if (r.tipo === 'inicio') aviso('El inicio del proceso no se borra: cambia su tipo con la llave inglesa.')
  })

  const nuevas = foto.formas.filter(f => esNueva(f) && f.tipo !== 'bpmn:TextAnnotation')

  /* ===== 2a. Actividades nuevas ===== */
  nuevas.filter(f => esTarea(f.tipo)).sort((a, b) => a.x - b.x).forEach(f => {
    const c = centro(f)
    const copiada = act(f.clave)
    const base = copiada ? clonar(copiada) : null   // copiada y pegada
    const extra: Partial<Actividad> = base ? Object.assign({}, base, {
      origenClave: null, estado: base.estado === 'sugerencia' ? 'sugerencia' : 'confirmado',
      eventos: (base.eventos || []).map(e => Object.assign({}, e, { id: uid('e') })),
      formatos: (base.formatos || []).map(x => Object.assign({}, x, { id: uid('fm') })),
    }) : {}
    delete extra.clave
    const nombre = corto(f.nombre) || (base ? base.nombre : 'Nueva actividad')
    const a = nuevaActividad(nombre, extra)
    const rol = rolEn(c)
    a.responsable = rol && rol !== 'Sin responsable' ? rol : base ? base.responsable : null
    a.ejecucion = propio(EJECUCION_DE_TIPO, f.tipo) || 'persona'
    a.tareaBpmn = tareaDe(f.tipo, a.ejecucion)
    if (f.tipo === 'bpmn:CallActivity' || f.tipo === 'bpmn:SubProcess') { a.tareaBpmn = null; aviso('Los subprocesos se guardan como una actividad: describe el detalle en su ficha.') }
    if (f.ciclo) a.ciclo = cicloNuevo(f.ciclo, null)
    m.actividades[a.clave] = a
    claveNueva.set(f.orig, a.clave)
    nuevos[f.id] = 'Act_' + limpio(a.clave)
    // Dónde va en la secuencia: después de lo que la conecta, antes de lo que conecta, o por posición.
    const ent = entradas(f.orig).map(x => dueno(x.src)).find(Boolean)
    const sal = salidas(f.orig).map(x => destinoDe(x.tgt)).find(k => k && k !== '__fin' && k !== a.clave)
    let fase: string | null = null, indice: number | null = null
    const fEnt = ent && act(ent) ? faseDe(m, ent) : null
    const fSal = sal ? faseDe(m, sal) : null
    if (ent === '__inicio' && m.fases.length) { fase = m.fases[0].id; indice = 0 }
    else if (ent && fEnt) { fase = fEnt.id; indice = fEnt.actividades.indexOf(ent) + 1 }
    else if (sal && fSal) { fase = fSal.id; indice = fSal.actividades.indexOf(sal) }
    if (fase == null) {
      const prev = anteriorPorPosicion(c.x, f.orig)
      const enGrupo = faseEn(c)
      const fPrev = prev ? faseDe(m, prev) : null
      const fz = enGrupo ? m.fases.find(x => x.id === enGrupo) : undefined
      if (enGrupo && fz) {
        const i = prev ? fz.actividades.indexOf(prev) : -1
        fase = enGrupo
        if (i >= 0) indice = i + 1
        else if (!prev || !fz.actividades.length || numeroDe(prev) < numeroDe(fz.actividades[0])) indice = 0
        else indice = fz.actividades.length
      } else if (prev && fPrev) { fase = fPrev.id; indice = fPrev.actividades.indexOf(prev) + 1 }
      else if (m.fases.length) { fase = m.fases[0].id; indice = 0 }
    }
    ponerEnFase(m, a.clave, fase || '__sin', indice)
    hechos.push('Agregó «' + a.nombre + '»' + (base ? ' (copia)' : ''))
    enfocar = nuevos[f.id]
  })

  /* ===== 2b. Decisiones nuevas: en la actividad anterior ===== */
  nuevas.filter(f => esCompuerta(f.tipo)).forEach(f => {
    const ent = entradas(f.orig)[0]
    let origen = ent ? dueno(ent.src) : null
    if (origen === '__inicio' || origen === '__fin') origen = null
    if (!origen) origen = anteriorPorPosicion(centro(f).x)
    const tipo = propio(TIPO_DECISION, f.tipo) || 'exclusiva'
    if (!propio(TIPO_DECISION, f.tipo)) aviso('Kaze usa decisiones exclusivas, inclusivas y paralelas: esta quedó como exclusiva.')
    const fz = origen ? faseDe(m, origen) : null
    const d = nuevaDecision({ origen: origen || null, pregunta: corto(f.nombre), tipo, salidas: [], contexto: { faseOrigen: fz ? fz.id : null } })
    salidas(f.orig).forEach(c => {
      const dst = destinoDe(c.tgt)
      if (!dst) { const t = c.tgt == null ? undefined : F.get(c.tgt); if (t && esCompuerta(t.tipo)) aviso('Una salida no puede llevar a otra decisión: llévala a una actividad o a un fin.'); return }
      if (!d.salidas.some(s => s.destino === dst)) d.salidas.push({ condicion: corto(c.nombre), destino: dst, porDefecto: f.porDefecto === c.id, clase: null })
    })
    if (!d.salidas.length && origen) d.salidas.push({ condicion: '', destino: siguienteDe(origen), porDefecto: true, clase: null })
    m.decisiones.push(d)
    decisionNueva.set(f.orig, d)
    nuevos[f.id] = 'Dec_' + limpio(d.clave)
    hechos.push('Agregó una decisión' + (origen ? ' en ' + codigo(origen) : ''))
    if (!origen) aviso('La decisión quedó sin actividad de origen: conéctala desde una actividad.')
    else if (d.salidas.length < 2) aviso('Decisión agregada en ' + codigo(origen) + ': conéctala con los caminos que puede tomar y escribe la pregunta.')
    enfocar = nuevos[f.id]
  })

  /* ===== 2c. Eventos nuevos: en la actividad anterior ===== */
  nuevas.filter(f => esIntermedio(f.tipo)).forEach(f => {
    const tipo = tipoEvento(f)
    const ent = entradas(f.orig)[0], sal = salidas(f.orig)[0]
    const src = ent && ent.src != null ? F.get(ent.src) : undefined
    let clave: string | null = null
    let momento: Evento['momento'] = 'despues'
    if (src && esTarea(src.tipo)) clave = dueno(ent.src)
    else if (src && esIntermedio(src.tipo)) {
      const r = ref(ent.src)
      const previo = ent.src == null ? undefined : eventoNuevo.get(ent.src)
      if (r && r.tipo === 'evento') { const e = eventoPorRef(r); clave = r.actividad; momento = e ? e.momento : 'despues' }
      else if (previo) { clave = previo.clave; momento = previo.evento.momento }
    } else if (src && esCompuerta(src.tipo)) {
      const t = sal ? destinoDe(sal.tgt) : null
      if (t && t !== '__fin') { clave = t; momento = 'antes' }
      else clave = dueno(ent.src)
    } else if (src && src.tipo === 'bpmn:StartEvent') { const sq = seqAhora(); clave = sq.length ? sq[0].clave : null; momento = 'antes' }
    else if (sal) { const t = destinoDe(sal.tgt); if (t && t !== '__fin') { clave = t; momento = 'antes' } }
    if (!clave || clave === '__inicio' || clave === '__fin') { clave = anteriorPorPosicion(centro(f).x); momento = 'despues' }
    if (!clave) { aviso('Ese evento no quedó después de ninguna actividad: se quitó.'); return }
    if (momento === 'antes' && (tipo === 'aviso' || tipo === 'hito')) { const prev = anteriorEnSecuencia(clave); if (prev) clave = prev; momento = 'despues' }
    const a = act(clave)
    if (!a) { aviso('Ese evento no quedó después de ninguna actividad: se quitó.'); return }
    const e = nuevoEvento(tipo, momento)
    e.texto = corto(f.nombre) || null
    a.eventos = (a.eventos || []).concat([e])
    eventoNuevo.set(f.orig, { clave, evento: e })
    nuevos[f.id] = 'Ev_' + limpio(e.id)
    hechos.push('Agregó un evento en ' + codigo(clave))
    if (momento === 'antes') aviso('El evento quedó en ' + codigo(clave) + ', «antes de empezar», porque está en el camino que lleva a ella.')
    if (f.def && ['bpmn:TimerEventDefinition', 'bpmn:MessageEventDefinition', 'bpmn:ConditionalEventDefinition'].indexOf(f.def) < 0) aviso('Ese tipo de evento se guarda como hito.')
    enfocar = nuevos[f.id]
  })

  /* ===== 2d. Eventos sobre el borde: límite de tiempo o excepción de su tarea ===== */
  nuevas.filter(f => f.tipo === 'bpmn:BoundaryEvent').forEach(f => {
    const clave = f.host ? dueno(f.host) : null
    const a = act(clave)
    if (!clave || !a) { aviso('Un evento de borde va sobre el borde de una actividad.'); return }
    const e = nuevoEvento(tipoEvento(f), 'durante')
    e.texto = corto(f.nombre) || null
    e.interrumpe = e.tipo === 'error' ? true : f.cancel
    const s = salidas(f.orig)[0]
    if (s) e.destino = destinoDe(s.tgt)
    a.eventos = (a.eventos || []).concat([e])
    eventoNuevo.set(f.orig, { clave, evento: e })
    nuevos[f.id] = 'Ev_' + limpio(e.id)
    hechos.push('Agregó un ' + (e.tipo === 'error' ? 'error' : 'límite de tiempo') + ' en ' + codigo(clave))
    if (f.def && f.def !== 'bpmn:TimerEventDefinition' && f.def !== 'bpmn:ErrorEventDefinition') aviso('Sobre el borde de una actividad Kaze guarda límites de tiempo y errores: este quedó como ' + (e.tipo === 'error' ? 'error.' : 'límite de tiempo.'))
    if (!e.destino) aviso('Conecta el evento con la actividad a la que pasa el proceso, o con un fin.')
    enfocar = nuevos[f.id]
  })

  /* ===== 2e. Entregables (objetos de datos) nuevos ===== */
  nuevas.filter(f => f.tipo === 'bpmn:DataObjectReference').forEach(f => {
    const nombre = corto(f.nombre) || 'Entregable'
    const inp = foto.conexiones.find(c => c.tipo === 'bpmn:DataInputAssociation' && c.src === f.orig)
    const out = foto.conexiones.find(c => c.tipo === 'bpmn:DataOutputAssociation' && c.tgt === f.orig)
    const suma = (v: string | null, x: string): string | null => (tieneValor(v) && String(v).indexOf(x) < 0 ? v + ', ' + x : tieneValor(v) ? v : x)
    if (inp) {
      const k = dueno(inp.tgt)
      const a = act(k)
      if (k && a) { a.entradas = suma(a.entradas, nombre); hechos.push('Agregó «' + nombre + '» a las entradas de ' + codigo(k)); aviso('Las entradas se ven en la ficha; en el diagrama se dibuja el entregable de cada actividad.'); return }
    }
    const k = out ? dueno(out.src) : anteriorPorPosicion(centro(f).x)
    const a = act(k)
    if (!k || !a) { aviso('Ese entregable no quedó junto a ninguna actividad: se quitó.'); return }
    a.entregable = suma(a.entregable, nombre)
    nuevos[f.id] = 'Entregable_' + limpio(k)
    hechos.push('Agregó el entregable «' + nombre + '» a ' + codigo(k))
  })

  /* ===== 2f. Inicios y fines sueltos ===== */
  nuevas.filter(f => f.tipo === 'bpmn:StartEvent').forEach(() => aviso('El proceso tiene un solo inicio.'))
  nuevas.filter(f => f.tipo === 'bpmn:EndEvent' && !entradas(f.orig).length).forEach(() => aviso('Un fin nuevo se conecta desde una decisión o un evento; suelto no se guarda.'))

  /* ===== 3. Conectores ===== */
  const quitar: { d: Decision; i: number }[] = []   // salidas a quitar
  Object.keys(con0).forEach(id => {
    const g = con0[id]
    if (g.mensaje) return
    const c = flujos.find(x => x.id === id)
    if (c && c.src === g.src && c.tgt === g.tgt) return
    if (!F.has(g.src) || !F.has(g.tgt)) return               // se fue con su forma
    const r = ref(id)
    if (r && r.tipo === 'salida') { const d = decisionPorClave(r.decision); if (d && d.salidas[r.indice]) quitar.push({ d, i: r.indice }); return }
    const rs = ref(g.src)
    if (rs && rs.tipo === 'evento' && propio(adj0, g.src)) { const e = eventoPorRef(rs); if (e && e.destino) { e.destino = null; hechos.push('Desconectó un evento de ' + codigo(rs.actividad)) } return }
    if (!nuevas.length) aviso('El orden de las actividades se cambia en el tablero o moviendo la tarjeta: esa conexión vuelve a aparecer.')
  })
  // Quitar salidas en orden descendente para no mover índices.
  quitar.sort((a, b) => b.i - a.i).forEach(({ d, i }) => { d.salidas.splice(i, 1); hechos.push('Quitó una salida de la decisión') })

  flujos.forEach(c => {
    const g = propio(con0, c.id)
    if (g && g.src === c.src && g.tgt === c.tgt) return
    const S = c.src == null ? undefined : F.get(c.src), T = c.tgt == null ? undefined : F.get(c.tgt)
    if (!S || !T || c.src == null || c.tgt == null) return
    // Los conectores de lo recién creado ya se leyeron al crearlo (la entrada a una decisión nueva ya definió su origen).
    if (claveNueva.has(c.src) || claveNueva.has(c.tgt) || decisionNueva.has(c.src) || eventoNuevo.has(c.src) || eventoNuevo.has(c.tgt)) return
    if (esCompuerta(S.tipo)) {
      const r = ref(c.src)
      const d = r && r.tipo === 'decision' ? decisionPorClave(r.clave) : null
      if (!d) return
      const dst = destinoDe(c.tgt)
      if (!dst) { if (esCompuerta(T.tipo)) aviso('Una salida no puede llevar a otra decisión: llévala a una actividad o a un fin.'); return }
      if (!d.salidas.some(s => s.destino === dst)) { d.salidas.push({ condicion: corto(c.nombre), destino: dst, porDefecto: false, clase: null }); hechos.push('Agregó una salida a la decisión') }
      return
    }
    if (S.tipo === 'bpmn:BoundaryEvent') {
      const rs = ref(c.src)
      const e = eventoPorRef(rs)
      const dst = destinoDe(c.tgt)
      if (e && dst && e.destino !== dst && rs && rs.tipo === 'evento') { e.destino = dst; hechos.push('Conectó un evento de ' + codigo(rs.actividad)) }
      return
    }
    if (esCompuerta(T.tipo)) {
      const r = ref(c.tgt)
      const d = r && r.tipo === 'decision' ? decisionPorClave(r.clave) : null
      const k = dueno(c.src)
      if (d && k && k !== '__inicio' && k !== '__fin' && d.origen !== k) { d.origen = k; const fz = faseDe(m, k); d.contexto = { faseOrigen: fz ? fz.id : null }; hechos.push('La decisión pasó a ' + codigo(k)) }
      return
    }
    if (S.tipo === 'bpmn:StartEvent') { aviso('El inicio siempre lleva a la primera actividad del tablero.'); return }
    if (esTarea(S.tipo) || esIntermedio(S.tipo)) {
      const k = dueno(c.src), dst = destinoDe(c.tgt)
      if (!k || k === '__inicio' || k === '__fin' || !dst) return
      if (esIntermedio(T.tipo) && ref(c.tgt)) { aviso('Los eventos de una actividad se agregan en su ficha o soltándolos después de ella.'); return }
      if (dst === siguienteDe(k)) return
      let d = m.decisiones.find(x => x.origen === k && x.estado !== 'sugerencia')
      if (d) {
        if (!d.salidas.some(s => s.destino === dst)) { d.salidas.push({ condicion: corto(c.nombre), destino: dst, porDefecto: false, clase: null }); hechos.push('Agregó una salida a la decisión de ' + codigo(k)) }
      } else {
        const fz = faseDe(m, k)
        d = nuevaDecision({ origen: k, pregunta: '', salidas: [
          { condicion: '', destino: siguienteDe(k), porDefecto: true, clase: null },
          { condicion: corto(c.nombre), destino: dst, porDefecto: false, clase: null },
        ], contexto: { faseOrigen: fz ? fz.id : null } })
        m.decisiones.push(d)
        hechos.push('Creó una decisión en ' + codigo(k))
        aviso('Una actividad con dos caminos necesita una decisión: se creó en ' + codigo(k) + '. Escribe la pregunta y cuándo se toma cada camino.')
        enfocar = 'Dec_' + limpio(d.clave)
      }
    }
  })

  /* ===== 4. Tipos cambiados (llave inglesa), ciclos y camino por defecto ===== */
  foto.formas.forEach(f => {
    const r = ref(f.orig)
    if (!r) return
    const t0 = propio(tipos0, f.orig)
    if (r.tipo === 'actividad') {
      const a = act(r.clave)
      if (!a) return
      if (t0 && f.tipo !== t0) {
        const ej = propio(EJECUCION_DE_TIPO, f.tipo) || 'persona'
        a.ejecucion = ej
        a.tareaBpmn = tareaDe(f.tipo, ej)
        hechos.push('Cambió el tipo de ' + codigo(r.clave))
      }
      if (f.ciclo !== cicloDe(a)) {
        const cond = a.ciclo && a.ciclo.condicion ? a.ciclo.condicion : null
        a.ciclo = !f.ciclo ? null : cicloNuevo(f.ciclo, cond)
        hechos.push('Cambió el ciclo de ' + codigo(r.clave))
      }
    } else if (r.tipo === 'decision') {
      const d = decisionPorClave(r.clave)
      if (!d) return
      const t = propio(TIPO_DECISION, f.tipo)
      if (t && d.tipo !== t) { d.tipo = t; hechos.push('Cambió el tipo de una decisión') }
      if (!t && t0 && f.tipo !== t0) aviso('Kaze usa decisiones exclusivas, inclusivas y paralelas.')
      // Camino por defecto elegido en el lienzo.
      if ((f.porDefecto || null) !== (propio(def0, f.orig) || null) && d.tipo !== 'paralela') {
        const rs = f.porDefecto ? ref(f.porDefecto) : undefined
        if (rs && rs.tipo === 'salida' && rs.decision === d.clave) { d.salidas.forEach((s, i) => { s.porDefecto = i === rs.indice }); hechos.push('Cambió el camino por defecto') }
        else if (!f.porDefecto) { d.salidas.forEach(s => { s.porDefecto = false }); hechos.push('Quitó el camino por defecto') }
      }
    } else if (r.tipo === 'evento') {
      const e = eventoPorRef(r)
      if (!e) return
      if (t0 && (f.tipo !== t0 || (f.def || null) !== (propio(geo?.definiciones, f.orig) || null))) {
        let nt = tipoEvento(f)
        if (nt === 'tiempo' && e.tipo === 'fecha') nt = 'fecha'
        if (e.momento === 'antes' && (nt === 'aviso' || nt === 'hito')) { aviso('Antes de empezar solo se espera: un aviso o un hito van al terminar la actividad anterior.'); nt = e.tipo }
        if (nt !== e.tipo) { e.tipo = nt; hechos.push('Cambió el tipo de un evento de ' + codigo(r.actividad)) }
      }
      if (f.tipo === 'bpmn:BoundaryEvent') {
        if (e.tipo === 'limite' && e.interrumpe !== f.cancel) { e.interrumpe = f.cancel; hechos.push('Cambió el límite de tiempo de ' + codigo(r.actividad)) }
        // Movido al borde de otra actividad.
        const host = f.host ? dueno(f.host) : null
        const a0 = act(r.actividad), aH = act(host)
        if (host && host !== r.actividad && aH && a0) {
          a0.eventos = a0.eventos.filter(x => x.id !== e.id)
          aH.eventos = (aH.eventos || []).concat([e])
          hechos.push('Pasó un evento de ' + codigo(r.actividad) + ' a ' + codigo(host))
        }
      }
    } else if (r.tipo === 'inicio') {
      const t = f.def ? propio(TIPO_INICIO, f.def) : 'ninguno'
      const actual = (p.inicio && p.inicio.tipo) || 'ninguno'
      if (t && t !== actual) { p.inicio = Object.assign({ detalle: null }, p.inicio || {}, { tipo: t }); hechos.push('Cambió cómo inicia el proceso') }
      if (!t) aviso('Ese tipo de inicio no se guarda: el proceso inicia por mensaje, programado o por una condición.')
    } else if (r.tipo === 'fin' && f.def) aviso('El tipo del fin no se guarda en la captura.')
  })

  return { hechos, mensajes, enfocar, nuevos }
}

/* ---------- topes del documento (spec §5.3) ---------- */

const eventosDe = (m: Pick<Version, 'actividades'>): number => Object.values(m.actividades).reduce((n, a) => n + (a.eventos || []).length, 0)
/** La versión como se guarda: sin número ni estado (los inyecta el servidor). */
const comoSeGuarda = (m: Version): Version => ({ fases: m.fases, sinFase: m.sinFase, actividades: m.actividades, decisiones: m.decisiones, diagrama: m.diagrama })

/** Por qué no se guarda lo que se hizo en el lienzo (`antes` → `despues`), o null si cabe. Con los textos de los
 *  topes que apagan los «agregar» de las otras pestañas (listar.ts, ficha.ts); lo que el lector del documento
 *  descartaría por otra razón (un ajuste del dibujo fuera de rango, un texto de más) da `TOPE_LIENZO`. Solo
 *  cuenta lo que el cambio empeora: una versión que ya pasaba de un tope (no debería) no bloquea el lienzo. */
export function topeDelLienzo(antes: Version, despues: Version): string | null {
  const nA = Object.keys(despues.actividades).length
  if (nA > TOPES.actividades && nA > Object.keys(antes.actividades).length) return TITULO_TOPE_ACTIVIDADES
  if (despues.decisiones.length > TOPES.decisiones && despues.decisiones.length > antes.decisiones.length) return 'Hasta ' + TOPES.decisiones + ' decisiones'
  for (const [k, a] of Object.entries(despues.actividades)) {
    const n = (a.eventos || []).length
    if (n > TOPES.eventosPorActividad && n > (propio(antes.actividades, k)?.eventos || []).length) return 'Hasta ' + TOPES.eventosPorActividad + ' eventos por actividad'
  }
  const nE = eventosDe(despues)
  if (nE > TOPES.eventosPorVersion && nE > eventosDe(antes)) return 'Hasta ' + TOPES.eventosPorVersion + ' eventos por versión'
  for (const d of despues.decisiones) {
    const previa = antes.decisiones.find(x => x.clave === d.clave)
    if (d.salidas.length > TOPES.salidasPorDecision && d.salidas.length > (previa ? previa.salidas.length : 0)) return 'Hasta ' + TOPES.salidasPorDecision + ' salidas por decisión'
  }
  // Task 7.4b: con 10 notas el tope se alcanza de verdad (cada una es una forma más en el SVG de envío).
  const nN = (despues.diagrama?.notas ?? []).length
  if (nN > TOPES.notas && nN > (antes.diagrama?.notas ?? []).length) return 'Hasta ' + TOPES.notas + ' notas en el diagrama'
  const malos = leerVersion(comoSeGuarda(despues)).descartes.length
  if (malos && malos > leerVersion(comoSeGuarda(antes)).descartes.length) return TOPE_LIENZO
  return null
}
/** Lo que el lienzo hizo y el documento no admite, cuando no es uno de los topes con nombre. */
export const TOPE_LIENZO = 'Ese cambio del diagrama pasa de los topes del documento: no se guardó'
