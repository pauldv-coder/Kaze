import type { VersionId } from '@/lib/captura/tipos'

/** Por qué se paró la cola. Lista cerrada (spec §5.2–5.3). Ninguno se reintenta solo:
 *  - `bloqueada`, `estructura`, `caracteres`, `no_existe`: los motivos de `guardarProceso` que no son
 *    `conflicto`. Reenviar lo mismo no los arregla.
 *  - `respuesta`: el servidor devolvió algo que no es un `ResultadoGuardado` (motivo desconocido, el
 *    `{ ok: false, error }` de una acción, otra forma). Nunca se toma por éxito.
 *  - `excepcion`: `enviar` rechazó con algo que `esReintentable` no reconoce como corte de red (p. ej.
 *    el `NEXT_REDIRECT` de la sesión caducada). */
export type MotivoError = 'bloqueada' | 'estructura' | 'caracteres' | 'no_existe' | 'respuesta' | 'excepcion'

/** Lo que pinta `IndicadorGuardado`. `pendientes` = cambios (llamadas a `programar`) que no se sabe
 *  guardados; `en` = cuándo se confirmó el último guardado (ISO), o null. */
export type EstadoCola =
  | { estado: 'guardado' | 'guardando' | 'cola'; en: string | null; pendientes: number }
  | { estado: 'error'; en: string | null; pendientes: number; motivo: MotivoError; version?: VersionId }

/** Lo que devuelve `ahoraMismo()`. `sin_conexion`: un intento falló por red durante el vaciado; la cola
 *  sigue reintentando por su cuenta, pero quien espera no se queda colgado. */
export type ResultadoVaciado = { ok: true } | { ok: false; motivo: MotivoError | 'conflicto' | 'sin_conexion' }

export interface OpcionesCola<D> {
  /** La server action (`guardarProcesoAction`). Su respuesta se valida aquí: llega por la red y la
   *  acción también puede devolver otras formas, así que se tipa `unknown` a propósito. */
  enviar(doc: D, rev: number, guardadoId: string): Promise<unknown>
  /** true solo para un corte de red (el `TypeError` de fetch). Lo demás no se reintenta y se relanza. */
  esReintentable(error: unknown): boolean
  alCambiarEstado(e: EstadoCola): void
  /** El servidor tenía otra versión: lo pendiente ya se descartó; reemplazar la copia por esta. */
  alConflicto(doc: D, rev: number): void
  /** Una excepción no reintentable de un guardado que nadie esperaba (salió por el temporizador). Si
   *  la esperaba un `ahoraMismo()`, rechaza ese en su lugar: cada excepción se entrega UNA vez. */
  alExcepcion(error: unknown): void
  /** Espera tras el último cambio antes de guardar (ms). Por defecto 800 (§5.2). */
  demora?: number
  nuevoId?: () => string
  ahora?: () => string
  /** Espera antes del reintento número `intento` (0, 1, …). Por defecto 1 s, 2 s, 4 s… hasta 30 s. */
  esperaReintento?: (intento: number) => number
}

type Copia<D> = { doc: D; n: number }    // n: qué llamada a programar() la produjo (1, 2, …)
type Leido<D> =
  | { tipo: 'ok'; rev: number }
  | { tipo: 'conflicto'; rev: number; documento: D }
  | { tipo: 'error'; motivo: MotivoError; version?: VersionId }

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const esRev = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const RARA = { tipo: 'error', motivo: 'respuesta' } as const

/** Lista cerrada: lo que no encaja exactamente en un ResultadoGuardado es error `respuesta`. */
function leer<D>(r: unknown): Leido<D> {
  if (!esObjeto(r)) return RARA
  if (r.ok === true) return esRev(r.rev) ? { tipo: 'ok', rev: r.rev } : RARA
  if (r.ok !== false) return RARA
  switch (r.motivo) {
    case 'conflicto':
      return esRev(r.rev) && r.documento !== undefined && r.documento !== null
        ? { tipo: 'conflicto', rev: r.rev, documento: r.documento as D } : RARA
    case 'bloqueada':
      return r.version === 'asis' || r.version === 'tobe' ? { tipo: 'error', motivo: 'bloqueada', version: r.version } : RARA
    case 'estructura': case 'caracteres': case 'no_existe':
      return { tipo: 'error', motivo: r.motivo }
    default:
      return RARA
  }
}

