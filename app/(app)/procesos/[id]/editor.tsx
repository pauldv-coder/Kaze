'use client'

/* Raíz del editor de un proceso. Port de `App` (reference/captura/prototipo/src/app.jsx:18-211) y de
   `VistaProceso` (285-371), con los cambios de la Task 4.6:
   - La copia de trabajo sale del servidor (`ProcesoCargado`, con número y estado inyectados) y se
     guarda con la cola de lib/captura/guardado.ts y `guardarProcesoAction`. Fuera `almacenLocal`,
     `onSnapshot`, `usar(...)`, `EJEMPLO`, `SESION` y `p.rev`/`p.sesion`/`p.actualizado`.
   - `local`, `pila` y `rehacer` van en UN estado (lib/captura/editor.ts): el prototipo encadenaba
     efectos dentro del updater de `setPila`, que StrictMode corre dos veces.
   - `bloqueada(m)` → `bloqueada(m.estado)`; `op.forzar` ya no existe: crear el To-Be y la versión
     siguiente son server actions (4.12), y hasta entonces sus botones quedan deshabilitados.
   - Pestaña, subvista y versión viven en la URL (`window.history.replaceState`, spec §5.2).
   - Lo de la IA y los modales fuera; las pestañas son marcadores que reemplazan las tareas 4.7–4.11.
   - La pestaña abierta va dentro de `LimitePestana` (Task 4.6c): si revienta, el editor sigue en pie.
   - El diagrama (generarBPMN y revisarDiagrama) se calcula solo en el cliente y diferido (spec §5.3). */
import { useCallback, useDeferredValue, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import { Boton, type VersionSelector } from '@/components/kaze'
import { ColaGuardado, type EstadoCola } from '@/lib/captura/guardado'
import { ahora, bloqueada, clonar, conInfoDeVersiones, secuencia, sinInfoDeVersiones } from '@/lib/captura/modelo'
import { revisarDecision } from '@/lib/captura/secuencia'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama, type ResultadoRevision } from '@/lib/captura/bpmn/validar'
import {
  AVISO_CONFLICTO, avisarAlSalir, avisoBloqueada, buscarDeEnlace, conCambio, debeConciliar, deshacerUno, entraEnBloqueo, esCorteDeRed, fusionarTrasBloqueo,
  historiaInicial, infoDe, infoDeCargado, infoParaConflicto, propsIndicador, rehacerUno, volverA as volverAPaso,
  type Enlace, type Historia, type InfoVersiones, type Pestana, type Subvista,
} from '@/lib/captura/editor'
import type { ProcesoDoc, ProcesoVista, VersionId, VersionVista } from '@/lib/captura/tipos'
import type { ProcesoCargado, ProyectoVinculable } from '@/lib/data/procesos'
import type { SolicitudVista } from '@/lib/data/aprobaciones'
import { guardarProcesoAction, recargarProcesoAction, revisionProcesoAction } from '../actions'
import { Cabecera } from './_components/cabecera'
import { PanelHistorial } from './_components/historial'
import { Aviso } from './_components/ui'
import { LimitePestana } from './_components/limite-pestana'

export interface OpcionesCambio {
  /** Versión a cambiar; por defecto, la que se ve. */
  version?: VersionId
  /** La ficha cambia aunque la versión esté bloqueada (app.jsx:101). */
  ficha?: boolean
  /** El cambio sale del tablero, que ya lo pinta: no se le pide que se resincronice. */
  tablero?: boolean
}
/** Toda edición pasa por aquí: copia, cambia, apila para deshacer y programa el guardado. */
export type Cambiar = (etiqueta: string, fn: (p: ProcesoVista, m: VersionVista) => void, op?: OpcionesCambio) => void
/** ir('actividades', 'caracterizar', { clave }) · ir('fases', null, { fase }). La subvista se recuerda. */
export type Ir = (tab: Pestana, sub?: Subvista | null, op?: { clave?: string; fase?: string }) => void

