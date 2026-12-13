'use client'

/* La pestaña Diagrama. Port de `TabDiagrama` y `RevisionDiagrama` (reference/captura/prototipo/src/tabs.jsx:196-411), con
   los cambios de la Task 5.2:
   - El BPMN no se genera aquí: `generarBPMN` corre en el Web Worker de la revisión (Task 4.7b), que lo devuelve junto con
     ella mientras esta pestaña lo pide (`pedirDiagrama` con sus casillas; null al desmontarse). El lienzo (diagrama.tsx)
     se carga con `next/dynamic(..., { ssr: false })`: bpmn-js nunca corre en el servidor.
   - Como el diagrama llega después del cambio (no en el mismo render, como el `useMemo` del prototipo), el lienzo solo
     se puede editar cuando lo dibujado es de la copia que se ve (`alDia`): `sincronizar` lee el mapa y la geometría
     de lo importado contra esa copia, y con un diagrama viejo una tarea recién agregada se agregaría dos veces.
     Mientras tanto, el lienzo no acepta cambios (`ocupado`: las reglas de lienzo.ts rechazan los comandos).
   - Lo que el lienzo hace y la captura no guarda no se queda en el dibujo: se vuelve a importar el diagrama vigente
     (`reimportar`). Pasa con un cambio sin nada que guardar («esa conexión vuelve a aparecer») y con uno que pasa de un
     tope del documento (spec §5.3): `cambiar` lo rechaza con `topeDelLienzo` y el aviso es el de las otras pestañas.
   - El bloqueo de las exportaciones es `revisionBloquea(revision)`: una revisión calculándose o fallida no deja
     exportar, y una fallida nunca se lee como «sin errores».
   Task 5.3 (exportar, tabs.jsx:351-372):
   - El .bpmn se baja directo (`bajar`, sin el .zip que el prototipo usaba por una limitación del artefacto).
   - Se exporta el XML de la copia que se ve, ya dibujado en el lienzo (`xmlParaExportar`): mientras llega el de un
     cambio, los botones esperan en lugar de exportar el de antes.
   - Apagados con `aria-disabled` (siguen enfocables, como los «agregar» en un tope, F4) y, si es por errores o por una
     revisión fallida, ligados con `aria-describedby` al aviso que lo dice.
   - `aplicarNombre` vive en lib/captura/editor.ts (Task 4.x); el foco no cae al body al restablecer el diseño. */
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type Modeler from 'bpmn-js/lib/Modeler'
import { Boton, IconoBPMN } from '@/components/kaze'
import { clonar } from '@/lib/captura/modelo'
import { aplicarNombre } from '@/lib/captura/editor'
import { ajustarLienzo, type LienzoAjustable } from '@/lib/captura/bpmn/encuadre'
import { fotoLienzo, sincronizar, topeDelLienzo } from '@/lib/captura/bpmn/sincronizar'
import { revisionBloquea, xmlParaExportar, type OpcionesLienzo } from '@/lib/captura/bpmn/revision'
import { nombreArchivo } from '@/lib/captura/zip'
import type { AjustesDiagrama, EntradaMapa, Marcas } from '@/lib/captura/bpmn/generar'
import type { ProblemaDiagrama, ResultadoRevision } from '@/lib/captura/bpmn/validar'
import type { ComunPestana } from '../editor'
import type { DiagramaCalculado } from './usar-revision'
import { leerAjustes, type ConfigKaze, type Editadas } from './lienzo'
import { bajar, copiarTexto } from './descargar'
import { cx } from './ui'

const Diagrama = dynamic(() => import('./diagrama'), { ssr: false })

declare global {
  interface Window {
    /** Solo para las pruebas automáticas (como el prototipo): con la marca, el Modeler queda en `__kzModeler`. */
    __KZ_PRUEBA?: boolean
    __kzModeler?: Modeler
  }
}