/** Cola de guardado del editor (spec §5.2–5.3). Lógica pura: nada de Next ni del DOM.
 *
 *  - Espera `demora` tras el último cambio y guarda la última copia. **Un solo guardado en vuelo**: lo
 *    que llega mientras viaja sale después, con el rev devuelto y un id nuevo.
 *  - **Corte de red** (`esReintentable`): reintenta con espera creciente, el **mismo id** y el **mismo
 *    rev**, y con la copia más reciente (§5.3). Mientras, el estado es `cola`.
 *  - **El ok de un reintento propio no garantiza lo último.** Si el reintento llevó una copia distinta
 *    de la primera que salió con ese id, el servidor pudo haber guardado la primera (se perdió la
 *    respuesta) y responder ok a la segunda sin escribirla, porque reconoce el id. Las dos respuestas
 *    son idénticas, así que la cola no lo da por guardado: reenvía esa copia con id nuevo y el rev
 *    devuelto. Si de verdad había entrado la última, el reenvío la escribe otra vez; no se pierde nada.
 *  - `conflicto` descarta lo pendiente y llama a `alConflicto`. Lo que se programe desde ahí (ya sobre
 *    la copia del servidor) se guarda con normalidad.
 *  - Los demás motivos, una respuesta rara o una excepción no reintentable **paran** la cola en estado
 *    `error`, sin reintentar. La copia no guardada se conserva (`hayPendientes()` sigue en true) y el
 *    siguiente `programar()` la reemplaza y reanuda. La excepción se relanza: a quien espera en
 *    `ahoraMismo()`, o si nadie espera, a `alExcepcion` (nunca queda como rechazo suelto).
 *  - El rev solo sube (el del servidor es monótono): ni una respuesta ni un `fijarRev` tardíos lo bajan. */
export class ColaGuardado<D> {
  private revActual: number
  private readonly op: OpcionesCola<D>
  private n = 0                   // llamadas a programar()
  private confirmados = 0         // las copias hasta esta se saben guardadas (o descartadas)
  private pendiente: Copia<D> | null = null
  private temporizador: ReturnType<typeof setTimeout> | null = null
  private ocupada = false         // hay una cadena de envío (con sus reintentos) en marcha
  private sinConexion = false
  private espera: { timer: ReturnType<typeof setTimeout>; despertar: () => void } | null = null
  private detenida: { motivo: MotivoError; version?: VersionId } | null = null
  private en: string | null = null
  private destruida = false
  // Para ahoraMismo(): contadores de sucesos y quienes esperan el siguiente.
  private esperando = 0
  private conflictos = 0
  private fallosRed = 0
  private excepciones = 0
  private ultimaExcepcion: unknown = undefined
  private avisos: (() => void)[] = []

  constructor(rev: number, op: OpcionesCola<D>) {
    if (!esRev(rev)) throw new Error('ColaGuardado: rev inicial inválido')
    this.revActual = rev
    this.op = op
  }

  /** El rev con el que saldrá el próximo guardado. Las acciones que exigen rev (cambiar el prefijo,
   *  enviar a revisión) lo leen después de `await ahoraMismo()`. */
  get rev(): number { return this.revActual }

  get estado(): EstadoCola {
    const pendientes = this.n - this.confirmados
    if (this.detenida) return { estado: 'error', en: this.en, pendientes, ...this.detenida }
    if (this.sinConexion) return { estado: 'cola', en: this.en, pendientes }
    if (this.ocupada || this.pendiente) return { estado: 'guardando', en: this.en, pendientes }
    return { estado: 'guardado', en: this.en, pendientes: 0 }
  }

  /** Con la respuesta de una acción que subió el rev en el servidor. Nunca lo baja. */
  fijarRev(rev: number): void {
    if (!esRev(rev)) throw new Error('ColaGuardado: rev inválido')
    this.revActual = Math.max(this.revActual, rev)
  }

  /** Hay cambios que no se saben guardados: esperando la demora, en vuelo, en cola o tras un error. */
  hayPendientes(): boolean { return this.pendiente !== null || this.ocupada }

  programar(doc: D): void {
    if (this.destruida) throw new Error('ColaGuardado: programar() después de destruir()')
    this.pendiente = { doc, n: ++this.n }
    this.detenida = null
    this.limpiarTemporizador()
    this.temporizador = setTimeout(() => { this.temporizador = null; this.disparar() }, this.op.demora ?? 800)
    this.emitir()
  }

  /** Guarda ya lo pendiente (sin la demora) y espera a que no quede nada en vuelo ni pendiente. Si la
   *  cola espera por un corte de red, reintenta en el acto. Rechaza con la excepción no reintentable
   *  que ocurra mientras espera (quien llama la deja propagar: es la navegación). Para un uso sin
   *  `await` (pagehide), quien llama debe encaminar ese rechazo él mismo. */
  async ahoraMismo(): Promise<ResultadoVaciado> {
    const c0 = this.conflictos, r0 = this.fallosRed, e0 = this.excepciones
    this.esperando++
    try {
      for (;;) {
        if (this.excepciones > e0) throw this.ultimaExcepcion
        if (this.conflictos > c0) return { ok: false, motivo: 'conflicto' }
        if (this.detenida) return { ok: false, motivo: this.detenida.motivo }
        if (this.fallosRed > r0) return { ok: false, motivo: 'sin_conexion' }
        if (!this.ocupada) {
          if (this.pendiente === null) return { ok: true }
          this.disparar()
        } else if (this.espera) {
          this.espera.despertar()
        }
        await new Promise<void>(res => { this.avisos.push(res) })
      }
    } finally {
      this.esperando--
    }
  }

