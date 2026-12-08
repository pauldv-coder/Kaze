/* Task 5.2 · Del lienzo a la captura (`sincronizar.ts`): lo que se dibuja con las herramientas de bpmn.io llega a la
   ficha, y lo que la captura no admite (los topes del documento, spec §5.3) se rechaza. Sin DOM: la foto del lienzo
   se arma con la geometría que calcula generarBPMN (el lienzo recién importado es exactamente eso), y el registro de
   elementos del Modeler se finge. */
import { describe, expect, it } from 'vitest'
import { generarBPMN, type ResultadoBPMNCompleto } from '@/lib/captura/bpmn/generar'
import { lienzoDe, calcularRevision, OPCIONES_LIENZO } from '@/lib/captura/bpmn/revision'
import { fotoLienzo, sincronizar, tipoEvento, topeDelLienzo, TOPE_LIENZO, type ElementoFoto, type FotoLienzo, type FormaLienzo } from '@/lib/captura/bpmn/sincronizar'
import { TOPES } from '@/lib/captura/documento'
import { clonar, conInfoDeVersiones, faseDe, nuevaActividad, nuevaDecision, nuevoEvento } from '@/lib/captura/modelo'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { ProcesoDoc, Version } from '@/lib/captura/tipos'
import { semillaPrototipo } from './_fixtures'

const semilla = (): ProcesoDoc => documentoDesdePrototipo(semillaPrototipo(), {})
const generado = (d: ProcesoDoc): ResultadoBPMNCompleto => {
  const g = generarBPMN(d, d.versiones.asis)
  if (!g.xml) throw new Error('la semilla no dibujó el diagrama')
  return g
}

/** La foto del lienzo tal como queda al importar el diagrama generado (formas, conectores, carriles y fases). */
function fotoDe(g: ResultadoBPMNCompleto): FotoLienzo {
  const geo = g.geo
  const formas: FormaLienzo[] = Object.entries(geo.final).map(([id, r]) => ({
    id, orig: id, x: r.x, y: r.y, w: r.w, h: r.h, tipo: geo.tipos[id], nombre: '', host: Object.hasOwn(geo.adjuntos, id) ? geo.adjuntos[id] : null,
    def: Object.hasOwn(geo.definiciones, id) ? geo.definiciones[id] : null, cancel: true, ciclo: null, clave: null,
    porDefecto: Object.hasOwn(geo.porDefecto, id) ? geo.porDefecto[id] : null,
  }))
  const conexiones = Object.entries(geo.conectores).map(([id, c]) => ({ id, tipo: c.mensaje ? 'bpmn:MessageFlow' : 'bpmn:SequenceFlow', src: c.src, tgt: c.tgt, nombre: '' }))
  const lanes = geo.carriles.map(c => ({ id: c.id, orig: c.id, x: geo.pool.x, y: c.y, w: geo.pool.w, h: c.h }))
  const grupos = geo.fases.map(f => ({ id: f.id, orig: f.id, x: f.x, y: geo.pool.y, w: f.w, h: geo.pool.h }))
  return { formas, conexiones, lanes, grupos }
}
/** Las formas de la semilla tienen el ciclo que dice su actividad (la foto lo lee del marcador). */
function conCiclos(f: FotoLienzo, m: Version): FotoLienzo {
  f.formas.forEach(x => {
    const a = m.actividades[x.id.replace(/^Act_/, '')]
    if (/^Act_/.test(x.id) && a && a.ciclo && a.ciclo.tipo) x.ciclo = a.ciclo.tipo === 'repite' ? 'repite' : a.ciclo.paralelo ? 'porCada' : 'porCadaSec'
  })
  return f
}
const forma = (f: FotoLienzo, id: string): FormaLienzo => {
  const x = f.formas.find(s => s.id === id)
  if (!x) throw new Error('sin forma ' + id)
  return x
}
const nueva = (id: string, tipo: string, x: number, y: number, extra: Partial<FormaLienzo> = {}): FormaLienzo =>
  ({ id, orig: id, x, y, w: tipo.endsWith('Gateway') ? 50 : 100, h: tipo.endsWith('Gateway') ? 50 : 80, tipo, nombre: '', host: null, def: null, cancel: true, ciclo: null, clave: null, porDefecto: null, ...extra })