/* Lo que se usa de los servicios del Modeler. */
interface ElementoTab {
  id: string; type: string; x: number; y: number; width: number; height: number
  waypoints?: { x: number; y: number }[]; labelTarget?: ElementoTab | null
  incoming?: ElementoTab[]; outgoing?: ElementoTab[]; attachers?: ElementoTab[]
}
interface ContextoComando {
  connection?: ElementoTab; shapes?: ElementoTab[]; shape?: ElementoTab; oldShape?: ElementoTab; newShape?: ElementoTab
  element?: ElementoTab; newLabel?: string
}
interface BusEventos { on(evento: string, fn: (e: { context?: ContextoComando }) => void): void }
interface EdicionDirecta { isActive(): boolean; complete(): void }
interface Vista { x: number; y: number; width: number; height: number }
interface LienzoBpmn {
  viewbox(vista?: Vista): Vista
  zoom(nivel?: number | 'fit-viewport', centro?: 'auto'): number
  addMarker(id: string, marca: string): void
  removeMarker(id: string, marca: string): void
}
interface RegistroTab { get(id: string): ElementoTab | undefined }
interface SeleccionTab { select(e: ElementoTab | ElementoTab[]): void }

const nuevasEditadas = (): Editadas => ({ rutas: new Set(), etiquetas: new Set(), soltadas: new Set(), movidas: new Set(), reemplazos: {} })
const ROTULO_OPCION: Record<keyof OpcionesLienzo, string> = { fases: 'Fases como grupos', entregables: 'Entregables', numeros: 'Números en tareas' }
const SIN_REVISION: ResultadoRevision = { errores: [], avisos: [] }

