'use client'

/* Raíz del editor de un proceso. Port de `App` (reference/captura/prototipo/src/app.jsx:18-211) y de
   `VistaProceso` (285-371), con los cambios de la Task 4.6:
   - La copia de trabajo sale del servidor (`ProcesoCargado`, con número y estado inyectados) y se
     guarda con la cola de lib/captura/guardado.ts y `guardarProcesoAction`. Fuera `almacenLocal`,
     `onSnapshot`, `usar(...)`, `EJEMPLO`, `SESION` y `p.rev`/`p.sesion`/`p.actualizado`.
   - `local`, `pila` y `rehacer` van en UN estado (lib/captura/editor.ts): el prototipo encadenaba
     efectos dentro del updater de `setPila`, que StrictMode corre dos veces.
   - `bloqueada(m)` → `bloqueada(m.estado)`; `op.forzar` ya no existe: crear el To-Be y la versión
     siguiente son server actions (Task 4.12) que van por `cola.exclusivo`; con su respuesta se recarga el
     proceso y la historia empieza de nuevo (deshacer no cruza un cambio de versión hecho en el servidor).
   - Pestaña, subvista y versión viven en la URL (`window.history.replaceState`, spec §5.2).
   - Lo de la IA y los modales fuera; las pestañas son marcadores que reemplazan las tareas 4.7–4.11
     (Resumen ya es la de verdad, Task 4.7a; Fases también, Task 4.8; Actividades, Task 4.9).
   - De los modales, solo «Pegar lista» (Task 4.9): vive aquí, como en el prototipo (app.jsx:204), y las
     pestañas lo abren con `abrirModal`. «Exportar documento» (Task 6.3) lo abre el CTA de la cabecera.
   - El prefijo y los vínculos (cliente y A3) son columnas, no documento: viven en su propio estado, fuera
     de `cambiar` y del deshacer. El prefijo sube el rev y por eso va SIEMPRE por `cola.exclusivo`.
   - La pestaña abierta va dentro de `LimitePestana` (Task 4.6c): si revienta, el editor sigue en pie.
   - El diagrama (generarBPMN y revisarDiagrama) se calcula solo en el cliente, en un Web Worker (spec §5.3, Task 4.7b).
     Con la pestaña Diagrama montada (Task 5.2), el mismo worker devuelve también el BPMN del lienzo (`pedirDiagrama`).
   - Task 4.7b: la pestaña y la versión iniciales salen de la URL del cliente (`useSearchParams`), no del
     `searchParams` del servidor; un campo con el foco se resincroniza cuando llega un documento ajeno
     (`DocumentoAjeno`); `beforeunload` ve el borrador de un campo; y tras Atrás/Adelante no se edita hasta
     conciliar.
   - Task 7.1: la pestaña Aprobación es la de verdad (`TabAprobacion`). «Enviar a revisión» sube el rev: va por
     `cola.exclusivo` (`enviarARevision`, con `enviarCopia` de lib/captura/envio.ts) con el contenido `inert`, y no
     reinicia la historia: la versión enviada queda en revisión en todas sus copias y deshacer la respeta (4.12).
     Mientras viaja, la cabecera (fuera del contenido) no exporta ni deshace, y «Enviando a revisión…» se anuncia en una
     región viva fuera del contenido `inert`; si el editor se va a medio envío (su cola se destruye), el envío se
     abandona en silencio (fix round 1 de la 7.1). */
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { Boton, type VersionSelector } from '@/components/kaze'
import { ColaGuardado, type EstadoCola } from '@/lib/captura/guardado'
import { ahora, bloqueada, conInfoDeVersiones, secuencia, sinInfoDeVersiones } from '@/lib/captura/modelo'
import { mismoJson } from '@/lib/captura/json'
import { etiquetaVersion, type Seleccion } from '@/lib/captura/aprobacion'
import { textoTrasRecarga } from '@/lib/captura/seguimiento'
import { ENVIANDO, enviarCopia, excepcionEnvio, type DiagramaDeCopia, type EnvioLeido } from '@/lib/captura/envio'
import { conPunto } from '@/lib/captura/formato'
import {
  leerRegistro, leerReenvio, leerRetiro, REENVIANDO, REGISTRANDO, RETIRANDO, seguirAccion, type RespuestaSeguimiento, type SeguimientoHecho, type SeguimientoLeido, type VueltaSeguimiento,
} from '@/lib/captura/seguimiento'
import { revisarDecision } from '@/lib/captura/secuencia'
import { alertaDiagrama, type EstadoRevision, type OpcionesLienzo } from '@/lib/captura/bpmn/revision'
import {
  AVISO_CONFLICTO, avisarAlSalir, avisoBloqueada, buscarDeEnlace, enlaceDeBusqueda, campoFueraDeTope, conCambio, curarTobe, debeConciliar, deshacerEnEditor, entraEnBloqueo, ERROR_PREFIJO,
  esCorteDeRed, esNavegacionDeNext, fusionarTrasBloqueo, historiaInicial, infoDe, infoDeCargado, infoParaConflicto, leerCambioPrefijo, leerCambioVersion, normalizarPrefijo, propsIndicador,
  prepararCambio, rehacerEnEditor, TEXTO_MOTIVO, volverAEnEditor,
  type CambioPrefijo, type OpcionesPreparar, type Historia, type InfoVersiones, type PasoEditor, type Pestana, type RespuestaPrefijo, type RespuestaVersion, type Subvista,
} from '@/lib/captura/editor'
import type { ProcesoDoc, ProcesoVista, VersionId, VersionVista } from '@/lib/captura/tipos'
import type { ProcesoCargado, ProyectoVinculable } from '@/lib/data/procesos'
import type { SolicitudVista } from '@/lib/data/aprobaciones'
import {
  cambiarPrefijoAction, cambiarVinculosAction, crearTobeAction, crearVersionSiguienteAction, enviarARevisionAction, guardarProcesoAction, recargarProcesoAction,
  reenviarCorreoAction, registrarManualAction, retirarAction, revisionProcesoAction,
} from '../actions'
import { Cabecera } from './_components/cabecera'
import { PanelHistorial } from './_components/historial'
import { AvisarCampo, Aviso, BorradoresSinGuardar, DocumentoAjeno, ProcesoActual } from './_components/ui'
import { useRevisionDiagrama, type DiagramaCalculado } from './_components/usar-revision'
import { LimitePestana } from './_components/limite-pestana'
import { TabResumen } from './_components/tab-resumen'
import { TabFases } from './_components/tab-fases'
import { TabActividades } from './_components/tab-actividades'
import { TabDiagrama } from './_components/tab-diagrama'
import { TabAprobacion } from './_components/tab-aprobacion'
import { calcularDiagramaDocumento } from './_components/diagrama-documento'
import { svgDelDiagrama } from './_components/lienzo'
import { ModalPegar } from './_components/modal-pegar'
import { ModalDocumento } from './_components/modal-documento'

/** `ficha`, `rechazar` (Task 5.2) y `esperado` (fix round 1 de F5): ver `OpcionesPreparar` en lib/captura/editor.ts.
 *  Con un motivo de `rechazar`, el cambio no se apila ni se guarda, y el motivo sale en el aviso: lo usa el lienzo,
 *  que no puede apagar antes lo que dibuja con las herramientas de bpmn.io. */
export interface OpcionesCambio extends OpcionesPreparar {
  /** Versión a cambiar; por defecto, la que se ve. */
  version?: VersionId
  /** El cambio sale del tablero, que ya lo pinta: no se le pide que se resincronice. */
  tablero?: boolean
}
/** Toda edición pasa por aquí: copia, cambia, apila para deshacer y programa el guardado. false si no entró (versión
 *  bloqueada o `rechazar`). */
export type Cambiar = (etiqueta: string, fn: (p: ProcesoVista, m: VersionVista) => void, op?: OpcionesCambio) => boolean
/** Una sección de una pestaña a la que se llega con el foco (Task 7.4): la de los cambios pedidos, en el Resumen. */
export type Ancla = 'cambios-pedidos'
/** ir('actividades', 'caracterizar', { clave }) · ir('fases', null, { fase }) · ir('resumen', null, { ancla }). La
 *  subvista se recuerda. */
export type Ir = (tab: Pestana, sub?: Subvista | null, op?: { clave?: string; fase?: string; ancla?: Ancla }) => void