function preparar() {
  const d = semilla()
  const g = generado(d)
  const foto = conCiclos(fotoDe(g), d.versiones.asis)
  return { d, m: d.versiones.asis, g, foto }
}

describe('sincronizar', () => {
  it('el lienzo tal como se importó no cambia nada', () => {
    const { d, m, g, foto } = preparar()
    const antes = clonar(m)
    const r = sincronizar(d, m, g, foto)
    expect(r.hechos).toEqual([])
    expect(r.mensajes).toEqual([])
    expect(m).toEqual(antes)
  })

  it('borrar una tarea elimina su actividad', () => {
    const { d, m, g, foto } = preparar()
    foto.formas = foto.formas.filter(f => f.id !== 'Act_a_archivar')
    const r = sincronizar(d, m, g, foto)
    expect(r.hechos).toEqual(['Eliminó «Archivar la conciliación»'])
    expect(m.actividades).not.toHaveProperty('a_archivar')
    expect(m.fases.some(f => f.actividades.includes('a_archivar'))).toBe(false)
  })

  it('H3 · una decisión agregada tras «Cargar extracto» queda en ella, con una salida a la siguiente y seleccionada', () => {
    const { d, m, g, foto } = preparar()
    const t = forma(foto, 'Act_a_cargar')
    foto.formas.push(nueva('Gateway_1', 'bpmn:ExclusiveGateway', t.x + 150, t.y + 15))
    foto.conexiones.push({ id: 'Flow_1', tipo: 'bpmn:SequenceFlow', src: 'Act_a_cargar', tgt: 'Gateway_1', nombre: '' })
    const r = sincronizar(d, m, g, foto)
    expect(m.decisiones).toHaveLength(3)
    const dec = m.decisiones[2]
    expect(dec).toMatchObject({ origen: 'a_cargar', pregunta: '', tipo: 'exclusiva', contexto: { faseOrigen: 'f_prep' } })
    expect(dec.salidas).toEqual([{ condicion: '', destino: 'a_cuadre', porDefecto: true, clase: null }])
    expect(r.hechos).toEqual(['Agregó una decisión en ACT-02'])
    expect(r.mensajes).toEqual(['Decisión agregada en ACT-02: conéctala con los caminos que puede tomar y escribe la pregunta.'])
    expect(r.enfocar).toBe('Dec_' + dec.clave)
    expect(r.nuevos).toEqual({ Gateway_1: 'Dec_' + dec.clave })
  })

  it('H4 · una tarea soltada en la fase Cierre, antes de «Enviar informe», es una actividad nueva ahí, con el responsable del carril', () => {
    const { d, m, g, foto } = preparar()
    const env = forma(foto, 'Act_a_enviar')
    foto.formas.push(nueva('Activity_1', 'bpmn:Task', env.x - 110, env.y, { nombre: 'Validar firmas' }))
    const r = sincronizar(d, m, g, foto)
    const [clave, a] = Object.entries(m.actividades).find(([, x]) => x.nombre === 'Validar firmas')!
    expect(faseDe(m, clave)?.id).toBe('f_cierre')
    const cierre = m.fases.find(f => f.id === 'f_cierre')!.actividades
    expect(cierre.indexOf(clave)).toBe(cierre.indexOf('a_enviar') - 1)
    expect(a.responsable).toBe(m.actividades.a_enviar.responsable)
    expect(a.ejecucion).toBe('persona')
    expect(a.tareaBpmn).toBeNull()
    expect(r.hechos).toEqual(['Agregó «Validar firmas»'])
  })

  it('H7 · cambiar el tipo de tarea cambia «quién la ejecuta» (y una tarea especial queda en tareaBpmn)', () => {
    const casos: [string, string, string | null][] = [
      ['bpmn:ServiceTask', 'sistema', null], ['bpmn:ScriptTask', 'automatizacion', null], ['bpmn:ManualTask', 'persona', 'bpmn:ManualTask'],
      ['bpmn:BusinessRuleTask', 'sistema', 'bpmn:BusinessRuleTask'], ['bpmn:UserTask', 'persona', null],
    ]
    for (const [tipo, ejecucion, especial] of casos) {
      // Desde una tarea de envío: así también la de persona cambia de tipo (y suelta su tarea especial).
      const d = semilla(); const m = d.versiones.asis
      m.actividades.a_descargar.tareaBpmn = 'bpmn:SendTask'
      const g = generado(d); const foto = conCiclos(fotoDe(g), m)
      expect(forma(foto, 'Act_a_descargar').tipo).toBe('bpmn:SendTask')
      forma(foto, 'Act_a_descargar').tipo = tipo
      const r = sincronizar(d, m, g, foto)
      expect(m.actividades.a_descargar.ejecucion, tipo).toBe(ejecucion)
      expect(m.actividades.a_descargar.tareaBpmn ?? null, tipo).toBe(especial)
      expect(r.hechos, tipo).toEqual(['Cambió el tipo de ACT-01'])
    }
  })

  it('H7 · en un evento, cambiar la definición cambia el tipo de espera', () => {
    const d = semilla()
    const m = d.versiones.asis
    const e = nuevoEvento('hito', 'despues')
    m.actividades.a_descargar.eventos = [e]
    const g = generado(d)
    const foto = conCiclos(fotoDe(g), m)
    const id = 'Ev_' + e.id.replace(/[^A-Za-z0-9_]/g, '_')
    expect(g.mapa[id]).toEqual({ tipo: 'evento', actividad: 'a_descargar', evento: e.id })
    Object.assign(forma(foto, id), { tipo: 'bpmn:IntermediateCatchEvent', def: 'bpmn:TimerEventDefinition' })
    const r = sincronizar(d, m, g, foto)
    expect(m.actividades.a_descargar.eventos[0].tipo).toBe('tiempo')
    expect(r.hechos).toEqual(['Cambió el tipo de un evento de ACT-01'])
  })

  it('un evento nuevo después de una tarea queda en ella, al terminar', () => {
    const { d, m, g, foto } = preparar()
    const t = forma(foto, 'Act_a_descargar')
    foto.formas.push(nueva('Event_1', 'bpmn:IntermediateThrowEvent', t.x + 130, t.y + 20, { w: 36, h: 36 }))
    foto.conexiones.push({ id: 'Flow_e', tipo: 'bpmn:SequenceFlow', src: 'Act_a_descargar', tgt: 'Event_1', nombre: '' })
    const r = sincronizar(d, m, g, foto)
    expect(m.actividades.a_descargar.eventos).toHaveLength(1)
    expect(m.actividades.a_descargar.eventos[0]).toMatchObject({ tipo: 'hito', momento: 'despues' })
    expect(r.hechos).toEqual(['Agregó un evento en ACT-01'])
  })

  it('un conector de tarea a una actividad que no es la siguiente crea una decisión en ella', () => {
    const { d, m, g, foto } = preparar()
    foto.conexiones.push({ id: 'Flow_x', tipo: 'bpmn:SequenceFlow', src: 'Act_a_descargar', tgt: 'Act_a_revisar', nombre: 'Atajo' })
    const r = sincronizar(d, m, g, foto)
    const dec = m.decisiones.find(x => x.origen === 'a_descargar')!
    expect(dec.salidas.map(s => [s.destino, s.condicion, s.porDefecto])).toEqual([['a_cargar', '', true], ['a_revisar', 'Atajo', false]])
    expect(r.mensajes).toEqual(['Una actividad con dos caminos necesita una decisión: se creó en ACT-01. Escribe la pregunta y cuándo se toma cada camino.'])
  })

  it('borrar un conector de la secuencia no cambia nada y avisa que vuelve a aparecer', () => {
    const { d, m, g, foto } = preparar()
    const c = Object.entries(g.geo.conectores).find(([, x]) => x.src === 'Act_a_descargar' && x.tgt === 'Act_a_cargar')
    expect(c).toBeDefined()
    foto.conexiones = foto.conexiones.filter(x => x.id !== c![0])
    const antes = clonar(m)
    const r = sincronizar(d, m, g, foto)
    expect(r.hechos).toEqual([])
    expect(r.mensajes).toEqual(['El orden de las actividades se cambia en el tablero o moviendo la tarjeta: esa conexión vuelve a aparecer.'])
    expect(m).toEqual(antes)
  })

  it('lo que llega del lienzo se lee por clave propia y se acota a TOPES.texto', () => {
    const { d, m, g, foto } = preparar()
    // Una tarea «pegada» con kaze:clave de Object.prototype no es una copia de nada; un nombre enorme se recorta.
    foto.formas.push(nueva('constructor', 'bpmn:Task', 10, forma(foto, 'Act_a_cargar').y, { clave: 'constructor', nombre: 'x'.repeat(TOPES.texto + 10) }))
    foto.conexiones.push({ id: '__proto__', tipo: 'bpmn:SequenceFlow', src: 'toString', tgt: 'constructor', nombre: '' })
    expect(() => sincronizar(d, m, g, foto)).not.toThrow()
    const a = Object.values(m.actividades).find(x => x.nombre.startsWith('xxx'))!
    expect(a.nombre).toHaveLength(TOPES.texto)
    expect(a.origenClave).toBeNull()
  })
})