export function TabDiagrama({ proc, modelo, version, bloq, cambiar, avisar, ir, revision, deshacer, rehacer, diagrama, pedirDiagrama }: ComunPestana) {
  const [op, setOp] = useState<OpcionesLienzo>({ fases: true, entregables: true, numeros: true })
  const [err, setErr] = useState('')
  const [reimportar, setReimportar] = useState(0)
  // Task 5.3: el XML que está dibujado en el lienzo, el mensaje de la exportación y el XML a la vista si no se pudo copiar.
  const [xmlEnLienzo, setXmlEnLienzo] = useState<string | null>(null)
  const [lienzoLimpio, setLienzoLimpio] = useState(true)
  const [msg, setMsg] = useState('')
  const [xmlVisible, setXmlVisible] = useState(false)
  const idBloqueo = useId()
  // El diagrama de esta versión (el del editor puede ser de la otra, de un montaje anterior).
  const gen: DiagramaCalculado | null = diagrama && diagrama.version === version ? diagrama : null
  const rev = revision.tipo === 'lista' ? revision.resultado : SIN_REVISION

  // Lo que leen los manejadores del lienzo sin esperar al render. Se ponen al día en un efecto (no en el render).
  const actual = useRef({ proc, modelo, version, bloq, op, gen, rev, cambiar, avisar, ir, deshacer, rehacer })
  useEffect(() => { actual.current = { proc, modelo, version, bloq, op, gen, rev, cambiar, avisar, ir, deshacer, rehacer } })

  // La pestaña pide el diagrama mientras está montada, con sus casillas.
  useEffect(() => { pedirDiagrama(op); return () => pedirDiagrama(null) }, [op, pedirDiagrama])

  const wrap = useRef<HTMLDivElement>(null)
  const visor = useRef<Modeler | null>(null)
  const importando = useRef(false)
  /** El diagrama cuyo XML está en el lienzo (el mapa y la geometría con que se lee lo que se hace en él). */
  const enLienzo = useRef<DiagramaCalculado | null>(null)
  /** El último cambio de la copia salió del lienzo y aún no se dibujó el diagrama que le corresponde. */
  const desdeLienzo = useRef(false)
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendienteEdicion = useRef(false)
  const enfocar = useRef<string | null>(null)
  const editadas = useRef<Editadas>(nuevasEditadas())
  const nombres = useRef<{ id: string; texto: string }[]>([])
  const marcados = useRef<string[]>([])

  /** Lo dibujado es de la copia que se ve: solo entonces se puede editar (ver arriba). */
  const alDia = useCallback((): boolean => {
    const g = enLienzo.current, a = actual.current
    return !importando.current && g !== null && g.proc === a.proc && g.version === a.version
  }, [])

  const [kaze] = useState<ConfigKaze>(() => ({
    soloLectura: () => actual.current.bloq,
    ocupado: () => !alDia(),
    mapa: () => (enLienzo.current ? enLienzo.current.mapa : {}),
    abrirFicha: (ref: EntradaMapa) => {
      const a = actual.current
      const k = ref.tipo === 'actividad' ? ref.clave : ref.tipo === 'evento' ? ref.actividad
        : ref.tipo === 'decision' ? a.modelo.decisiones.find(d => d.clave === ref.clave)?.origen : null
      if (k) a.ir('actividades', 'caracterizar', { clave: k })
    },
    deshacer: () => actual.current.deshacer(),
    rehacer: () => actual.current.rehacer(),
  }))

  /* Lo que se hizo en el lienzo pasa a la captura: estructura (sincronizar), ajustes del dibujo,
     cambios de carril y nombres. Espera a que se termine de escribir un nombre. */
  const guardarAjustes = useCallback(() => {
    const mod = visor.current, g = enLienzo.current, a = actual.current
    if (!mod) return
    // Fix round 1 de F5. Lo anotado (movidas, nombres) se olvida cuando no va a guardarse: si no, reaparecería con el
    // próximo gesto. Importando, lo que hay en el lienzo lo reemplaza lo que se importa. Con la versión bloqueada nada
    // debería poder cambiar el dibujo (lienzo.ts lo cierra); si algo lo hizo, se vuelve a dibujar lo de la captura.
    const olvidar = () => { editadas.current = nuevasEditadas(); nombres.current = []; pendienteEdicion.current = false }
    if (importando.current || !g || !g.geo) { olvidar(); return }
    if (a.bloq) { olvidar(); setReimportar(x => x + 1); return }
    const de = mod.get<EdicionDirecta>('directEditing')
    if (de && de.isActive()) { pendienteEdicion.current = true; return }
    pendienteEdicion.current = false
    // Lo dibujado no es de la copia que se ve (no debería pasar: el lienzo no deja editar entonces). Se vuelve a dibujar.
    if (!alDia()) { editadas.current = nuevasEditadas(); nombres.current = []; setReimportar(x => x + 1); return }
    const m0 = a.modelo
    const ed = editadas.current
    const foto = fotoLienzo(mod, ed.reemplazos)
    const leible = { mapa: g.mapa, geo: g.geo }
    const { ajustes, cambiosCarril } = leerAjustes(mod, leible, (m0.diagrama || {}) as AjustesDiagrama, ed)
    const origDe = (id: string): string => { let x = id, n = 0; while (Object.hasOwn(ed.reemplazos, x) && n++ < 30) x = ed.reemplazos[x]; return x }
    const ns = nombres.current.splice(0).map(n => ({ id: origDe(n.id), texto: n.texto }))
    // Prueba en seco para saber qué cambió y avisar; el cambio real va dentro de «cambiar» (deshacer).
    const seco = sincronizar(clonar(a.proc), clonar(m0), leible, foto)
    const antes = JSON.stringify(Object.assign({ formas: {}, etiquetas: {}, rutas: {}, notas: [] }, m0.diagrama || {}))
    editadas.current = nuevasEditadas()
    if (seco.mensajes.length) a.avisar(seco.mensajes.join(' '))
    if (!seco.hechos.length && JSON.stringify(ajustes) === antes && !cambiosCarril.length && !ns.length) {
      // Nada que guardar: lo que quedó en el lienzo no está en la captura, y no se queda en el dibujo.
      setReimportar(x => x + 1)
      return
    }
    const etiqueta = seco.hechos.length ? seco.hechos[0] + (seco.hechos.length > 1 ? ' y ' + (seco.hechos.length - 1) + (seco.hechos.length === 2 ? ' cambio más' : ' cambios más') : '') + ' en el diagrama'
      : ns.length ? 'Renombró en el diagrama' : cambiosCarril.length ? 'Cambió de carril en el diagrama' : 'Ajustó el diagrama'
    const que: string[] = []
    const entro = a.cambiar(etiqueta, (p, m) => {
      que.length = 0
      const r = sincronizar(p, m, leible, foto)
      const aj = clonar(ajustes)
      aj.notas.forEach(n => { if (n.ancla && Object.hasOwn(r.nuevos, n.ancla)) n.ancla = r.nuevos[n.ancla] })
      m.diagrama = aj
      cambiosCarril.forEach(c => { const x = Object.hasOwn(m.actividades, c.clave) ? m.actividades[c.clave] : undefined; if (x) { x.responsable = c.rol === 'Sin responsable' ? null : c.rol; que.push('«' + x.nombre + '» ahora la hace «' + c.rol + '»') } })
      ns.forEach(n => aplicarNombre(p, m, g.mapa, n, a.op))
      enfocar.current = r.enfocar
    }, { rechazar: topeDelLienzo, esperado: g.proc })
    if (!entro) {
      // Bloqueada o fuera de un tope (`cambiar` ya avisó), o la copia ya no es la del diagrama (`esperado`). El lienzo
      // vuelve a lo que la captura tiene.
      enfocar.current = null
      setReimportar(x => x + 1)
      return
    }
    desdeLienzo.current = true
    if (que.length && !seco.mensajes.length) a.avisar(que.join('; ') + '.')
  }, [alDia])
  const guardarRef = useRef(guardarAjustes)
  useEffect(() => { guardarRef.current = guardarAjustes }, [guardarAjustes])

  /* Las formas con errores se marcan en rojo en el lienzo. */
  const marcarErrores = useCallback(() => {
    const v = visor.current
    if (!v) return
    const canvas = v.get<LienzoBpmn>('canvas'), reg = v.get<RegistroTab>('elementRegistry')
    marcados.current.forEach(id => { try { canvas.removeMarker(id, 'kz-m-error') } catch { /* ya no está */ } })
    marcados.current = []
    actual.current.rev.errores.forEach(x => (x.ids || []).forEach(id => { if (reg.get(id) && marcados.current.indexOf(id) < 0) { canvas.addMarker(id, 'kz-m-error'); marcados.current.push(id) } }))
  }, [])
  useEffect(() => { if (!importando.current) marcarErrores() }, [revision, marcarErrores])

  const alListo = useCallback((mod: Modeler) => {
    visor.current = mod
    // Solo para las pruebas automáticas (como el prototipo): con `window.__KZ_PRUEBA` (lo fija el e2e con addInitScript),
    // el Modeler queda en `window.__kzModeler` para encuadrar el lienzo y leer sus conectores. Va también en producción
    // (el e2e corre sobre `next build`) y es inofensivo: expone el mismo Modeler que cualquiera alcanza desde las
    // herramientas del navegador, solo en su pestaña y con su sesión; los cambios pasan igual por `cambiar` y por el
    // servidor (RLS, lector del documento). No se ata a NODE_ENV porque entonces el e2e no podría usarlo.
    if (window.__KZ_PRUEBA) window.__kzModeler = mod
    const eb = mod.get<BusEventos>('eventBus')
    const soltar = (s: ElementoTab) => { editadas.current.movidas.add(s.id); (s.incoming || []).concat(s.outgoing || []).forEach(c => editadas.current.soltadas.add(c.id)); (s.attachers || []).forEach(soltar) }
    eb.on('commandStack.connection.updateWaypoints.executed', e => { if (e.context && e.context.connection) editadas.current.rutas.add(e.context.connection.id) })
    eb.on('commandStack.elements.move.executed', e => { ((e.context && e.context.shapes) || []).forEach(s => { if (s.type === 'label' && s.labelTarget) editadas.current.etiquetas.add(s.labelTarget.id); else soltar(s) }) })
    eb.on('commandStack.shape.resize.executed', e => { if (e.context && e.context.shape) soltar(e.context.shape) })
    eb.on('commandStack.shape.replace.postExecuted', e => { const c = e.context || {}; if (c.oldShape && c.newShape) editadas.current.reemplazos[c.newShape.id] = c.oldShape.id })
    eb.on('commandStack.element.updateLabel.executed', e => {
      const el = e.context && e.context.element
      if (!el) return
      const id = el.type === 'label' && el.labelTarget ? el.labelTarget.id : el.id
      if (el.type !== 'bpmn:TextAnnotation') nombres.current.push({ id, texto: e.context?.newLabel ?? '' })
    })
    // Fix round 1 de F5: ¿hay en el lienzo algo que aún no es de la captura (un gesto sin guardar, un nombre a medio
    // escribir)? Entonces no se exporta (`xmlParaExportar`). La pila del lienzo se vacía en cada importación.
    // Tras el evento: `directEditing.deactivate` se dispara antes de que la edición deje de estar activa.
    const medir = () => queueMicrotask(() => setLienzoLimpio(!mod.get<{ canUndo(): boolean }>('commandStack').canUndo() && !mod.get<EdicionDirecta>('directEditing').isActive()))
    ;['commandStack.changed', 'directEditing.activate', 'directEditing.deactivate'].forEach(n => eb.on(n, medir))
    eb.on('commandStack.changed', () => {
      if (importando.current) return
      if (temporizador.current) clearTimeout(temporizador.current)
      temporizador.current = setTimeout(() => guardarRef.current(), 260)
    })
    const alTerminarDeEscribir = () => {
      if (!pendienteEdicion.current) return
      if (temporizador.current) clearTimeout(temporizador.current)
      temporizador.current = setTimeout(() => guardarRef.current(), 60)
    }
    eb.on('directEditing.complete', alTerminarDeEscribir)
    eb.on('directEditing.cancel', alTerminarDeEscribir)
  }, [])

  useEffect(() => {
    // Un clic fuera del lienzo también termina de renombrar.
    const fuera = (e: PointerEvent) => {
      const de = visor.current && visor.current.get<EdicionDirecta>('directEditing')
      const t = e.target instanceof Node ? e.target : null
      if (de && de.isActive() && wrap.current && !wrap.current.contains(t)) de.complete()
    }
    document.addEventListener('pointerdown', fuera, true)
    return () => {
      document.removeEventListener('pointerdown', fuera, true)
      if (temporizador.current) clearTimeout(temporizador.current)
      visor.current = null
      if (window.__kzModeler) window.__kzModeler = undefined
    }
  }, [])

  // La paleta y el menú se arman al crear el lienzo: si la versión se bloquea o se libera con la pestaña abierta, se
  // vuelven a armar (`i18n.changed` es lo que diagram-js escucha para eso).
  useEffect(() => { visor.current?.get<{ fire(evento: string): void }>('eventBus').fire('i18n.changed') }, [bloq])

  const antesDeImportar = useCallback(() => { importando.current = true; setXmlEnLienzo(null) }, [])
  const alImportar = useCallback((v: Modeler, xml: string) => {
    importando.current = false
    const d = actual.current.gen
    enLienzo.current = d && d.xml === xml ? d : null
    setXmlEnLienzo(xml)
    setLienzoLimpio(!v.get<{ canUndo(): boolean }>('commandStack').canUndo())
    if (enLienzo.current && enLienzo.current.proc === actual.current.proc) desdeLienzo.current = false
    setErr('')
    const canvas = v.get<LienzoBpmn>('canvas')
    if (d && d.xml === xml) {
      const marcas: Partial<Marcas> = d.marcas
      ;(Object.keys(marcas) as (keyof Marcas)[]).forEach(k => (marcas[k] || []).forEach(id => { try { canvas.addMarker(id, 'kz-m-' + k) } catch { /* elemento ausente */ } }))
    }
    marcados.current = []
    marcarErrores()
    const foco = enfocar.current
    enfocar.current = null
    if (foco) { const el = v.get<RegistroTab>('elementRegistry').get(foco); if (el) v.get<SeleccionTab>('selection').select(el) }
  }, [marcarErrores])
  const alFallar = useCallback((mensaje: string) => {
    importando.current = false
    setXmlEnLienzo(null)
    setErr(/^No se pudo cargar el editor BPMN/.test(mensaje) ? 'No se pudo cargar el editor BPMN. Revisa tu conexión y recarga la página.' : 'El diagrama no se pudo dibujar: ' + (mensaje || 'error desconocido') + '.')
  }, [])

  // Llegó el diagrama de la copia que se ve con el mismo XML que ya está en el lienzo: no hay nada que importar. Si el
  // último cambio salió del lienzo, lo que el lienzo muestra no es ese XML (se hizo y no cambió el dibujo): se vuelve
  // a importar. Si no, basta con tomar su mapa y su geometría.
  useEffect(() => {
    if (!gen || gen.proc !== proc || importando.current || !enLienzo.current || gen.xml !== enLienzo.current.xml) return
    if (desdeLienzo.current) setReimportar(x => x + 1)
    else enLienzo.current = gen
  }, [gen, proc])

  const zoom = (f: number) => { const v = visor.current; if (!v) return; const c = v.get<LienzoBpmn>('canvas'); if (f === 0) ajustarLienzo(c as unknown as LienzoAjustable); else c.zoom(c.zoom() * f) }
  const mostrar = (ids: string[]) => {
    const v = visor.current
    if (!v || !ids || !ids.length) return
    const reg = v.get<RegistroTab>('elementRegistry')
    const els = ids.map(id => reg.get(id)).filter((e): e is ElementoTab => !!e)
    if (!els.length) return
    v.get<SeleccionTab>('selection').select(els)
    const c = v.get<LienzoBpmn>('canvas'), vb = c.viewbox()
    const b = els.reduce((r, e) => {
      const xs = e.waypoints ? e.waypoints.map(p => p.x) : [e.x, e.x + e.width]
      const ys = e.waypoints ? e.waypoints.map(p => p.y) : [e.y, e.y + e.height]
      return { x1: Math.min(r.x1, ...xs), y1: Math.min(r.y1, ...ys), x2: Math.max(r.x2, ...xs), y2: Math.max(r.y2, ...ys) }
    }, { x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity })
    c.viewbox({ x: (b.x1 + b.x2) / 2 - vb.width / 2, y: (b.y1 + b.y2) / 2 - vb.height / 2, width: vb.width, height: vb.height })
    if (wrap.current) wrap.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }
  const irAProblema = (x: ProblemaDiagrama) => {
    const destino = x.ir
    if (destino && destino.tab !== 'diagrama') ir(destino.tab, 'sub' in destino ? destino.sub : null, { clave: 'clave' in destino ? destino.clave : undefined })
    else mostrar(x.ids)
  }
  const bloqueado = revisionBloquea(revision)
  // Lo que se exporta: null mientras haya errores, no haya revisión o el diagrama no sea el de la copia que se ve.
  const xml = xmlParaExportar({ revision, proc, version, op, diagrama: gen, xmlEnLienzo, lienzoLimpio })
  const motivoBloqueo = (bloqueado && revision.tipo === 'lista') || revision.tipo === 'fallo' ? idBloqueo : undefined
  const apagado = xml ? {} : { 'aria-disabled': true as const, 'aria-describedby': motivoBloqueo }
  const base = nombreArchivo(proc.nombre) + '-' + (version === 'tobe' ? 'to-be' : 'as-is') + '-v' + modelo.numero
  const entregar = (nombre: string, datos: Blob) => { setMsg(''); const r = bajar(nombre, datos); setMsg(r.ok ? 'Archivo entregado: ' + r.nombre + '.' : r.msg) }
  const exportarBpmn = () => { if (xml) entregar(base + '.bpmn', new Blob([xml], { type: 'application/xml' })) }
  const exportarSvg = async () => {
    const v = visor.current
    if (!v || !xml) return
    try { const { svg } = await v.saveSVG(); entregar(base + '.svg', new Blob([svg], { type: 'image/svg+xml' })) } catch { setMsg('No se pudo generar el SVG.') }
  }
  const copiar = async () => {
    if (!xml) return
    if (await copiarTexto(xml)) setMsg('XML copiado. Pégalo en un archivo .bpmn para abrirlo en Bizagi u otra herramienta.')
    else setXmlVisible(true)
  }
  const ajustado = !!modelo.diagrama && (Object.keys(modelo.diagrama.formas || {}).length > 0 || Object.keys(modelo.diagrama.rutas || {}).length > 0 || Object.keys(modelo.diagrama.etiquetas || {}).length > 0)
  const restablecer = () => {
    cambiar('Restableció el diseño automático', (p, m) => { m.diagrama = { notas: (m.diagrama && m.diagrama.notas) || [] } })
    // El botón desaparece: el foco va al lienzo, no al body.
    wrap.current?.querySelector<HTMLElement>('.lienzo')?.focus()
  }
  const tog = (k: keyof OpcionesLienzo) => (
    <label className="check"><input type="checkbox" checked={op[k]} onChange={e => setOp({ ...op, [k]: e.target.checked })} /> {ROTULO_OPCION[k]}</label>
  )
  const nErrores = rev.errores.length
  return (
    <div className="diagrama">
      <div className="barra">
        {tog('fases')}{tog('entregables')}{tog('numeros')}
        <span className="barra__sep" />
        {!bloq && ajustado ? <Boton tamano="sm" onClick={restablecer}>Restablecer diseño</Boton> : null}
        <Boton tamano="sm" {...apagado} onClick={exportarBpmn}>Exportar .bpmn</Boton>
        <Boton tamano="sm" {...apagado} onClick={() => { void exportarSvg() }}>Exportar SVG</Boton>
        <Boton tamano="sm" {...apagado} onClick={() => { void copiar() }}>Copiar XML</Boton>
      </div>
      <p className="nota">{bloq ? 'Versión bloqueada: el diagrama se puede ver pero no editar.' : 'Herramientas de bpmn.io: lo que dibujas llega a la ficha. Una decisión o un evento quedan en la actividad anterior; una tarea nueva es una actividad en su fase. Pasar una tarea a otro carril cambia su responsable. Doble clic renombra; Ctrl+Z deshace.'}</p>
      {bloqueado && revision.tipo === 'lista' && <p id={idBloqueo} className="kz-field__error diagrama__bloqueo" role="status">{nErrores === 1 ? 'Hay 1 error en el diagrama' : 'Hay ' + nErrores + ' errores en el diagrama'}: corrígelo{nErrores === 1 ? '' : 's'} para exportar el proceso.</p>}
      {revision.tipo === 'fallo' && <p id={idBloqueo} className="kz-field__error diagrama__bloqueo" role="status">No se pudo revisar el diagrama: mientras tanto no se puede exportar el proceso.</p>}
      {msg && <p className="nota" role="status">{msg}</p>}
      {xmlVisible && <textarea className="kz-input kz-input--area xml" readOnly rows={8} value={xml || ''} onFocus={e => e.target.select()} aria-label="XML BPMN" />}
      <div ref={wrap} className={cx('lienzo-wrap', bloq && 'lienzo-wrap--lectura')}>
        <Diagrama xml={gen ? gen.xml : null} reimportar={reimportar} kaze={kaze} alListo={alListo} antesDeImportar={antesDeImportar} alImportar={alImportar} alFallar={alFallar} />
        {gen && !gen.xml && <div className="lienzo__vacio">{gen.avisos[0] && gen.avisos[0].texto}</div>}
        {err && <div className="lienzo__vacio">{err}</div>}
        <div className="lienzo__zoom"><button type="button" className="kz-icon-btn" aria-label="Acercar" onClick={() => zoom(1.25)}>+</button><button type="button" className="kz-icon-btn" aria-label="Alejar" onClick={() => zoom(0.8)}>−</button><button type="button" className="kz-btn kz-btn--sm" onClick={() => zoom(0)}>Ajustar</button></div>
      </div>
      <div className="leyenda">
        <span><IconoBPMN nombre="persona" tamano={14} /> Persona</span><span><IconoBPMN nombre="sistema" tamano={14} /> Sistema</span><span><IconoBPMN nombre="automatizacion" tamano={14} /> IA o automatización</span><span><IconoBPMN nombre="hoja" tamano={14} /> Con formatos</span>
        <span><i className="ley ley--ia" /> Sugerencia IA</span><span><i className="ley ley--q" /> Pregunta abierta</span><span><i className="ley ley--error" /> Con error</span>
        {gen && gen.resumen && <span className="leyenda__r">{gen.resumen.tareas} tareas · {gen.resumen.compuertas} compuertas · {gen.resumen.eventos} eventos · {gen.resumen.carriles} carriles{gen.resumen.fases ? ' · ' + gen.resumen.fases + ' fases' : ''}{gen.resumen.externos ? ' · ' + gen.resumen.externos + ' externos' : ''}</span>}
      </div>
      {revision.tipo === 'lista' && <RevisionDiagrama rev={revision.resultado} onIr={irAProblema} />}
      {revision.tipo === 'fallo' && <section className="tarjeta revd" aria-label="Revisión del diagrama"><h2 className="tarjeta__t">Revisión del diagrama</h2><p className="revd-res"><b>No se pudo revisar el diagrama.</b></p></section>}
    </div>
  )
}

