/* La revisión del diagrama del editor, fuera del hilo principal (Task 4.7b, spec §5.3).

   `generarBPMN` + `revisarDiagrama` de un proceso realista de 200 pasos tardan ~0,5 s (medido en la 4.7b,
   después del A* con arrays tipados). `useDeferredValue` difería el render, pero el cálculo es un solo bloque
   síncrono: tras cada cambio el hilo quedaba ocupado ese medio segundo y lo que se escribía en el campo
   siguiente se congelaba. El editor lo calcula en un Web Worker (app/(app)/procesos/[id]/_components/
   revision.worker.ts); aquí va lo que no depende del navegador: el cálculo y el orden de los pedidos.
   Lógica pura: nada de `window`, `self` ni `Worker`. */
import { generarBPMN, type AvisoBPMN, type EntradaMapa, type GeoBPMN, type Marcas, type ResultadoBPMN, type ResumenBPMN, type Siguiente } from './generar'
import { revisarDiagrama, type ResultadoRevision } from './validar'
import type { ProcesoVista, VersionId } from '../tipos'

/** La revisión de la versión `version` (o del As-Is si no existe), con las opciones por defecto: lo mismo
 *  que calculaba el editor en su `useMemo`. */
export function revisionDe(proc: ProcesoVista, version: VersionId): ResultadoRevision {
  return calcularRevision(proc, version, null).revision
}

/* ---------- el diagrama del lienzo (Task 5.2) ----------
   La pestaña Diagrama necesita el BPMN que dibuja el lienzo (con las opciones de su barra), y `generarBPMN`
   no corre en el hilo principal (lo de arriba): sale del mismo worker, en la misma respuesta que la
   revisión, solo cuando el pedido trae `lienzo` (es decir, mientras la pestaña está montada). */

/** Las casillas de la barra del diagrama (tabs.jsx:201). */
export interface OpcionesLienzo { fases: boolean; entregables: boolean; numeros: boolean }
export const OPCIONES_LIENZO: OpcionesLienzo = { fases: true, entregables: true, numeros: true }
/** Lo que el lienzo usa de `generarBPMN`: el XML que importa, el mapa y la geometría que leen `sincronizar` y
 *  `leerAjustes`, las marcas, los avisos (sin diagrama, el primero explica por qué) y el resumen de la leyenda.
 *  `siguientes` (qué pasa al terminar cada actividad) lo lee el documento Word (Task 6.3, «Sigue con»). */
export type DiagramaLienzo =
  | { xml: string; mapa: Record<string, EntradaMapa>; geo: GeoBPMN; marcas: Marcas; avisos: AvisoBPMN[]; resumen: ResumenBPMN | null; siguientes: Record<string, Siguiente> }
  | { xml: null; mapa: Record<string, EntradaMapa>; geo: null; marcas: Partial<Marcas>; avisos: AvisoBPMN[]; resumen: null; siguientes: Record<string, Siguiente> }

export function lienzoDe(gen: ResultadoBPMN): DiagramaLienzo {
  return gen.xml == null || gen.geo == null
    ? { xml: null, mapa: gen.mapa, geo: null, marcas: {}, avisos: gen.avisos, resumen: null, siguientes: {} }
    : { xml: gen.xml, mapa: gen.mapa, geo: gen.geo, marcas: gen.marcas, avisos: gen.avisos, resumen: gen.resumen, siguientes: gen.siguientes }
}

const mismasOpciones = (a: OpcionesLienzo, b: OpcionesLienzo): boolean => a.fases === b.fases && a.entregables === b.entregables && a.numeros === b.numeros

/** La revisión (con las opciones por defecto) y, si se pide, el diagrama del lienzo con sus opciones. Con las
 *  opciones por defecto el diagrama es el mismo que revisa la revisión: no se genera dos veces. */
export function calcularRevision(proc: ProcesoVista, version: VersionId, lienzo: OpcionesLienzo | null | undefined): { revision: ResultadoRevision; diagrama: DiagramaLienzo | null } {
  const m = proc.versiones[version] ?? proc.versiones.asis
  const gen = generarBPMN(proc, m)
  const revision = revisarDiagrama(proc, m, gen)
  if (!lienzo) return { revision, diagrama: null }
  return { revision, diagrama: lienzoDe(mismasOpciones(lienzo, OPCIONES_LIENZO) ? gen : generarBPMN(proc, m, lienzo)) }
}

/** Lo que el editor le manda al worker y lo que vuelve. `ok: false`: el cálculo lanzó (un defecto del
 *  diagrama, no del documento: el documento ya pasó por el lector al cargar y al guardar). `lienzo`: también
 *  el diagrama del lienzo, con esas opciones (la respuesta lo trae en `diagrama`). */