describe('tipoEvento', () => {
  it('lee el tipo de evento de su forma y su definición', () => {
    expect(tipoEvento({ tipo: 'bpmn:BoundaryEvent', def: 'bpmn:ErrorEventDefinition' })).toBe('error')
    expect(tipoEvento({ tipo: 'bpmn:BoundaryEvent', def: 'bpmn:TimerEventDefinition' })).toBe('limite')
    expect(tipoEvento({ tipo: 'bpmn:IntermediateCatchEvent', def: 'bpmn:TimerEventDefinition' })).toBe('tiempo')
    expect(tipoEvento({ tipo: 'bpmn:IntermediateThrowEvent', def: 'bpmn:MessageEventDefinition' })).toBe('aviso')
    expect(tipoEvento({ tipo: 'bpmn:IntermediateCatchEvent', def: 'bpmn:MessageEventDefinition' })).toBe('mensaje')
    expect(tipoEvento({ tipo: 'bpmn:IntermediateCatchEvent', def: 'bpmn:ConditionalEventDefinition' })).toBe('condicion')
    expect(tipoEvento({ tipo: 'bpmn:IntermediateThrowEvent', def: null })).toBe('hito')
  })
})

describe('fotoLienzo', () => {
  const el = (id: string, type: string, extra: Partial<ElementoFoto> = {}): ElementoFoto => ({ id, type, x: 10, y: 20, width: 100, height: 80, parent: {}, ...extra })
  const modelerCon = (els: ElementoFoto[]) => ({ get: <T,>(nombre: string): T => {
    if (nombre !== 'elementRegistry') throw new Error('servicio inesperado: ' + nombre)
    return { filter: (f: (e: ElementoFoto) => boolean) => els.filter(f) } as T
  } })
  it('lee formas, conectores, carriles y fases; un reemplazo vuelve al id que tenía', () => {
    const foto = fotoLienzo(modelerCon([
      el('Lane_1', 'bpmn:Lane'), el('Group_1', 'bpmn:Group'), el('Proc', 'bpmn:Process', { parent: undefined }),
      el('Task_2', 'bpmn:ServiceTask', { businessObject: { name: 'Cargar', loopCharacteristics: { $type: 'bpmn:MultiInstanceLoopCharacteristics', isSequential: true }, $attrs: { 'kaze:clave': 'a_x' } } }),
      el('Ev_b', 'bpmn:BoundaryEvent', { host: { id: 'Task_2' }, businessObject: { eventDefinitions: [{ $type: 'bpmn:TimerEventDefinition' }], cancelActivity: false } }),
      el('Gw', 'bpmn:ExclusiveGateway', { businessObject: { default: { id: 'F1' } } }),
      el('F1', 'bpmn:SequenceFlow', { waypoints: [], source: { id: 'Gw' }, target: { id: 'Task_2' }, businessObject: { name: 'Sí' } }),
      el('label_x', 'label'),
    ]), { Task_2: 'Act_a_x' })
    expect(foto.lanes.map(l => l.id)).toEqual(['Lane_1'])
    expect(foto.grupos.map(l => l.id)).toEqual(['Group_1'])
    expect(foto.formas.map(f => f.id)).toEqual(['Task_2', 'Ev_b', 'Gw'])
    expect(forma(foto, 'Task_2')).toMatchObject({ orig: 'Act_a_x', nombre: 'Cargar', ciclo: 'porCadaSec', clave: 'a_x' })
    expect(forma(foto, 'Ev_b')).toMatchObject({ host: 'Act_a_x', def: 'bpmn:TimerEventDefinition', cancel: false })
    expect(forma(foto, 'Gw').porDefecto).toBe('F1')
    expect(foto.conexiones).toEqual([{ id: 'F1', tipo: 'bpmn:SequenceFlow', src: 'Gw', tgt: 'Act_a_x', nombre: 'Sí' }])
  })
})