/* La revisión del diagrama: errores (bloquean la exportación) y avisos. */
export function RevisionDiagrama({ rev, onIr, compacta }: { rev: ResultadoRevision | null | undefined; onIr?: (x: ProblemaDiagrama) => void; compacta?: boolean }) {
  const { errores, avisos } = rev || SIN_REVISION
  if (!errores.length && !avisos.length) return compacta ? null : <section className="tarjeta revd revd--ok"><h2 className="tarjeta__t">Revisión del diagrama</h2><p className="revd__ok">✓ Sin errores: el proceso se puede exportar.</p></section>
  const fila = (x: ProblemaDiagrama, i: number, tipo: 'error' | 'aviso') => (
    <li key={tipo + i} className={'revd__i revd__i--' + tipo}>
      <span className="revd__n">{tipo === 'error' ? 'Error' : 'Aviso'}</span>
      {onIr ? <button type="button" className="revd__t" onClick={() => onIr(x)}>{x.texto}</button> : <span className="revd__t">{x.texto}</span>}
    </li>
  )
  return (
    <section className={cx('tarjeta revd', compacta && 'revd--compacta')} aria-label="Revisión del diagrama">
      <h2 className="tarjeta__t">Revisión del diagrama<span className="revd__cuenta">{errores.length ? (errores.length === 1 ? '1 error' : errores.length + ' errores') : 'sin errores'}{avisos.length ? ' · ' + (avisos.length === 1 ? '1 aviso' : avisos.length + ' avisos') : ''}</span></h2>
      {errores.length > 0 && <p className="nota">Mientras haya errores no se puede exportar el proceso (Word, .bpmn, SVG ni XML).</p>}
      <ul className="revd__l">{errores.map((x, i) => fila(x, i, 'error'))}{(compacta ? [] : avisos).map((x, i) => fila(x, i, 'aviso'))}</ul>
    </section>
  )
}