/** Lo que reciben las pestañas (el `comun` de VistaProceso, app.jsx:310). */
export interface ComunPestana {
  proc: ProcesoVista; modelo: VersionVista; version: VersionId; bloq: boolean
  cambiar: Cambiar; seleccion: string | null; setSeleccion: (clave: string | null) => void; ir: Ir
  extRev: number; sub: Subvista | null; focoFase: string | null; avisar: (texto: string) => void
  /** La revisión del diagrama; null mientras el cliente la calcula (no se calcula en el servidor). */
  revision: ResultadoRevision | null; deshacer: () => void; rehacer: () => void
  solicitudes: SolicitudVista[]; clientes: { id: string; nombre: string }[]; proyectos: ProyectoVinculable[]
  yo: { id: string; nombre: string; correo: string }
}

export interface EditorProps {
  inicial: ProcesoCargado
  solicitudes: SolicitudVista[]
  clientes: { id: string; nombre: string }[]
  proyectos: ProyectoVinculable[]
  yo: { id: string; nombre: string; correo: string }
  enlace: Enlace
}

/** Una excepción que no es de red (la navegación de Next con la sesión caducada, un bug) se relanza
 *  FUERA de la cola y de cualquier promesa: Next escucha `error`/`unhandledrejection` y navega con el
 *  `NEXT_REDIRECT` (node_modules/next/dist/client/components/app-router.js:181-197). */
/** Para `useSyncExternalStore`: «¿estamos en el cliente?» no cambia nunca, no hay a qué suscribirse. */
const sinSuscripcion = (): (() => void) => () => {}

const relanzar = (e: unknown): void => { queueMicrotask(() => { throw e }) }

type Recarga = { tipo: 'conflicto'; rev: number } | { tipo: 'bloqueada'; version: VersionId } | { tipo: 'conciliar' }

/** Reinyecta número y estado en cada copia de la historia (tras un conflicto, cuando llega la info real). */
const conInfo = (h: Historia<ProcesoVista>, info: InfoVersiones): Historia<ProcesoVista> => {
  const f = (p: ProcesoVista) => conInfoDeVersiones(sinInfoDeVersiones(p), info)
  return { local: f(h.local), pila: h.pila.map(x => ({ ...x, estado: f(x.estado) })), rehacer: h.rehacer.map(x => ({ ...x, estado: f(x.estado) })) }
}

/** Para el aviso de `LimitePestana`: «No pudimos mostrar …». */
const TITULO_PESTANA: Record<Pestana, string> = {
  resumen: 'el resumen', fases: 'las fases', actividades: 'las actividades', diagrama: 'el diagrama', aprobacion: 'la aprobación',
}

function Marcador({ titulo }: { titulo: string } & Partial<ComunPestana>) {
  return <div className="tarjeta"><h2 className="tarjeta__t">{titulo}</h2></div>
}