describe('topeDelLienzo', () => {
  const base = () => semilla().versiones.asis
  it('un cambio dentro de los topes pasa', () => {
    const antes = base(), despues = clonar(antes)
    const a = nuevaActividad('Otra'); despues.actividades[a.clave] = a; despues.sinFase.push(a.clave)
    expect(topeDelLienzo(antes, despues)).toBeNull()
  })
  it('pasar de las actividades, decisiones, eventos o salidas da el texto del tope de las otras pestañas', () => {
    const llena = (n: number): Version => {
      const m = base()
      for (let i = Object.keys(m.actividades).length; i < n; i++) { const a = nuevaActividad('A' + i); m.actividades[a.clave] = a; m.sinFase.push(a.clave) }
      return m
    }
    const antes = llena(TOPES.actividades), despues = clonar(antes)
    const a = nuevaActividad('Una más'); despues.actividades[a.clave] = a; despues.sinFase.push(a.clave)
    expect(topeDelLienzo(antes, despues)).toBe('Hasta 285 actividades')

    const d0 = base(); while (d0.decisiones.length < TOPES.decisiones) d0.decisiones.push(nuevaDecision({ origen: 'a_cargar' }))
    const d1 = clonar(d0); d1.decisiones.push(nuevaDecision({ origen: 'a_cargar' }))
    expect(topeDelLienzo(d0, d1)).toBe('Hasta 30 decisiones')

    const e0 = base(); e0.actividades.a_cargar.eventos = Array.from({ length: TOPES.eventosPorActividad }, () => nuevoEvento('hito'))
    const e1 = clonar(e0); e1.actividades.a_cargar.eventos.push(nuevoEvento('hito'))
    expect(topeDelLienzo(e0, e1)).toBe('Hasta 10 eventos por actividad')

    const s0 = base(); s0.decisiones[0].salidas = Array.from({ length: TOPES.salidasPorDecision }, () => ({ condicion: '', destino: 'a_cargar', porDefecto: false, clase: null }))
    const s1 = clonar(s0); s1.decisiones[0].salidas.push({ condicion: '', destino: 'a_revisar', porDefecto: false, clase: null })
    expect(topeDelLienzo(s0, s1)).toBe('Hasta 4 salidas por decisión')
  })
  it('pasar de los eventos de la versión, aunque ninguna actividad pase de los suyos', () => {
    const antes = base()
    const claves: string[] = []
    for (let i = 0; i < TOPES.eventosPorVersion / TOPES.eventosPorActividad; i++) {
      const a = nuevaActividad('E' + i, { eventos: Array.from({ length: TOPES.eventosPorActividad }, () => nuevoEvento('hito')) })
      antes.actividades[a.clave] = a; antes.sinFase.push(a.clave); claves.push(a.clave)
    }
    // La semilla trae un evento propio: se quita para quedar justo en el tope.
    for (const a of Object.values(antes.actividades)) if (!claves.includes(a.clave)) a.eventos = []
    const despues = clonar(antes); despues.actividades.a_cargar.eventos.push(nuevoEvento('hito'))
    expect(topeDelLienzo(antes, despues)).toBe('Hasta 40 eventos por versión')
  })
  // Task 7.4b: con 10 notas (antes 500) el tope se alcanza de verdad: el aviso lo nombra, como los demás.
  it('pasar de las notas del diagrama da su tope', () => {
    const conNotas = (n: number): Version => {
      const m = base()
      m.diagrama = { v: 2, formas: {}, etiquetas: {}, rutas: {}, notas: Array.from({ length: n }, (_, i) => ({ id: 'TextAnnotation_' + i, texto: 'Nota ' + i, w: 100, h: 30, x: 0, y: i * 40 })) }
      return m
    }
    const antes = conNotas(TOPES.notas)
    expect(topeDelLienzo(conNotas(TOPES.notas - 1), antes)).toBeNull()
    expect(topeDelLienzo(antes, conNotas(TOPES.notas + 1))).toBe('Hasta 10 notas en el diagrama')
    // Solo cuenta lo que el cambio empeora, como en los demás topes.
    expect(topeDelLienzo(conNotas(TOPES.notas + 1), conNotas(TOPES.notas + 1))).toBeNull()
  })
  it('lo que el lector del documento descartaría (un ajuste del dibujo fuera de rango) da el aviso genérico', () => {
    const antes = base(), despues = clonar(antes)
    despues.diagrama = { v: 2, formas: { Act_a_cargar: { dx: TOPES.desplazamiento * 10, dy: 0 } }, etiquetas: {}, rutas: {}, notas: [] }
    expect(topeDelLienzo(antes, despues)).toBe(TOPE_LIENZO)
  })
  it('una versión que ya pasaba de un tope no bloquea un cambio que no lo empeora', () => {
    const antes = base(); antes.diagrama = { formas: { X: { dx: TOPES.desplazamiento * 10 } } }
    const despues = clonar(antes); despues.actividades.a_cargar.nombre = 'Otro nombre'
    expect(topeDelLienzo(antes, despues)).toBeNull()
  })
})