/** Los modales que abren las pestañas (app.jsx:31, `setModal`). Sin la IA, solo «Pegar lista». */
export type ModalPestana = { tipo: 'pegar'; destino: string }

/** Lo que la pestaña Aprobación envía (Task 7.1): la versión, la selección y lo que ya calculó de la copia que ve. */
export interface EnvioPestana { version: VersionId; seleccion: Seleccion; previo: DiagramaDeCopia | null }
/** Cómo terminó: entró, o su error con la copia que quedó en pantalla (el error vale mientras se vea esa) y si no se
 *  sabe si llegó (`dudoso`: la pestaña ofrece «Actualizar»). `error` null: no hay nada que decir (otro trabajo en
 *  curso, o el editor se fue a medio envío). */
export type EnvioHecho = { ok: true } | { ok: false; error: string | null; dudoso: boolean; copia: ProcesoVista }

/** Lo que la pestaña Aprobación registra a mano (Task 7.3, §6.6). `nombre`: de la persona, para lo que se le dice. */
export interface RegistroPestana { solicitudId: string; personaId: string; decision: 'aprobado' | 'cambios'; comentario: string | null; fecha: string; nombre: string }
/** Lo que retira de revisión. `etiqueta`: «As-Is v1». */
export interface RetiroPestana { solicitudId: string; version: VersionId; etiqueta: string }
/** «Reenviar» un correo automático (Task 7.6b). `correo`: «la invitación de Marta Ríos», para los avisos. */
export interface ReenvioPestana { solicitudId: string; clave: string; correo: string }
/** Cómo terminó un registro o un retiro: `SeguimientoHecho` (lib/captura/seguimiento.ts). */
export type { SeguimientoHecho }

/** Las columnas `client_id` y `project_id` del proceso (§5.5). */
export interface Vinculos { clientId: string; projectId: string | null }

/** Lo que reciben las pestañas (el `comun` de VistaProceso, app.jsx:310). */
export interface ComunPestana {
  proc: ProcesoVista; modelo: VersionVista; version: VersionId; bloq: boolean
  cambiar: Cambiar; seleccion: string | null; setSeleccion: (clave: string | null) => void; ir: Ir
  extRev: number; sub: Subvista | null; focoFase: string | null; avisar: (texto: string) => void
  /** La sección a la que se llegó con `ir(…, { ancla })`: la pestaña le lleva el foco al montarse. */
  focoAncla: Ancla | null
  abrirModal: (m: ModalPestana) => void
  /** La revisión del diagrama: calculándose (también en el servidor, que no la calcula), lista o fallida. */
  revision: EstadoRevision; deshacer: () => void; rehacer: () => void
  /** El diagrama del lienzo (Task 5.2): lo calcula el worker de la revisión mientras la pestaña Diagrama lo pide con
   *  `pedirDiagrama(opciones)` (y deja de pedirlo con null al desmontarse). */
  diagrama: DiagramaCalculado | null; pedirDiagrama: (op: OpcionesLienzo | null) => void
  solicitudes: SolicitudVista[]; clientes: { id: string; nombre: string }[]; proyectos: ProyectoVinculable[]
  yo: { id: string; nombre: string; correo: string }
  /** El origen de los enlaces de los correos de aprobación (`KAZE_URL`, Task 7.2): lo calcula la página en el servidor. */
  origen: string
  /** Columnas del proceso, no del documento: no pasan por `cambiar` ni por el deshacer. */
  prefijo: string; haySolicitudes: boolean; vinculos: Vinculos
  /** null si se cambiaron; si no, el texto del error. */
  cambiarVinculos: (v: Vinculos) => Promise<string | null>
  /** Por `cola.exclusivo` (spec §5.2): espera a que se guarde lo pendiente, y lo que se edite mientras
   *  viaja sale después, con el rev nuevo. */
  cambiarPrefijo: (prefijo: string) => Promise<CambioPrefijo>
  /** «Enviar … a revisión» (Task 7.1): por `cola.exclusivo`, con el contenido `inert` mientras tanto (`ocupado`).
   *  Con ok, la versión ya está en revisión (y la lista trae su solicitud, si la recarga pudo). No rechaza nunca. */
  enviarARevision: (e: EnvioPestana) => Promise<EnvioHecho>
  /** Trae el proceso y sus solicitudes (la pestaña Aprobación al montarse y con «Actualizar»). `pedida`: la pidió el
   *  usuario, y si falla se le avisa. Sin pedirla, no en la carga del editor: lo trajo la página. true si los trajo. */
  actualizarAprobacion: (pedida: boolean) => Promise<boolean>
  /** Registrar a mano y retirar de revisión (Task 7.3): no suben el rev, pero como el envío dejan el contenido `inert`
   *  mientras viajan (`ocupado`) y luego traen el proceso y sus solicitudes. No rechazan nunca. */
  registrarRespuesta: (r: RegistroPestana) => Promise<SeguimientoHecho>
  retirarSolicitud: (r: RetiroPestana) => Promise<SeguimientoHecho>
  /** «Reenviar» un correo automático (Task 7.6b): como registrar a mano (no sube el rev, contenido `inert` mientras viaja,
   *  luego la recarga). Que el correo no salga no es un error: lo dice su línea tras la recarga. No rechaza nunca. */
  reenviarCorreo: (r: ReenvioPestana) => Promise<SeguimientoHecho>
  /** Una acción está en vuelo (crear una versión, enviar a revisión, registrar a mano, retirar): el contenido está `inert`. */
  ocupado: boolean
  /** Restaurado de la caché del router y aún sin conciliar (4.7b): lo del servidor llega con la conciliación. */
  conciliando: boolean
}

export interface EditorProps {
  inicial: ProcesoCargado
  solicitudes: SolicitudVista[]
  clientes: { id: string; nombre: string }[]
  proyectos: ProyectoVinculable[]
  yo: { id: string; nombre: string; correo: string }
  /** El origen de los enlaces de los correos de aprobación (`KAZE_URL` o, de respaldo, las cabeceras; Task 7.2). */
  origen: string
  /** Distinto en cada render del servidor. Si ya se montó, este montaje es una restauración de la caché del
   *  router (Atrás/Adelante) con un `inicial` que puede ser viejo: no se edita hasta conciliar. */
  cargaId: string
}

/** Una excepción que no es de red (la navegación de Next con la sesión caducada, un bug) se relanza
 *  FUERA de la cola y de cualquier promesa: Next escucha `error`/`unhandledrejection` y navega con el
 *  `NEXT_REDIRECT` (node_modules/next/dist/client/components/app-router.js:181-197). */
/** Los `cargaId` que ya se montaron en esta pestaña. Un montaje con uno de ellos viene de la caché del router
 *  de Next (Atrás/Adelante): su `inicial` es el de entonces. Solo se escribe en un efecto, así que en el
 *  servidor está siempre vacío y la hidratación coincide. */
const cargasMontadas = new Set<string>()
/** Tope de la espera a conciliar tras Atrás/Adelante (ver la conciliación al montar). */
const ESPERA_CONCILIAR = 10_000

const relanzar = (e: unknown): void => { queueMicrotask(() => { throw e }) }

/** Un corte de red se vuelve un valor; cualquier otra cosa (la navegación de la sesión caducada, un bug)
 *  se sigue propagando, así que el `NEXT_REDIRECT` llega a Next (sección 1 del plan). */
const SIN_RED = 'sin_red' as const
const redOLanzar = (e: unknown): typeof SIN_RED => { if (esCorteDeRed(e)) return SIN_RED; throw e }

/** `ajeno`: el servidor cambió fuera de la cola (la acción del prefijo o la de una versión respondió
 *  conflicto o error; la pestaña Aprobación trae las respuestas, Task 7.1); `sinAviso`: quien la pide ya avisó, y su
 *  aviso no se pisa; `pedida`: la pidió el usuario («Actualizar»), y si falla se avisa; `alFallar`: no se pudo traer;
 *  `alTraer`: trajo Y aplicó el número y el estado de las versiones a la copia (fix round 1 de la 7.2–7.4, A-M3: con algo
 *  propio pendiente y un rev más nuevo en el servidor, solo se dejan las solicitudes, y eso no es «ya se sabe»). `version`: se creó el To-Be
 *  o la versión siguiente (Task 4.12); `callada`: si falla, no se avisa (lo hace el aviso de reintento).
 *  `estructura`: un guardado se rechazó con `estructura` sin un campo fuera de tope (revisión de la 4.12). */