export function Editor({ inicial, solicitudes: solicitudesIniciales, clientes, proyectos, yo, enlace }: EditorProps) {
  const id = inicial.id
  const router = useRouter()
  const [hist, setHist] = useState<Historia<ProcesoVista>>(() =>
    historiaInicial(conInfoDeVersiones(inicial.documento, infoDeCargado(inicial))))
  // Lo leen los manejadores sin esperar al render. Solo se escribe en `fijarHist`, nunca en el render.
  const histRef = useRef(hist)
  const [solicitudes, setSolicitudes] = useState(solicitudesIniciales)
  const [vista, setVista] = useState<{ tab: Pestana; sub: Subvista | null; version: VersionId; fase: string | null }>(
    { tab: enlace.tab, sub: enlace.sub, version: enlace.v, fase: null })
  const [guardado, setGuardado] = useState<EstadoCola>({ estado: 'guardado', en: inicial.updatedAt, pendientes: 0 })
  const [seleccion, setSeleccion] = useState<string | null>(null)
  const [historial, setHistorial] = useState(false)
  const [aviso, setAviso] = useState('')
  const [extRev, setExtRev] = useState(0)
  const [confTobe, setConfTobe] = useState(false)
  const [, tic] = useState(0)
  const raiz = useRef<HTMLDivElement>(null)
  const colaRef = useRef<ColaGuardado<ProcesoDoc> | null>(null)
  const revCola = useRef(inicial.rev)
  const estadoPrevio = useRef<EstadoCola | null>(null)

  const fijarHist = useCallback((h: Historia<ProcesoVista>) => { histRef.current = h; setHist(h) }, [])
  const programar = useCallback((p: ProcesoVista) => { colaRef.current?.programar(sinInfoDeVersiones(p)) }, [])

  /** Tras un conflicto, un bloqueo o al montar, lo que el servidor tiene. Solo lee, así que no va por
   *  `exclusivo`; el `fijarRev` que haga lleva el rev leído con el documento que pasa a ser la base. */
  const recargar = useCallback(async (motivo: Recarga) => {
    let r: Awaited<ReturnType<typeof recargarProcesoAction>>
    try {
      r = await recargarProcesoAction(id)
    } catch (e) {
      if (esCorteDeRed(e)) { if (motivo.tipo !== 'conciliar') setAviso('No se pudo recargar el proceso. Revisa tu conexión y recarga la página.') }
      else relanzar(e)           // la sesión caducada: que Next navegue a /login
      return
    }
    if (!r.ok) { if (motivo.tipo !== 'conciliar') setAviso(r.error + '.'); return }
    const cola = colaRef.current
    if (!cola) return            // desmontado mientras viajaba
    const p = r.proceso
    const adoptar = () => {
      cola.fijarRev(p.rev)
      fijarHist(historiaInicial(conInfoDeVersiones(p.documento, infoDeCargado(p))))
      setSolicitudes(r.solicitudes)
      setExtRev(x => x + 1)
      setGuardado(g => (g.estado === 'guardado' ? { ...g, en: p.updatedAt } : g))
    }
    const sinNadaPropio = () => debeConciliar({ revServidor: p.rev, revCola: cola.rev,
      hayHistoria: histRef.current.pila.length > 0 || histRef.current.rehacer.length > 0, hayPendientes: cola.hayPendientes() })
    if (motivo.tipo === 'conciliar') {
      if (sinNadaPropio()) adoptar()
      return
    }
    if (motivo.tipo === 'conflicto') {
      // El conflicto trajo el documento pero no número ni estado. Con el mismo rev, el documento es el
      // que ya se ve: se completa la info (también en lo editado desde entonces). Con un rev más nuevo
      // y nada propio en juego, se adopta entero (si no, número y estado quedarían viejos hasta el
      // próximo conflicto). Si el usuario ya editó, su guardado traerá otro conflicto: no se toca nada.
      if (p.rev === motivo.rev) {
        fijarHist(conInfo(histRef.current, infoDeCargado(p)))
        setSolicitudes(r.solicitudes)
      } else if (sinNadaPropio()) adoptar()
      return
    }
    // Bloqueo: solo si la cola sigue parada en él. Si ya salió otra copia, esa sigue su curso.
    const e = cola.estado
    if (e.estado !== 'error' || e.motivo !== 'bloqueada') return
    if (p.rev !== cola.rev) {
      // Alguien escribió entre el rechazo y la recarga: lo vigente manda, como en un conflicto (§5.3).
      adoptar()
      setAviso(AVISO_CONFLICTO)
      return
    }
    // Mismo rev: el servidor es la base exacta de la copia rechazada. Las versiones bloqueadas vuelven a
    // lo del servidor y la ficha y la versión libre se conservan y se vuelven a guardar (spec §5.4).
    const { proceso, difiere } = fusionarTrasBloqueo(histRef.current.local, p.documento, infoDeCargado(p))
    fijarHist(historiaInicial(proceso))
    setSolicitudes(r.solicitudes)
    setExtRev(x => x + 1)
    if (difiere) programar(proceso)
    const est = motivo.version === 'tobe' ? p.estados.tobe : p.estados.asis
    setAviso(est && bloqueada(est) ? avisoBloqueada(est) : AVISO_CONFLICTO)
  }, [id, fijarHist, programar])

  const alCambiarEstado = useEffectEvent((e: EstadoCola) => {
    const antes = estadoPrevio.current
    estadoPrevio.current = e
    setGuardado(e)
    if (entraEnBloqueo(antes, e) && e.estado === 'error') void recargar({ tipo: 'bloqueada', version: e.version ?? vista.version })
  })
  const alConflicto = useEffectEvent((doc: ProcesoDoc, rev: number) => {
    // Lo pendiente ya se descartó en la cola (spec §5.3: el último guardado no gana). Deshacer no puede
    // cruzar la copia de otra persona: la historia empieza de nuevo.
    fijarHist(historiaInicial(conInfoDeVersiones(doc, infoParaConflicto(doc, infoDe(histRef.current.local)))))
    setExtRev(x => x + 1)
    setAviso(AVISO_CONFLICTO)
    void recargar({ tipo: 'conflicto', rev })
  })

  // La cola se crea DENTRO del efecto: `destruir()` es irreversible y StrictMode monta, desmonta y
  // vuelve a montar. Una cola en `useRef` destruida en el cleanup quedaría muerta en desarrollo.
  useEffect(() => {
    const cola = new ColaGuardado<ProcesoDoc>(revCola.current, {
      enviar: (doc, rev, guardadoId) => guardarProcesoAction(id, doc, rev, guardadoId),
      esReintentable: esCorteDeRed,
      alExcepcion: relanzar,
      alCambiarEstado: e => alCambiarEstado(e),
      alConflicto: (doc, rev) => alConflicto(doc, rev),
    })
    colaRef.current = cola
    return () => {
      // Desmontar no es descargar: lo pendiente sigue intentándose en silencio hasta 2 min (spec §5.2).
      if (colaRef.current === cola) colaRef.current = null
      revCola.current = cola.rev
      cola.destruir()
    }
  }, [id])

  // Conciliar al montar (spec §5.2): con Atrás/Adelante Next restaura la página de su caché, con el
  // `inicial` de entonces. Primero solo el rev (barato); el documento, solo si hace falta.
  useEffect(() => {
    let vivo = true
    void (async () => {
      let r: Awaited<ReturnType<typeof revisionProcesoAction>>
      try {
        r = await revisionProcesoAction(id)
      } catch (e) {
        if (!esCorteDeRed(e)) relanzar(e)
        return
      }
      const cola = colaRef.current
      if (!vivo || !r.ok || !cola) return
      if (!debeConciliar({ revServidor: r.rev, revCola: cola.rev, hayPendientes: cola.hayPendientes(),
        hayHistoria: histRef.current.pila.length > 0 || histRef.current.rehacer.length > 0 })) return
      await recargar({ tipo: 'conciliar' })
    })()
    return () => { vivo = false }
  }, [id, recargar])

  const version = vista.version
  const cambiar: Cambiar = useCallback((etiqueta, fn, op = {}) => {
    const antes = histRef.current.local
    const v = op.version ?? version
    const m0 = antes.versiones[v]
    if (!m0) return
    if (!op.ficha && bloqueada(m0.estado)) { setAviso(avisoBloqueada(m0.estado)); return }
    const p = clonar(antes)
    const m = p.versiones[v]
    if (!m) return
    fn(p, m)
    fijarHist(conCambio(histRef.current, etiqueta, p, ahora()))
    if (!op.tablero) setExtRev(x => x + 1)
    programar(p)
  }, [version, fijarHist, programar])

  // Sin clonar al restaurar (el prototipo clonaba): ninguna copia de la historia se muta, porque
  // `cambiar` siempre trabaja sobre un clon.
  const deshacer = useCallback(() => {
    const r = deshacerUno(histRef.current, ahora())
    if (!r) return
    fijarHist(r.historia); setExtRev(x => x + 1); programar(r.historia.local)
    setAviso('Deshecho: ' + r.etiqueta + '.')
  }, [fijarHist, programar])
  const rehacer = useCallback(() => {
    const r = rehacerUno(histRef.current, ahora())
    if (!r) return
    fijarHist(r.historia); setExtRev(x => x + 1); programar(r.historia.local)
  }, [fijarHist, programar])
  const volverA = (i: number) => {
    const h = volverAPaso(histRef.current, i, ahora())
    if (!h) return
    fijarHist(h); setExtRev(x => x + 1); programar(h.local); setHistorial(false)
  }

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target instanceof HTMLElement ? e.target : null
      const enCampo = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)
      if (enCampo || e.defaultPrevented || !(e.ctrlKey || e.metaKey)) return
      if (t && t.closest('.lienzo')) return   // el lienzo tiene sus propios atajos
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); deshacer() }
      else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); rehacer() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [deshacer, rehacer])

  // Al ocultar o cerrar la pestaña, guardar ya lo pendiente. Sin `await`: el rechazo (la navegación de
  // la sesión caducada) se encamina, no queda suelto. Y al cerrar o recargar con algo sin guardar, avisar.
  useEffect(() => {
    const vaciar = () => { colaRef.current?.ahoraMismo().catch(relanzar) }
    const vis = () => { if (document.visibilityState === 'hidden') vaciar() }
    const salir = (e: BeforeUnloadEvent) => {
      const c = colaRef.current
      if (c && avisarAlSalir(c.estado, c.hayPendientes())) { e.preventDefault(); e.returnValue = '' }
    }
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('pagehide', vaciar)
    window.addEventListener('beforeunload', salir)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      window.removeEventListener('pagehide', vaciar)
      window.removeEventListener('beforeunload', salir)
    }
  }, [])

  useEffect(() => { if (!aviso) return undefined; const t = setTimeout(() => setAviso(''), 4200); return () => clearTimeout(t) }, [aviso])
  // «Guardado · hace N» se actualiza solo.
  useEffect(() => { const t = setInterval(() => tic(x => x + 1), 5000); return () => clearInterval(t) }, [])

  // Pestaña, subvista y versión en la URL. Sin lo que es por defecto: abrir el editor no la reescribe.
  const buscar = buscarDeEnlace({ v: version, tab: vista.tab, sub: vista.sub })
  // `replaceState` y no `router.replace` (spec §5.2): este último vuelve a ejecutar la página del servidor
  // y relee todo en cada cambio de pestaña. Next integra el `replaceState` nativo en su router
  // (node_modules/next/dist/docs/01-app/01-getting-started/04-linking-and-navigating.md, «Native History API»).
  useEffect(() => {
    if (window.location.search !== buscar) window.history.replaceState(null, '', window.location.pathname + buscar + window.location.hash)
  }, [buscar])

  // Alto de la cabecera fija: los paneles pegajosos (lista de actividades, revisión) se ubican debajo.
  useLayoutEffect(() => {
    const cab = raiz.current?.querySelector('.kz-head')
    if (!cab) return undefined
    const raizDoc = document.documentElement
    const medir = () => raizDoc.style.setProperty('--alto-cab', Math.round(cab.getBoundingClientRect().height) + 'px')
    medir()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(medir)
    ro?.observe(cab)
    return () => { ro?.disconnect(); raizDoc.style.removeProperty('--alto-cab') }
  }, [])

  const local = hist.local
  const modelo = local.versiones[version] ?? local.versiones.asis
  const bloq = bloqueada(modelo.estado)
  const ir: Ir = useCallback((t, sub, op = {}) => {
    if (op.clave) setSeleccion(op.clave)
    setVista(v => ({ ...v, tab: t, fase: op.fase ?? null, ...(sub ? { sub } : {}) }))
  }, [])
  const seq = secuencia(modelo)
  const nRev = modelo.decisiones.filter(d => revisarDecision(d, seq).length || !d.origen || !modelo.actividades[d.origen]).length
  const etiqueta = (version === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + modelo.numero
  // La revisión del diagrama (con las opciones por defecto): bloquea las exportaciones si hay errores.
  // Spec §5.3: solo en el cliente y diferida. En el servidor (y en el render de hidratación) no se
  // calcula: bloqueaba el event loop con procesos grandes. Con `useDeferredValue`, escribir no espera al
  // diagrama: React pinta primero con la revisión anterior y la recalcula en segundo plano.
  const enCliente = useSyncExternalStore(sinSuscripcion, () => true, () => false)
  const localDiferido = useDeferredValue(local)
  const versionDiferida = useDeferredValue(version)
  const revision = useMemo(() => {
    if (!enCliente) return null
    const m = localDiferido.versiones[versionDiferida] ?? localDiferido.versiones.asis
    return revisarDiagrama(localDiferido, m, generarBPMN(localDiferido, m))
  }, [enCliente, localDiferido, versionDiferida])
  const comun: ComunPestana = { proc: local, modelo, version, bloq, cambiar, seleccion, setSeleccion, ir, extRev,
    sub: vista.sub, focoFase: vista.fase, avisar: setAviso, revision, deshacer, rehacer, solicitudes, clientes, proyectos, yo }
  const versiones: VersionSelector[] = [{ id: 'asis', tipo: 'asis', version: local.versiones.asis.numero, estado: local.versiones.asis.estado }]
  if (local.versiones.tobe) versiones.push({ id: 'tobe', tipo: 'tobe', version: local.versiones.tobe.numero, estado: local.versiones.tobe.estado })

  return (
    <div className="captura" ref={raiz}>
      <div className="pagina">
        <Cabecera nombre={local.nombre} objetivo={local.objetivo} estado={modelo.estado} guardado={propsIndicador(guardado)}
          onVolver={() => router.push('/procesos')}
          onDeshacer={hist.pila.length ? deshacer : null}
          onHistorial={() => setHistorial(!historial)}
          historial={historial && <PanelHistorial pila={hist.pila} onVolverA={volverA} onCerrar={() => setHistorial(false)} />}
          versiones={versiones} version={version}
          onCambiarVersion={v => { setSeleccion(null); setVista(x => ({ ...x, version: v })) }}
          onCrearTobe={local.versiones.tobe ? undefined : () => setConfTobe(true)}
          tab={vista.tab} onCambiarTab={t => ir(t)}
          nFases={modelo.fases.length} nActividades={Object.keys(modelo.actividades).length}
          alertaActividades={nRev > 0} alertaDiagrama={!!revision && revision.errores.length > 0} />
        <div className="contenido">
          {confTobe && (
            // Crear el To-Be es una server action (4.12): el botón ocupa su sitio desde ya.
            <Aviso tono="info" acciones={[<Boton key="s" tamano="sm" variante="primario" disabled title="Disponible pronto">Crear To-Be</Boton>, <Boton key="n" tamano="sm" onClick={() => setConfTobe(false)}>Cancelar</Boton>]}>
              El To-Be empieza como copia del As-Is v{local.versiones.asis.numero}. Las mejoras se registran ahí; el As-Is no cambia.
            </Aviso>
          )}
          {bloq && vista.tab !== 'aprobacion' && (
            <Aviso tono="alerta" acciones={[<Boton key="d" tamano="sm" disabled title="Disponible pronto">Crear {(version === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + (modelo.numero + 1)} para editar</Boton>]}>
              {etiqueta} está {modelo.estado === 'aprobado' ? 'aprobada' : 'en revisión'}: nadie la edita{modelo.estado === 'aprobado' ? '' : ' mientras los aprobadores la leen'}. Una versión nueva deberá aprobarse otra vez.
            </Aviso>
          )}
          {/* Si la pestaña revienta al pintar, sale un aviso en su lugar y el editor (y su cola) sigue vivo. */}
          <LimitePestana key={vista.tab + ':' + version} titulo={TITULO_PESTANA[vista.tab]}>
            {vista.tab === 'resumen' && <Marcador titulo="Resumen" {...comun} />}
            {vista.tab === 'actividades' && <Marcador titulo="Actividades" {...comun} />}
            {vista.tab === 'fases' && <Marcador titulo="Fases" {...comun} />}
            {vista.tab === 'diagrama' && <Marcador titulo="Diagrama" {...comun} />}
            {vista.tab === 'aprobacion' && <Marcador key={version} titulo="Aprobación" {...comun} />}
          </LimitePestana>
        </div>
      </div>
      <div className="brindis" role="status" aria-live="polite">{aviso && <span>{aviso}</span>}</div>
    </div>
  )
}