describe('calcularRevision con lienzo (el protocolo del worker)', () => {
  const vista = () => conInfoDeVersiones(semilla(), { asis: { numero: 1, estado: 'borrador' }, tobe: null })
  it('sin lienzo, solo la revisión; con las opciones por defecto, el mismo diagrama que se revisa', () => {
    const p = vista()
    expect(calcularRevision(p, 'asis', null).diagrama).toBeNull()
    const r = calcularRevision(p, 'asis', OPCIONES_LIENZO)
    expect(r.diagrama).toEqual(lienzoDe(generarBPMN(p, p.versiones.asis)))
    expect(r.diagrama?.xml).toContain('Act_a_cargar')
  })
  it('con otras opciones, el diagrama del lienzo las usa y la revisión sigue con las de por defecto', () => {
    const p = vista()
    const r = calcularRevision(p, 'asis', { fases: false, entregables: true, numeros: false })
    expect(r.diagrama).toEqual(lienzoDe(generarBPMN(p, p.versiones.asis, { fases: false, entregables: true, numeros: false })))
    expect(r.revision).toEqual(calcularRevision(p, 'asis', null).revision)
    expect(r.diagrama?.xml).not.toContain('bpmn:group')
  })
  it('sin actividades en fases no hay XML, y el aviso dice por qué', () => {
    const p = vista()
    p.versiones.asis.fases.forEach(f => { f.actividades = [] })
    const r = calcularRevision(p, 'asis', OPCIONES_LIENZO)
    expect(r.diagrama).toMatchObject({ xml: null, geo: null, avisos: [{ texto: 'Ubica al menos una actividad en una fase para generar el diagrama.' }] })
  })
})