type Recarga = { tipo: 'conflicto'; rev: number } | { tipo: 'bloqueada'; version: VersionId } | { tipo: 'conciliar' }
  | { tipo: 'ajeno'; sinAviso?: boolean; pedida?: boolean; alFallar?: () => void; alTraer?: (s: SolicitudVista[]) => void }
  | { tipo: 'version'; callada?: boolean; alFallar?: (f: FalloRecarga) => void } | { tipo: 'estructura' }
/** Por qué no se pudo traer el proceso: un corte de red, otra excepción (un 500 de la acción, un 502/504 del proxy:
 *  reintentar puede servir en los dos) o la respuesta del servidor (`{ ok: false, error }`: no). */
type FalloRecarga = 'red' | 'excepcion' | { error: string }
/** La regla común de `crearVersion` y `hastaAdoptar` (fix round 1 de la 4.13): solo una respuesta del servidor que dice
 *  qué pasó deja de reintentar; un corte de red u otra excepción siguen (una navegación de sesión caducada desmonta
 *  el editor, y eso corta la espera). */
const paraDeReintentar = (f: FalloRecarga | undefined): f is { error: string } => typeof f === 'object'
/** El aviso fijo tras crear el To-Be con la recarga fallida (Task 4.13): se reintenta (`enVuelo`: una recarga viaja) o,
 *  si el servidor respondió con un error, se para y pide recargar la página. */
type RecargaTobe = { tipo: 'esperando'; enVuelo: boolean } | { tipo: 'perdido'; error: string }
/** Las recargas que no responden a algo que el usuario está mirando: si fallan, no se avisa. */
const callada = (m: Recarga): boolean =>
  m.tipo === 'conciliar' || (m.tipo === 'ajeno' && !m.pedida) || m.tipo === 'estructura' || (m.tipo === 'version' && m.callada === true)
/** Espera antes del reintento número `i` de la recarga tras crear el To-Be: 1, 2, 4 y 8 s, y de ahí 8 s. */
const esperaRecarga = (i: number): number => Math.min(8000, 1000 * 2 ** i)
/** Aviso fijo mientras el To-Be creado no se pudo traer (revisión de la 4.12). */
const AVISO_RECARGA_TOBE = 'El To-Be se creó, pero no pudimos traerlo del servidor. Lo seguimos intentando; mientras tanto el proceso no se puede editar.'
const AVISO_TOBE_CURADO = 'El proceso ya tiene To-Be: lo trajimos del servidor y tus cambios se conservan.'
/** Tras un error del servidor (Task 4.13): reintentar no lo arregla. */
const AVISO_TOBE_PERDIDO = 'El To-Be se creó, pero no pudimos traerlo: recarga la página para seguir.'
/** «Reintentar» pulsado con una recarga ya en vuelo (Task 4.13). */
const AVISO_YA_INTENTANDO = 'Ya lo estamos intentando: espera un momento.'
const esEstructura = (e: EstadoCola | null): boolean => e !== null && e.estado === 'error' && e.motivo === 'estructura'

/** Reinyecta número y estado en cada copia de la historia (tras un conflicto, cuando llega la info real). */
const conInfo = (h: Historia<ProcesoVista>, info: InfoVersiones): Historia<ProcesoVista> => {
  const f = (p: ProcesoVista) => conInfoDeVersiones(sinInfoDeVersiones(p), info)
  return { local: f(h.local), pila: h.pila.map(x => ({ ...x, estado: f(x.estado) })), rehacer: h.rehacer.map(x => ({ ...x, estado: f(x.estado) })) }
}

/** Para el aviso de `LimitePestana`: «No pudimos mostrar …». */
const TITULO_PESTANA: Record<Pestana, string> = {
  resumen: 'el resumen', fases: 'las fases', actividades: 'las actividades', diagrama: 'el diagrama', aprobacion: 'la aprobación',
}
const TITULO_MODAL: Record<ModalPestana['tipo'], string> = { pegar: 'la lista para pegar' }