  /** Desmontaje del editor. Lo que esperaba la demora sale ya (no se pierde por cambiar de página), una
   *  espera por corte de red se corta con un último intento, y después de eso no hay más reintentos.
   *  No se emiten más estados ni conflictos; una excepción no reintentable aún va a `alExcepcion`. */
  destruir(): void {
    if (this.destruida) return
    this.destruida = true
    this.limpiarTemporizador()
    this.espera?.despertar()
    this.disparar()
  }

  private limpiarTemporizador() {
    if (this.temporizador) { clearTimeout(this.temporizador); this.temporizador = null }
  }

  private emitir() { if (!this.destruida) this.op.alCambiarEstado(this.estado) }

  private avisar() {
    const a = this.avisos; this.avisos = []
    for (const f of a) f()
  }

  private disparar(): void {
    if (this.ocupada || this.pendiente === null || this.detenida) return
    this.limpiarTemporizador()
    const copia = this.pendiente; this.pendiente = null
    this.ocupada = true
    const id = this.op.nuevoId ? this.op.nuevoId() : globalThis.crypto.randomUUID()
    void this.cadena(copia, this.revActual, id).finally(() => {
      this.ocupada = false
      // Lo que llegó mientras viajaba: sale ya, salvo que el usuario siga escribiendo (su demora manda).
      if (!this.temporizador) this.disparar()
      this.emitir()
      this.avisar()
    })
  }

  /** Un guardado con su id, y sus reintentos de red. `rev` es fijo: el reintento es la MISMA petición. */
  private async cadena(primera: Copia<D>, rev: number, id: string): Promise<void> {
    let copia = primera
    for (let intento = 0; ; intento++) {
      this.emitir()
      let r: unknown
      try {
        r = await this.op.enviar(copia.doc, rev, id)
      } catch (error) {
        if (!this.op.esReintentable(error)) return this.excepcion(error, copia)
        this.sinConexion = true
        this.fallosRed++
        if (this.destruida) return       // tras desmontar no se reintenta: la copia se pierde
        this.emitir()
        this.avisar()
        await this.esperar(intento)
        if (this.pendiente) { copia = this.pendiente; this.pendiente = null; this.limpiarTemporizador() }
        continue
      }
      this.sinConexion = false
      return this.resolver(leer<D>(r), primera, copia)
    }
  }

  private esperar(intento: number): Promise<void> {
    const ms = this.op.esperaReintento ? this.op.esperaReintento(intento) : Math.min(30_000, 1000 * 2 ** intento)
    return new Promise(res => {
      const timer = setTimeout(() => { this.espera = null; res() }, ms)
      this.espera = { timer, despertar: () => { clearTimeout(timer); this.espera = null; res() } }
    })
  }

  private resolver(r: Leido<D>, primera: Copia<D>, copia: Copia<D>) {
    if (r.tipo === 'ok') {
      this.revActual = Math.max(this.revActual, r.rev)
      if (copia.n === primera.n) {
        this.confirmados = Math.max(this.confirmados, copia.n)
        this.en = this.op.ahora ? this.op.ahora() : new Date().toISOString()
      } else {
        // Reintento propio con una copia más nueva que la primera: lo guardado pudo ser la primera.
        // Lo seguro es la primera; `copia` vuelve a salir con id nuevo (si no hay ya algo más nuevo).
        this.confirmados = Math.max(this.confirmados, primera.n)
        if (this.pendiente === null) this.pendiente = copia
      }
      return
    }
    if (r.tipo === 'conflicto') {
      this.revActual = Math.max(this.revActual, r.rev)
      this.pendiente = null
      this.limpiarTemporizador()
      this.confirmados = this.n
      this.conflictos++
      if (!this.destruida) this.op.alConflicto(r.documento, r.rev)   // lo que programe aquí se guarda
      return
    }
    this.detenida = r.version ? { motivo: r.motivo, version: r.version } : { motivo: r.motivo }
    if (this.pendiente === null) this.pendiente = copia
  }

  private excepcion(error: unknown, copia: Copia<D>) {
    this.sinConexion = false
    this.detenida = { motivo: 'excepcion' }
    if (this.pendiente === null) this.pendiente = copia
    this.excepciones++
    this.ultimaExcepcion = error
    if (this.esperando === 0) this.op.alExcepcion(error)
  }
}