export interface PedidoRevision { id: number; proc: ProcesoVista; version: VersionId; lienzo?: OpcionesLienzo | null }
export type RespuestaRevision =
  | { id: number; ok: true; revision: ResultadoRevision; diagrama?: DiagramaLienzo | null }
  | { id: number; ok: false; error: string }

/** La revisión que ve el editor. Un fallo del cálculo es un estado propio, no «sin errores»: con null el
 *  Resumen decía «Nada pendiente en esta versión.» y la pestaña perdía su «!», escondiendo un error del
 *  diagrama que sí existía (revisión de la 4.7b). */
export type EstadoRevision =
  | { tipo: 'calculando' }
  | { tipo: 'lista'; resultado: ResultadoRevision }
  | { tipo: 'fallo' }

export const estadoDeRespuesta = (r: RespuestaRevision): EstadoRevision =>
  r.ok ? { tipo: 'lista', resultado: r.revision } : { tipo: 'fallo' }

/** El «!» de la pestaña Diagrama: hay errores, o no se pudo revisar. Mientras se calcula, nada. */
export const alertaDiagrama = (e: EstadoRevision): boolean =>
  e.tipo === 'fallo' || (e.tipo === 'lista' && e.resultado.errores.length > 0)

/** Para lo que dependa de la revisión (exportar, enviar a revisión): solo una revisión lista y sin errores
 *  deja pasar. Sin revisión (calculándose o fallida) no se sabe si el diagrama está bien. */
export const revisionBloquea = (e: EstadoRevision): boolean =>
  e.tipo !== 'lista' || e.resultado.errores.length > 0

/** Un pedido en vuelo; de los que llegan mientras tanto solo importa el último, que sale cuando vuelve el
 *  anterior. Así un worker lento no acumula una cola de cálculos viejos, y lo que se pinta siempre es más
 *  nuevo que lo que había. */
export class PlanificadorRevision<P, R> {
  private n = 0
  private enVuelo: { id: number; pedido: P } | null = null
  private pendiente: { pedido: P } | null = null

  constructor(private readonly enviar: (id: number, pedido: P) => void, private readonly alResultado: (r: R) => void) {}

  pedir(pedido: P): void {
    if (this.enVuelo) { this.pendiente = { pedido }; return }
    this.salir(pedido)
  }

  /** La respuesta del pedido `id`. Una que no es la del pedido en vuelo (repetida, de otro) se ignora. */
  recibir(id: number, r: R): void {
    if (!this.enVuelo || this.enVuelo.id !== id) return
    this.enVuelo = null
    const sig = this.pendiente
    this.pendiente = null
    if (sig) this.salir(sig.pedido)
    this.alResultado(r)
  }

  /** El cálculo remoto ya no responde (el worker no cargó o se cayó): se olvida lo que había y se devuelve
   *  lo último pedido, para calcularlo de otro modo. null si no había nada. */
  fallar(): P | null {
    const ultimo = this.pendiente ?? this.enVuelo
    this.enVuelo = null
    this.pendiente = null
    return ultimo ? ultimo.pedido : null
  }

  private salir(pedido: P): void {
    const id = ++this.n
    this.enVuelo = { id, pedido }
    this.enviar(id, pedido)
  }
}

/** El XML que exportan «Exportar .bpmn», «Exportar SVG» y «Copiar XML» (Task 5.3), o null si todavía no se puede:
 *  - la revisión tiene que dejar pasar (`revisionBloquea`: lista y sin errores; calculándose o fallida, no);
 *  - el diagrama tiene que ser el de la copia, la versión y las opciones que se ven (el worker contesta después del
 *    cambio: mientras tanto el XML que hay es el de antes), y estar ya dibujado en el lienzo (`xmlEnLienzo`: el SVG
 *    sale del lienzo, y así las tres exportaciones dicen lo mismo);
 *  - el lienzo no tiene nada sin guardar (`lienzoLimpio`, fix round 1 de F5): un gesto que aún no pasó a la captura o
 *    un nombre a medio escribir saldrían en el SVG y no en el XML.
 *  No se exporta un XML viejo: se espera a que lleguen el de la copia que se ve y su dibujo (decenas de ms). */
export function xmlParaExportar(a: {
  revision: EstadoRevision; proc: unknown; version: VersionId; op: OpcionesLienzo
  diagrama: { xml: string | null; proc: unknown; version: VersionId; op: OpcionesLienzo } | null
  xmlEnLienzo: string | null
  lienzoLimpio: boolean
}): string | null {
  const d = a.diagrama
  if (revisionBloquea(a.revision) || !d || d.xml == null || !a.lienzoLimpio) return null
  if (d.proc !== a.proc || d.version !== a.version || !mismasOpciones(d.op, a.op) || a.xmlEnLienzo !== d.xml) return null
  return d.xml
}