export function Editor({ inicial, solicitudes: solicitudesIniciales, clientes, proyectos, yo, origen, cargaId }: EditorProps) {
  const id = inicial.id
  const router = useRouter()
  // La URL del cliente, no el `searchParams` del servidor: con Atrás, Next restaura la página de su caché con
  // el de la primera carga, pero la URL tiene la pestaña y la versión de cuando se salió (replaceState).
  const busqueda = useSearchParams()
  const [hist, setHist] = useState<Historia<ProcesoVista>>(() =>
    historiaInicial(conInfoDeVersiones(inicial.documento, infoDeCargado(inicial))))
  // Lo leen los manejadores sin esperar al render. Solo se escribe en `fijarHist`, nunca en el render.
  const histRef = useRef(hist)
  const [solicitudes, setSolicitudes] = useState(solicitudesIniciales)
  const [vista, setVista] = useState<{ tab: Pestana; sub: Subvista | null; version: VersionId; fase: string | null; ancla: Ancla | null }>(() => {
    const e = enlaceDeBusqueda(busqueda, inicial.documento.versiones.tobe !== null && inicial.numeros.tobe !== null)
    return { tab: e.tab, sub: e.sub, version: e.v, fase: null, ancla: null }
  })
  const [guardado, setGuardado] = useState<EstadoCola>({ estado: 'guardado', en: inicial.updatedAt, pendientes: 0 })
  const [seleccion, setSeleccion] = useState<string | null>(null)
  const [historial, setHistorial] = useState(false)
  const [modal, setModal] = useState<ModalPestana | null>(null)
  // «Exportar documento» (Task 6.3), abierto desde el CTA de la cabecera.
  const [documento, setDocumento] = useState(false)
  const [aviso, setAviso] = useState('')
  const [extRev, setExtRev] = useState(0)
  // Las opciones del lienzo mientras la pestaña Diagrama está montada (ella las fija y las suelta): null = no se pide.
  const [opLienzo, setOpLienzo] = useState<OpcionesLienzo | null>(null)
  // Sube cuando el documento se reemplaza por el del servidor: los campos con el foco se resincronizan.
  const [ajeno, setAjeno] = useState(0)
  // Restaurado de la caché del router: hasta conciliar, el contenido es `inert` (ver la conciliación).
  const [conciliando, setConciliando] = useState(() => cargasMontadas.has(cargaId))
  // Los campos con texto escrito y aún sin commit (Entrada los anota), para `beforeunload`.
  const borradores = useRef(new Set<object>())
  const [confTobe, setConfTobe] = useState(false)
  // Crear el To-Be o la versión siguiente está en vuelo (Task 4.12). El ref lo leen los manejadores sin
  // esperar al render; el estado pinta el contenido `inert` y los botones deshabilitados.
  const [creando, setCreando] = useState(false)
  const creandoRef = useRef(false)
  // Lo que dice la región viva de fuera del contenido mientras el envío viaja (y apaga la cabecera), o null.
  const [trabajo, setTrabajo] = useState<string | null>(null)
  // El To-Be se creó pero su recarga falló: se reintenta (`hastaAdoptar`) y el aviso fijo ofrece «Reintentar»; si el
  // servidor respondió con un error, el aviso pide recargar la página.
  const [recargaTobe, setRecargaTobe] = useState<RecargaTobe | null>(null)
  const despertarRecarga = useRef<(() => void) | null>(null)
  const avisoTobe = useRef<HTMLDivElement>(null)
  const montado = useRef(false)
  useEffect(() => {
    montado.current = true
    return () => { montado.current = false; despertarRecarga.current?.() }
  }, [])
  const [prefijo, setPrefijo] = useState(inicial.prefijo)
  const [vinculos, setVinculos] = useState<Vinculos>({ clientId: inicial.clientId, projectId: inicial.projectId })
  const [haySolicitudes, setHaySolicitudes] = useState(inicial.haySolicitudes)
  const [, tic] = useState(0)
  // «Guardado · hace N s» depende del reloj: el servidor y el primer render del cliente no coinciden (React #418). El primer
  // render va sin «hace N»; se pone al montar (Task 8.2).
  const [hidratado, setHidratado] = useState(false)
  useEffect(() => setHidratado(true), [])
  const raiz = useRef<HTMLDivElement>(null)
  const colaRef = useRef<ColaGuardado<ProcesoDoc> | null>(null)
  const revCola = useRef(inicial.rev)
  const estadoPrevio = useRef<EstadoCola | null>(null)

  const fijarHist = useCallback((h: Historia<ProcesoVista>) => { histRef.current = h; setHist(h) }, [])
  const programar = useCallback((p: ProcesoVista) => { colaRef.current?.programar(sinInfoDeVersiones(p)) }, [])
  /** La copia de trabajo pasa a ser una que viene del servidor (conflicto, bloqueo, conciliación): la historia
   *  empieza de nuevo (deshacer no cruza la copia de otra persona), el tablero se resincroniza y los campos con
   *  el foco también (`DocumentoAjeno`). TODOS esos caminos pasan por aquí: así ninguno puede olvidarse de los
   *  campos (el del bloqueo lo hacía a mano y nada lo vigilaba; revisión de la 4.7b). */
  const reemplazarDocumento = useCallback((p: ProcesoVista) => {
    fijarHist(historiaInicial(p))
    setExtRev(x => x + 1)
    setAjeno(x => x + 1)
  }, [fijarHist])

  /** Tras un conflicto, un bloqueo, una versión nueva o al montar, lo que el servidor tiene. Solo lee, así que no
   *  va por `exclusivo`; el `fijarRev` que haga lleva el rev leído con el documento que pasa a ser la base.
   *  true si la copia de trabajo pasó a ser la del servidor. */
  const recargar = useCallback(async (motivo: Recarga): Promise<boolean> => {
    let r: Awaited<ReturnType<typeof recargarProcesoAction>>
    try {
      r = await recargarProcesoAction(id)
    } catch (e) {
      if (esCorteDeRed(e)) {
        if (!callada(motivo)) setAviso('No se pudo recargar el proceso. Revisa tu conexión y recarga la página.')
        if (motivo.tipo === 'version') motivo.alFallar?.('red')
      } else {
        relanzar(e)           // la sesión caducada: que Next navegue a /login
        if (motivo.tipo === 'version') motivo.alFallar?.('excepcion')
      }
      if (motivo.tipo === 'ajeno') motivo.alFallar?.()
      return false
    }
    if (!r.ok) {
      if (!callada(motivo)) setAviso(r.error + '.')
      if (motivo.tipo === 'version') motivo.alFallar?.({ error: r.error })
      if (motivo.tipo === 'ajeno') motivo.alFallar?.()
      return false
    }
    const cola = colaRef.current
    if (!cola) { if (motivo.tipo === 'ajeno') motivo.alFallar?.(); return false }      // desmontado mientras viajaba
    const p = r.proceso
    // Las columnas no están en el documento ni en la historia: lo del servidor manda siempre.
    setPrefijo(p.prefijo)
    setVinculos({ clientId: p.clientId, projectId: p.projectId })
    setHaySolicitudes(p.haySolicitudes)
    const adoptar = () => {
      cola.fijarRev(p.rev)
      reemplazarDocumento(conInfoDeVersiones(p.documento, infoDeCargado(p)))
      setSolicitudes(r.solicitudes)
      setGuardado(g => (g.estado === 'guardado' ? { ...g, en: p.updatedAt } : g))
    }
    /** La copia pasa a ser `c.proceso` (lo del servidor con lo local que vale), del mismo rev que el servidor: la
     *  cola suelta lo de la copia vieja (si nada viaja: si algo viaja, su respuesta sigue su curso), el indicador
     *  guarda la hora del último guardado conocido, y si difiere del servidor se vuelve a guardar. */
    const curar = (c: { proceso: ProcesoVista; difiere: boolean }) => {
      reemplazarDocumento(c.proceso)
      setSolicitudes(r.solicitudes)
      if (!cola.enVuelo) cola.descartar()
      setGuardado(g => (g.estado === 'guardado' ? { ...g, en: p.updatedAt } : g))
      if (c.difiere) programar(c.proceso)
    }
    const sinNadaPropio = () => debeConciliar({ revServidor: p.rev, revCola: cola.rev,
      hayHistoria: histRef.current.pila.length > 0 || histRef.current.rehacer.length > 0, hayPendientes: cola.hayPendientes() })
    if (motivo.tipo === 'conciliar') {
      // Nada propio en juego salvo, quizá, un campo a medio escribir: si la copia que llega cambió ese campo,
      // su borrador pasa a lo nuevo (`DocumentoAjeno`); que no sea en silencio (revisión de la 4.7b).
      if (sinNadaPropio()) {
        const habiaBorrador = borradores.current.size > 0
        adoptar()
        if (habiaBorrador) setAviso(AVISO_CONFLICTO)
        return true
      }
      return false
    }
    if (motivo.tipo === 'version') {
      // La acción entró (Task 4.12): número, estado o To-Be nuevos, y el rev que la acción subió. Mientras
      // viajaba el contenido estuvo `inert`; aun así, lo que la cola tuviera de antes es de la copia vieja
      // (sin el To-Be que ahora existe): se suelta, y la historia empieza de nuevo con lo del servidor.
      if (!cola.enVuelo) cola.descartar()      // `descartar` exige nada en vuelo; si algo viaja, su respuesta sigue su curso
      adoptar()
      return true
    }
    if (motivo.tipo === 'ajeno') {
      // Otra escritura subió el rev sin pasar por la cola. Sin nada propio en vuelo, lo vigente se adopta ya
      // (deshacer no cruza la copia de otra persona, como en un conflicto); si lo hay, su guardado traerá
      // el conflicto de siempre. Con el mismo rev, el documento es el que se ve, pero número y estado pueden
      // no serlo (un retiro no sube el rev, Task 4.12): se completa la info, como tras un conflicto.
      // `alTraer` solo cuando la copia quedó con el número y el estado del servidor (A-M3): con las solicitudes de
      // ahora (Task 7.3: el aviso tras registrar a mano sale de ellas).
      if (p.rev > cola.rev && !cola.hayPendientes()) { adoptar(); if (!motivo.sinAviso) setAviso(AVISO_CONFLICTO); motivo.alTraer?.(r.solicitudes); return true }
      const c = p.rev === cola.rev ? curarTobe(histRef.current.local, p.documento, infoDeCargado(p)) : null
      if (c) {
        // El To-Be existe en el servidor y no aquí (se creó y su recarga falló; o `ya_existe`): sin él ningún
        // guardado entra (`estructura`). Entra el del servidor y se conservan el As-Is y la ficha locales.
        curar(c)
        if (!motivo.sinAviso) setAviso(AVISO_TOBE_CURADO)
        motivo.alTraer?.(r.solicitudes)
        return true
      }
      // Solo si número o estado cambiaron (Task 7.1): la pestaña Aprobación recarga al montarse, y una copia nueva
      // (otra identidad) sin cambios haría recalcular su revisión y fallar un envío en curso («el proceso cambió»).
      if (p.rev === cola.rev && !mismoJson(infoDe(histRef.current.local), infoDeCargado(p))) fijarHist(conInfo(histRef.current, infoDeCargado(p)))
      setSolicitudes(r.solicitudes)
      // Con el mismo rev, la info quedó como la del servidor. Con otro (algo propio pendiente, que traerá el conflicto;
      // o un rev más viejo que el de la cola), no: solo las solicitudes.
      if (p.rev === cola.rev) motivo.alTraer?.(r.solicitudes)
      return false
    }
    if (motivo.tipo === 'estructura') {
      // Red de seguridad (revisión de la 4.12): un `estructura` sin campo fuera de tope puede ser un To-Be que
      // existe en el servidor y no aquí. Solo si la cola sigue parada en él, sin nada en vuelo y con el mismo rev
      // (la base exacta de la copia rechazada); si el desacuerdo es otro, no se toca nada.
      const e = cola.estado
      if (e.estado !== 'error' || e.motivo !== 'estructura' || cola.enVuelo || p.rev !== cola.rev) return false
      const c = curarTobe(histRef.current.local, p.documento, infoDeCargado(p))
      if (!c) return false
      curar(c)
      setAviso(AVISO_TOBE_CURADO)
      return true
    }
    if (motivo.tipo === 'conflicto') {
      // El conflicto trajo el documento pero no número ni estado. Con el mismo rev, el documento es el
      // que ya se ve: se completa la info (también en lo editado desde entonces). Con un rev más nuevo
      // y nada propio en juego, se adopta entero (si no, número y estado quedarían viejos hasta el
      // próximo conflicto). Si el usuario ya editó, su guardado traerá otro conflicto: no se toca nada.
      if (p.rev === motivo.rev) {
        fijarHist(conInfo(histRef.current, infoDeCargado(p)))
        setSolicitudes(r.solicitudes)
      } else if (sinNadaPropio()) { adoptar(); return true }
      return false
    }
    // Bloqueo: solo si la cola sigue parada en él. Si ya salió otra copia, esa sigue su curso.
    const e = cola.estado
    // Con algo en vuelo (salió otra copia, o la del bloqueo aún no cerró su cadena) tampoco: su respuesta trae
    // el estado siguiente, y `descartar` exige que no haya nada viajando.
    if (e.estado !== 'error' || e.motivo !== 'bloqueada' || cola.enVuelo) return false
    // Desde aquí la copia rechazada deja de estar en pantalla: la cola la suelta (`descartar`, Task 4.12).
    // Si no, se quedaba con ella, el indicador seguía en «No se pudo guardar» y `exclusivo` no corría (crear
    // la versión siguiente desde aquí fallaba con «tus cambios pendientes no se pudieron guardar»).
    if (p.rev !== cola.rev) {
      // Alguien escribió entre el rechazo y la recarga: lo vigente manda, como en un conflicto (§5.3).
      cola.descartar()
      adoptar()
      setAviso(AVISO_CONFLICTO)
      return true
    }
    // Mismo rev: el servidor es la base exacta de la copia rechazada. Las versiones bloqueadas vuelven a
    // lo del servidor y la ficha y la versión libre se conservan y se vuelven a guardar (spec §5.4).
    // `curar` conserva la hora del último guardado: `descartar` emite «Guardado» con la de la cola, que no la
    // tiene si en esta sesión no se guardó nada (revisión de la 4.12).
    curar(fusionarTrasBloqueo(histRef.current.local, p.documento, infoDeCargado(p)))
    const est = motivo.version === 'tobe' ? p.estados.tobe : p.estados.asis
    setAviso(est && bloqueada(est) ? avisoBloqueada(est) : AVISO_CONFLICTO)
    return true
  }, [id, fijarHist, programar, reemplazarDocumento])

  const alCambiarEstado = useEffectEvent((e: EstadoCola) => {
    const antes = estadoPrevio.current
    estadoPrevio.current = e
    setGuardado(e)
    if (entraEnBloqueo(antes, e) && e.estado === 'error') void recargar({ tipo: 'bloqueada', version: e.version ?? vista.version })
    // Topes del documento (spec §5.3): si aun así un campo pasa de uno, el aviso dice cuál.
    if (esEstructura(e) && !esEstructura(antes)) {
      const f = campoFueraDeTope(sinInfoDeVersiones(histRef.current.local))
      if (f) setAviso('No se pudo guardar: ' + f.detalle + '. Recórtalo y se guardará.')
      // Si no es un tope, puede ser un To-Be que el servidor tiene y esta copia no: la recarga lo cura.
      else void recargar({ tipo: 'estructura' })
    }
  })
  const alConflicto = useEffectEvent((doc: ProcesoDoc, rev: number) => {
    // Lo pendiente ya se descartó en la cola (spec §5.3: el último guardado no gana). Deshacer no puede
    // cruzar la copia de otra persona: la historia empieza de nuevo.
    reemplazarDocumento(conInfoDeVersiones(doc, infoParaConflicto(doc, infoDe(histRef.current.local))))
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
  // La ventana (Task 4.7b): si el usuario editaba antes de que volviera, su guardado salía con el rev viejo
  // y chocaba con su propia escritura (perdía lo escrito y veía «Alguien más actualizó…»). Por eso, en un
  // montaje restaurado de la caché el contenido queda `inert` hasta conciliar; en una carga nueva `inicial`
  // es del servidor y no se espera. Pase lo que pase (también sin red o con un error), al terminar se suelta;
  // y si la respuesta no llega (una petición colgada), a los ESPERA_CONCILIAR ms también: un editor congelado
  // es peor que el conflicto que se evita (que avisa y no pisa nada).
  useEffect(() => {
    let vivo = true
    const tope = setTimeout(() => { if (vivo) setConciliando(false) }, ESPERA_CONCILIAR)
    void (async () => {
      try {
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
      } finally {
        clearTimeout(tope)
        if (vivo) setConciliando(false)
      }
    })()
    return () => { vivo = false; clearTimeout(tope) }
  }, [id, recargar])
  useEffect(() => { cargasMontadas.add(cargaId) }, [cargaId])

  const version = vista.version
  const cambiar: Cambiar = useCallback((etiqueta, fn, op = {}) => {
    const r = prepararCambio(histRef.current.local, op.version ?? version, fn, op)
    if (!r.ok) { if (r.aviso) setAviso(r.aviso); return false }
    const p = r.proceso
    fijarHist(conCambio(histRef.current, etiqueta, p, ahora()))
    if (!op.tablero) setExtRev(x => x + 1)
    programar(p)
    return true
  }, [version, fijarHist, programar])

  // Sin clonar al restaurar (el prototipo clonaba): ninguna copia de la historia se muta, porque
  // `cambiar` siempre trabaja sobre un clon.
  // Task 4.12: los tres pasan por la guardia de `bloqueada` que `cambiar` ya tenía (`deshacerEnEditor` y los
  // suyos): número, estado y To-Be son los vigentes y una versión bloqueada no cambia. Un paso que solo tocaba
  // esa versión sale de la historia con el aviso de siempre. Mientras se crea una versión, no hacen nada.
  /** true si el paso cambió la copia de trabajo (y hay que guardarla). */
  const aplicarPaso = useCallback((r: PasoEditor): boolean => {
    if (!r) return false
    fijarHist(r.historia)
    if ('bloqueo' in r) { setAviso(avisoBloqueada(r.bloqueo)); return false }
    setExtRev(x => x + 1); programar(r.historia.local)
    return true
  }, [fijarHist, programar])
  const deshacer = useCallback(() => {
    if (creandoRef.current) return
    const r = deshacerEnEditor(histRef.current, ahora())
    if (aplicarPaso(r) && r && 'etiqueta' in r) setAviso('Deshecho: ' + r.etiqueta + '.')
  }, [aplicarPaso])
  const rehacer = useCallback(() => {
    if (creandoRef.current) return
    aplicarPaso(rehacerEnEditor(histRef.current, ahora()))
  }, [aplicarPaso])
  const volverA = (i: number) => {
    if (creandoRef.current) return
    const r = volverAEnEditor(histRef.current, i, ahora())
    if (r) setHistorial(false)
    aplicarPaso(r)
  }

  /** §5.5. Columnas, no documento: no sube el rev, así que no va por la cola ni entra en el deshacer. */
  const cambiarVinculos = useCallback(async (v: Vinculos): Promise<string | null> => {
    const r = await cambiarVinculosAction(id, v.clientId, v.projectId).catch(redOLanzar)
    if (r === SIN_RED) return 'Sin conexión: los vínculos no se cambiaron. Vuelve a intentarlo cuando vuelva la conexión.'
    if (!r.ok) return conPunto(r.error)
    setVinculos(v)
    return null
  }, [id])

  /** §5.6. Sube el rev: SIEMPRE por `cola.exclusivo`, nunca con `cola.rev` a mano (spec §5.2). La cola
   *  guarda antes lo pendiente, corre la acción con el rev vigente y retiene lo que se edite mientras
   *  viaja, que sale después con el rev nuevo. Dentro de `fn`, solo la acción: `ahoraMismo()` o
   *  `exclusivo()` ahí dentro serían un interbloqueo. `fn` devuelve el rev vigente: el nuevo si entró; si
   *  no, el que ya tenía, porque el rev de un conflicto es de OTRA escritura y fijarlo haría que el
   *  siguiente guardado pisara sin conflicto lo de la otra persona. */
  const cambiarPrefijo = useCallback(async (texto: string): Promise<CambioPrefijo> => {
    const nuevo = normalizarPrefijo(texto)
    if (nuevo === null) return { ok: false, error: ERROR_PREFIJO, recargar: false }
    const cola = colaRef.current
    if (!cola) return { ok: false, error: 'El prefijo no se cambió: ' + TEXTO_MOTIVO.excepcion + '.', recargar: false }
    const vuelta: { r?: RespuestaPrefijo } = {}
    const ex = await cola.exclusivo(async rev => {
      const r = await cambiarPrefijoAction(id, nuevo, rev)
      vuelta.r = r
      return r.ok ? r.rev : rev
    }).catch(redOLanzar)
    const res = leerCambioPrefijo(ex, vuelta.r)
    if (res.ok) setPrefijo(nuevo)
    else if (res.recargar) void recargar({ tipo: 'ajeno' })
    return res
  }, [id, recargar])

  /** Tras crear el To-Be con la recarga caída (revisión de la 4.12): reintenta la recarga con espera creciente
   *  (`esperaRecarga`) mientras el contenido sigue `inert`, con un aviso fijo cuyo «Reintentar» corta la espera.
   *  Se reintenta salvo que el servidor responda con un error (`paraDeReintentar`): eso reintentar no lo arregla,
   *  así que se para y el aviso pasa a pedir recargar la página (el contenido sigue `inert`: la copia no tiene el
   *  To-Be y ningún guardado suyo entraría). true cuando adopta; false si no (también si el editor se desmontó: el
   *  desmontaje corta la espera y no queda ningún temporizador). */
  const hastaAdoptar = useCallback(async (): Promise<boolean> => {
    setRecargaTobe({ tipo: 'esperando', enVuelo: false })
    let perdido = false
    try {
      for (let i = 0; montado.current; i++) {
        await new Promise<void>(res => {
          const t = setTimeout(() => { despertarRecarga.current = null; res() }, esperaRecarga(i))
          despertarRecarga.current = () => { clearTimeout(t); despertarRecarga.current = null; res() }
        })
        if (!montado.current) break
        const vuelta: { fallo?: FalloRecarga } = {}
        setRecargaTobe({ tipo: 'esperando', enVuelo: true })
        if (await recargar({ tipo: 'version', callada: true, alFallar: f => { vuelta.fallo = f } })) return true
        if (paraDeReintentar(vuelta.fallo)) {
          perdido = true
          setRecargaTobe({ tipo: 'perdido', error: vuelta.fallo.error })
          return false
        }
        setRecargaTobe({ tipo: 'esperando', enVuelo: false })
      }
      return false
    } finally {
      despertarRecarga.current = null
      if (!perdido) setRecargaTobe(null)
    }
  }, [recargar])
  // Con el aviso del To-Be el contenido queda `inert` y el foco caía al body: va al botón del aviso (Task 4.13).
  const tipoRecargaTobe = recargaTobe?.tipo
  useEffect(() => {
    if (tipoRecargaTobe) avisoTobe.current?.querySelector<HTMLButtonElement>('button')?.focus()
  }, [tipoRecargaTobe])

  /** «+ Crear To-Be desde el As-Is» y «Crear As-Is vN para editar» (Task 4.12, §5.7). Suben el rev: van por
   *  `cola.exclusivo`, como el prefijo (guarda antes lo pendiente y pasa el rev vigente; dentro de `fn`, solo
   *  la acción). Mientras viajan, y hasta tener la recarga, el contenido queda `inert`: lo que se editara
   *  sobre la copia vieja saldría después con el rev nuevo, y sin el To-Be que ya existe, el servidor lo
   *  rechazaría. Con el ok, la recarga reemplaza la copia (y la historia: deshacer no cruza un cambio de
   *  versión hecho en el servidor) y se pasa a la versión nueva. Con `rev`, `estado` o `ya_existe` el servidor
   *  cambió: se recarga, y el aviso lo dice. Solo un corte de red se vuelve un valor; la navegación de la
   *  sesión caducada se sigue propagando.
   *  Si el To-Be entró y su recarga falla, el editor NO se suelta (`hastaAdoptar`): la copia local no tiene el
   *  To-Be y ningún guardado suyo entraría (`estructura`). No se arma uno local: `crearTobe` saca ids nuevos
   *  del As-Is GUARDADO. */
  const crearVersion = useCallback(async (que: { tipo: 'tobe' } | { tipo: 'siguiente'; version: VersionId; etiqueta: string }): Promise<void> => {
    const cola = colaRef.current
    if (!cola || creandoRef.current) return
    creandoRef.current = true
    setCreando(true)
    let exito = false
    try {
      const vuelta: { r?: RespuestaVersion } = {}
      const ex = await cola.exclusivo(async rev => {
        const r = que.tipo === 'tobe' ? await crearTobeAction(id, rev) : await crearVersionSiguienteAction(id, que.version, rev)
        vuelta.r = r
        return r.ok ? r.rev : rev
      }).catch(redOLanzar)
      const res = leerCambioVersion(ex, vuelta.r, que.tipo === 'tobe' ? 'el To-Be' : 'el ' + que.etiqueta)
      if (res.ok) {
        const primera: { fallo?: FalloRecarga } = {}
        let adoptado = await recargar({ tipo: 'version', callada: que.tipo === 'tobe', alFallar: f => { primera.fallo = f } })
        if (!adoptado && que.tipo === 'tobe') {
          // Una respuesta del servidor con su error para aquí y pide recargar la página; lo demás se reintenta.
          if (paraDeReintentar(primera.fallo)) setRecargaTobe({ tipo: 'perdido', error: primera.fallo.error })
          else adoptado = await hastaAdoptar()
        }
        if (adoptado) {
          exito = true
          if (que.tipo === 'tobe') { setSeleccion(null); setVista(v => ({ ...v, version: 'tobe', ancla: null })) }
        } else if (que.tipo === 'siguiente' && vuelta.r?.ok && colaRef.current) {
          exito = true
          // La recarga falló (ya avisó), pero lo que hizo el servidor se sabe entero: el número nuevo, en
          // borrador, con el mismo documento (la cola ya tiene el rev nuevo). Sin esto la pantalla seguiría
          // ofreciendo crear la versión que ya existe. Para el To-Be no hay atajo: lo armó el servidor.
          const actual = histRef.current.local
          const info = infoDe(actual)
          const nueva = { numero: vuelta.r.numero, estado: 'borrador' as const }
          reemplazarDocumento(conInfoDeVersiones(sinInfoDeVersiones(actual),
            que.version === 'asis' ? { ...info, asis: nueva } : { ...info, tobe: info.tobe ? nueva : null }))
        }
      } else {
        setAviso(res.error)
        // El aviso ya dice qué pasó: la recarga no lo pisa con el suyo (revisión de la 4.12).
        if (res.recargar) await recargar({ tipo: 'ajeno', sinAviso: true })
      }
    } finally {
      creandoRef.current = false
      setCreando(false)
      setConfTobe(false)
      // El botón que se pulsó desaparece: el foco va al selector de versión, no al body (revisión de la 4.12).
      if (exito) raiz.current?.querySelector<HTMLButtonElement>('.kz-versel__btn')?.focus()
    }
  }, [id, recargar, reemplazarDocumento, hastaAdoptar])

  /** «Enviar … a revisión» (Task 7.1, §6.1). Sube el rev: por `cola.exclusivo`, como crear una versión, y con el
   *  contenido `inert` mientras tanto. `enviarCopia` revisa y dibuja la copia en pantalla al pulsar y, si al tomar la
   *  cola ya no es esa, no envía. Con el ok NO se reinicia la historia (nota de F4): la recarga trae la solicitud y el
   *  estado nuevo para todas las copias (`conInfo`), y deshacer respeta la versión enviada (4.12). Si la recarga falla,
   *  el estado se completa a mano: lo que hizo el servidor se sabe. Con un error, su aviso y, si el servidor pudo
   *  cambiar, la recarga (sin pisar el aviso); el error vuelve a la pestaña, que lo deja junto al botón. Si el editor se
   *  va a medio envío («Volver»: su cola se destruye), se abandona en silencio: `vigente()` da null, así que la acción
   *  no corre, y no hay nada que decir (revisión de la 7.1, A-M2). Nunca rechaza: la navegación de Next se relanza
   *  fuera; cualquier otra excepción (un 5xx, una acción que el servidor ya no reconoce tras un despliegue) se dice
   *  junto al botón, como dudosa, con «recarga la página» (fix round 1 de la 7.2–7.4, A-M2). Si la recarga de después
   *  no trae o no aplica el estado (A-M3), se completa a mano. */
  const enviarARevision = useCallback(async (e: EnvioPestana): Promise<EnvioHecho> => {
    const cola = colaRef.current
    const callado = (): EnvioHecho => ({ ok: false, error: null, dudoso: false, copia: histRef.current.local })
    if (!cola || creandoRef.current) return callado()
    // El editor sigue en pie: al desmontarse, su cola se destruye y `colaRef` deja de apuntarla.
    const vivo = () => colaRef.current === cola
    creandoRef.current = true
    setCreando(true)
    setTrabajo(ENVIANDO)
    try {
      let res: EnvioLeido
      try {
        res = await enviarCopia({
          copia: histRef.current.local, version: e.version, seleccion: e.seleccion, previo: e.previo,
          vigente: () => (vivo() ? histRef.current.local : null),
          calcular: (c, v) => calcularDiagramaDocumento(c, v).promesa,
          dibujar: svgDelDiagrama,
          exclusivo: fn => cola.exclusivo(fn),
          enviar: (rev, sel, svg) => enviarARevisionAction(id, e.version, rev, sel, svg),
          esCorteDeRed,
        })
      } catch (err) {
        // Sin editor, lo que lanzó es su cola destruida (`exclusivo`): nada que decir. La sesión caducada: que Next
        // navegue a /login. Lo demás pudo llegar a correr: se dice.
        if (!vivo()) return callado()
        if (esNavegacionDeNext(err)) { relanzar(err); return callado() }
        console.error('[procesos] el envío a revisión lanzó', err)
        const m = histRef.current.local.versiones[e.version]
        const error = excepcionEnvio(etiquetaVersion(e.version, m?.numero ?? 1))
        setAviso(error)
        // Sin «Actualizar»: si la acción ya no existe en el servidor, traer el proceso lanzaría igual (botón muerto).
        return { ok: false, error, dudoso: false, copia: histRef.current.local }
      }
      if (!vivo()) return callado()
      if (!res.ok) {
        // Con `conEstado`, «Ves el estado actual» solo si la recarga lo trajo y lo aplicó; si no, pide «Actualizar» y la
        // pestaña la ofrece (dudoso). Como `seguirAccion` (Task 8.2).
        let aplicada = false
        if (res.recargar) aplicada = await recargar({ tipo: 'ajeno', sinAviso: true })
        const sinEstado = !!res.conEstado && !aplicada
        const error = textoTrasRecarga(res, aplicada)
        setAviso(error)
        return { ok: false, error, dudoso: !!res.dudoso || sinEstado, copia: histRef.current.local }
      }
      let aplicada = false
      await recargar({ tipo: 'ajeno', sinAviso: true, alTraer: () => { aplicada = true } })
      const info = infoDe(histRef.current.local)
      const v = info[e.version]
      if (!aplicada && colaRef.current && v) fijarHist(conInfo(histRef.current, { ...info, [e.version]: { ...v, estado: 'revision' } }))
      return { ok: true }
    } finally {
      creandoRef.current = false
      setCreando(false)
      setTrabajo(null)
    }
  }, [id, fijarHist, recargar])

  /** La pestaña Aprobación, al montarse y con «Actualizar». Mientras una acción que sube el rev viaja, no: ella recarga al
   *  terminar, y una recarga cruzada podría tomar por ajeno el rev que ella misma subió. Sin pedirla, tampoco en la carga
   *  del editor (la pestaña se monta con él y sus efectos corren antes que los suyos: `montado` aún es false): lo acaba
   *  de traer la página (revisión de la 7.1, A-M1). Restaurado de la caché, la pestaña espera a la conciliación. */
  const actualizarAprobacion = useCallback(async (pedida: boolean): Promise<boolean> => {
    if (creandoRef.current || (!pedida && !montado.current)) return false
    const vuelta = { trajo: false }
    await recargar({ tipo: 'ajeno', pedida, alTraer: () => { vuelta.trajo = true } })
    return vuelta.trajo
  }, [recargar])

  /** Registrar a mano y retirar de revisión (Task 7.3, §6.6). No suben el rev, así que no van por la cola; pero, como el
   *  envío, el contenido queda `inert` mientras viajan (`creando`) y su estado se dice en la región viva de fuera
   *  (`trabajo`): un segundo registro, un retiro, un envío o una edición no se cruzan con este, y la pestaña no recarga
   *  mientras tanto. Lo demás es `seguirAccion` (lib/captura/seguimiento.ts, fix round 1 de la 7.2–7.4): con el ok, la
   *  recarga trae el proceso y sus solicitudes y la pestaña dice el avance con lo que trajo; si no trajo o no aplicó,
   *  `siNoTrae`. Con un código que dice que el servidor cambió, la recarga y su aviso, que dice si se ve lo vigente. Un
   *  corte y cualquier otra excepción se dicen (dudosos); la navegación de la sesión caducada se relanza. Nunca rechaza. */
  const seguir = useCallback((texto: string, accion: () => Promise<RespuestaSeguimiento>,
    leer: (r: VueltaSeguimiento) => SeguimientoLeido, siNoTrae?: () => void): Promise<SeguimientoHecho> => {
    const cola = colaRef.current
    return seguirAccion({
      ocupado: () => !cola || creandoRef.current,
      empezar: () => { creandoRef.current = true; setCreando(true); setTrabajo(texto) },
      terminar: () => { creandoRef.current = false; setCreando(false); setTrabajo(null) },
      // El editor sigue en pie: al desmontarse, su cola se destruye y `colaRef` deja de apuntarla.
      vivo: () => !!cola && colaRef.current === cola,
      accion,
      leer,
      esCorteDeRed,
      esNavegacion: esNavegacionDeNext,
      relanzar,
      registrarError: e => { console.error('[procesos] el registro a mano, el retiro o el reenvío lanzó', e) },
      recargar: async () => {
        const vuelta: { solicitudes: SolicitudVista[] | null } = { solicitudes: null }
        await recargar({ tipo: 'ajeno', sinAviso: true, alTraer: x => { vuelta.solicitudes = x } })
        return vuelta.solicitudes
      },
      avisar: setAviso,
      siNoTrae,
    })
  }, [recargar])
  const registrarRespuesta = useCallback((d: RegistroPestana): Promise<SeguimientoHecho> =>
    seguir(REGISTRANDO, () => registrarManualAction(d.solicitudId, d.personaId, d.decision, d.comentario, d.fecha), r => leerRegistro(r, d.nombre)), [seguir])
  const retirarSolicitud = useCallback((d: RetiroPestana): Promise<SeguimientoHecho> =>
    seguir(RETIRANDO, () => retirarAction(d.solicitudId), r => leerRetiro(r, d.etiqueta), () => {
      // La recarga falló, pero lo que hizo el servidor se sabe: la versión volvió a borrador (como tras enviar, revisión).
      const info = infoDe(histRef.current.local)
      const v = info[d.version]
      if (v) fijarHist(conInfo(histRef.current, { ...info, [d.version]: { ...v, estado: 'borrador' } }))
    }), [seguir, fijarHist])
  const reenviarCorreo = useCallback((d: ReenvioPestana): Promise<SeguimientoHecho> =>
    seguir(REENVIANDO, () => reenviarCorreoAction(d.solicitudId, d.clave), r => leerReenvio(r, d.correo)), [seguir])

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
      const borrador = borradores.current.size > 0     // un campo a medio escribir (ESCENARIOS N5)
      if (c ? avisarAlSalir(c.estado, c.hayPendientes(), borrador) : borrador) { e.preventDefault(); e.returnValue = '' }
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
    setVista(v => ({ ...v, tab: t, fase: op.fase ?? null, ancla: op.ancla ?? null, ...(sub ? { sub } : {}) }))
  }, [])
  const seq = secuencia(modelo)
  const nRev = modelo.decisiones.filter(d => revisarDecision(d, seq).length || !d.origen || !modelo.actividades[d.origen]).length
  const etiqueta = (version === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + modelo.numero
  // La versión que crea «Crear … para editar» (app.jsx:300).
  const siguiente = (version === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + (modelo.numero + 1)
  // La revisión del diagrama (con las opciones por defecto): bloquea las exportaciones si hay errores.
  // Spec §5.3: solo en el cliente, y fuera del hilo principal (un Web Worker, Task 4.7b): en un proceso de
  // 200 pasos el cálculo es un bloque de ~0,5 s, y `useDeferredValue` difería el render pero no lo partía.
  // En el servidor y en la hidratación es null; mientras se recalcula, se ve la anterior.
  // Task 5.2: con la pestaña Diagrama montada, el mismo worker trae el BPMN de su lienzo (`opLienzo`, sus casillas).
  const { revision, diagrama } = useRevisionDiagrama(local, version, opLienzo)
  const comun: ComunPestana = { proc: local, modelo, version, bloq, cambiar, seleccion, setSeleccion, ir, extRev,
    sub: vista.sub, focoFase: vista.fase, focoAncla: vista.ancla, avisar: setAviso, abrirModal: setModal, revision, deshacer, rehacer, diagrama, pedirDiagrama: setOpLienzo,
    solicitudes, clientes, proyectos, yo, origen,
    prefijo, haySolicitudes, vinculos, cambiarVinculos, cambiarPrefijo, enviarARevision, actualizarAprobacion, registrarRespuesta, retirarSolicitud, reenviarCorreo,
    ocupado: creando, conciliando }
  // Un guardado parado por `estructura`: si es un campo fuera de tope, el indicador dice cuál. Se mira la
  // copia de ahora (la que hay que corregir), y solo en ese estado, porque lee el documento entero.
  const fueraDeTope = useMemo(() => (esEstructura(guardado) ? campoFueraDeTope(sinInfoDeVersiones(local)) : null), [guardado, local])
  const { hace: haceReloj, ...indicadorBase } = propsIndicador(guardado)
  const indicador = { ...indicadorBase, ...(hidratado && haceReloj ? { hace: haceReloj } : {}), ...(fueraDeTope ? { motivo: fueraDeTope.campo + ' pasa del tope' } : {}) }
  const registrarBorrador = useCallback((marca: object, sucio: boolean) => {
    if (sucio) borradores.current.add(marca)
    else borradores.current.delete(marca)
  }, [])
  const versiones: VersionSelector[] = [{ id: 'asis', tipo: 'asis', version: local.versiones.asis.numero, estado: local.versiones.asis.estado }]
  if (local.versiones.tobe) versiones.push({ id: 'tobe', tipo: 'tobe', version: local.versiones.tobe.numero, estado: local.versiones.tobe.estado })

  return (
    <div className="captura" ref={raiz}>
      <div className="pagina">
        <Cabecera nombre={local.nombre} objetivo={local.objetivo} estado={modelo.estado} guardado={indicador}
          onVolver={() => router.push('/procesos')}
          onDeshacer={hist.pila.length ? deshacer : null}
          onHistorial={() => setHistorial(!historial)}
          historial={historial && <PanelHistorial pila={hist.pila} onVolverA={volverA} onCerrar={() => setHistorial(false)} />}
          versiones={versiones} version={version}
          onCambiarVersion={v => { setSeleccion(null); setVista(x => ({ ...x, version: v, ancla: null })) }}
          onCrearTobe={local.versiones.tobe ? undefined : () => setConfTobe(true)}
          tab={vista.tab} onCambiarTab={t => { setModal(null); setDocumento(false); ir(t) }}
          nFases={modelo.fases.length} nActividades={Object.keys(modelo.actividades).length}
          alertaActividades={nRev > 0} alertaDiagrama={alertaDiagrama(revision)}
          onExportar={() => { setModal(null); setDocumento(true) }} ocupado={trabajo} />
        {/* El trabajo en curso, en una región viva FUERA de `.contenido`: dentro, `inert`, no se anunciaría (revisión de
            la 7.1, C-m3). Siempre en el DOM y vacía sin nada: una región que aparece ya con su texto no siempre se lee. */}
        <div className="trabajo" role="status" aria-live="polite">
          {trabajo && <div className="pensando"><span className="pensando__punto" aria-hidden="true" />{trabajo}</div>}
        </div>
        {/* Fuera de `.contenido`, que sigue `inert` mientras tanto: su botón tiene que poder pulsarse. Con una recarga
            en vuelo «Reintentar» no hace nada nuevo (`aria-disabled`, sin soltar el foco), pero lo dice. */}
        {recargaTobe && (
          <div ref={avisoTobe}>
            {recargaTobe.tipo === 'esperando' ? (
              <Aviso tono="alerta" acciones={[<Boton key="r" tamano="sm" aria-disabled={recargaTobe.enVuelo || undefined}
                onClick={() => { if (despertarRecarga.current) despertarRecarga.current(); else setAviso(AVISO_YA_INTENTANDO) }}>Reintentar</Boton>]}>{AVISO_RECARGA_TOBE}</Aviso>
            ) : (
              <Aviso tono="alerta" acciones={[<Boton key="r" tamano="sm" onClick={() => window.location.reload()}>Recargar la página</Boton>]}>
                {conPunto(recargaTobe.error) + ' ' + AVISO_TOBE_PERDIDO}
              </Aviso>
            )}
          </div>
        )}
        <ProcesoActual.Provider value={id}>
        <DocumentoAjeno.Provider value={ajeno}>
        <BorradoresSinGuardar.Provider value={registrarBorrador}>
        <AvisarCampo.Provider value={setAviso}>
        <div className="contenido" inert={conciliando || creando || recargaTobe?.tipo === 'perdido' || undefined} aria-busy={conciliando || creando || undefined}>
          {confTobe && (
            // La confirmación de app.jsx:357-361. Crear el To-Be es una server action (Task 4.12).
            <Aviso tono="info" acciones={[<Boton key="s" tamano="sm" variante="primario" disabled={creando} onClick={() => { crearVersion({ tipo: 'tobe' }).catch(relanzar) }}>Crear To-Be</Boton>, <Boton key="n" tamano="sm" disabled={creando} onClick={() => setConfTobe(false)}>Cancelar</Boton>]}>
              El To-Be empieza como copia del As-Is v{local.versiones.asis.numero}. Las mejoras se registran ahí; el As-Is no cambia.
            </Aviso>
          )}
          {bloq && vista.tab !== 'aprobacion' && (
            <Aviso tono="alerta" acciones={[<Boton key="d" tamano="sm" disabled={creando} onClick={() => { crearVersion({ tipo: 'siguiente', version, etiqueta: siguiente }).catch(relanzar) }}>Crear {siguiente} para editar</Boton>]}>
              {etiqueta} está {modelo.estado === 'aprobado' ? 'aprobada' : 'en revisión'}: nadie la edita{modelo.estado === 'aprobado' ? '' : ' mientras los aprobadores la leen'}. Una versión nueva deberá aprobarse otra vez.
            </Aviso>
          )}
          {/* Si la pestaña revienta al pintar, sale un aviso en su lugar y el editor (y su cola) sigue vivo. */}
          <LimitePestana key={vista.tab + ':' + version} titulo={TITULO_PESTANA[vista.tab]}>
            {vista.tab === 'resumen' && <TabResumen {...comun} />}
            {vista.tab === 'actividades' && <TabActividades {...comun} />}
            {vista.tab === 'fases' && <TabFases {...comun} />}
            {vista.tab === 'diagrama' && <TabDiagrama {...comun} />}
            {vista.tab === 'aprobacion' && <TabAprobacion key={version} {...comun} />}
          </LimitePestana>
          {/* El modal, con su propio límite: si revienta, el aviso sale aquí, bajo la pestaña, y el editor sigue en
              pie. Cambiar de pestaña lo cierra (con el modal abierto no se llega a las pestañas), así que el «prueba
              otra pestaña» del aviso también vale para él. */}
          {modal && modal.tipo === 'pegar' && (
            <LimitePestana key={'modal:' + vista.tab + ':' + version} titulo={TITULO_MODAL[modal.tipo]}>
              <ModalPegar modelo={modelo} destinoInicial={modal.destino} cambiar={cambiar} avisar={setAviso} onCerrar={() => setModal(null)} />
            </LimitePestana>
          )}
          {documento && (
            <LimitePestana key={'documento:' + version} titulo="el documento">
              <ModalDocumento proc={local} modelo={modelo} version={version} solicitudes={solicitudes}
                onCerrar={() => setDocumento(false)}
                onVerDiagrama={() => { setDocumento(false); ir('diagrama') }} />
            </LimitePestana>
          )}
        </div>
        </AvisarCampo.Provider>
        </BorradoresSinGuardar.Provider>
        </DocumentoAjeno.Provider>
        </ProcesoActual.Provider>
      </div>
      <div className="brindis" role="status" aria-live="polite">{aviso && <span>{aviso}</span>}</div>
    </div>
  )
}
