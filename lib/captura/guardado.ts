import type { VersionId } from '@/lib/captura/tipos'

/** Por qué se paró la cola. Lista cerrada (spec §5.2–5.3). Ninguno se reintenta solo:
 *  - `bloqueada`, `estructura`, `caracteres`, `no_existe`: los motivos de `guardarProceso` que no son
 *    `conflicto`. Reenviar lo mismo no los arregla.
 *  - `respuesta`: el servidor devolvió algo que no es un `ResultadoGuardado` (motivo desconocido, el
 *    `{ ok: false, error }` de una acción, un rev que no avanza, otra forma). Nunca se toma por éxito.
 *  - `excepcion`: `enviar` rechazó con algo que `esReintentable` no reconoce como corte de red (p. ej.
 *    el `NEXT_REDIRECT` de la sesión caducada), o lanzó uno de los callbacks de la cola. */
export type MotivoError = 'bloqueada' | 'estructura' | 'caracteres' | 'no_existe' | 'respuesta' | 'excepcion'

/** Lo que pinta `IndicadorGuardado`. `pendientes` = cambios (llamadas a `programar`) que no se sabe
 *  guardados; `en` = cuándo se confirmó el último guardado (ISO), o null. */
export type EstadoCola =
  | { estado: 'guardado' | 'guardando' | 'cola'; en: string | null; pendientes: number }
  | { estado: 'error'; en: string | null; pendientes: number; motivo: MotivoError; version?: VersionId }

/** Lo que devuelve `ahoraMismo()`. `sin_conexion`: un intento falló por red durante el vaciado; la cola
 *  sigue reintentando por su cuenta, pero quien espera no se queda colgado. */
export type ResultadoVaciado = { ok: true } | { ok: false; motivo: MotivoError | 'conflicto' | 'sin_conexion' }

/** Lo que devuelve `exclusivo(fn)`. `ok: true` = la acción corrió y `rev` es el vigente después de ella.
 *  `ok: false` = la acción **no** corrió, porque el vaciado previo no dejó una base cierta: el motivo es
 *  el del vaciado (ver `ResultadoVaciado`). */
export type ResultadoExclusivo = { ok: true; rev: number } | Extract<ResultadoVaciado, { ok: false }>

export interface OpcionesCola<D> {
  /** La server action (`guardarProcesoAction`). Su respuesta se valida aquí: llega por la red y la
   *  acción también puede devolver otras formas, así que se tipa `unknown` a propósito. */
  enviar(doc: D, rev: number, guardadoId: string): Promise<unknown>
  /** true solo para un corte de red (el error de `fetch`). Lo demás no se reintenta y se relanza. Si el
   *  predicado lanza, el error cuenta como NO reintentable. */
  esReintentable(error: unknown): boolean
  alCambiarEstado(e: EstadoCola): void
  /** El servidor tenía otra versión: lo pendiente ya se descartó; reemplazar la copia por esta. */
  alConflicto(doc: D, rev: number): void
  /** Una excepción no reintentable (o de un callback) cuando no hay nadie esperando en `ahoraMismo()` o
   *  `exclusivo()`. Si los hay, rechazan TODOS los que esperaban, con esa misma excepción, y esto no se
   *  llama: cada excepción va a quienes esperaban o aquí, nunca a los dos. Si este callback lanza, su
   *  error se relanza fuera de la cola (`queueMicrotask`), sin tocar su estado. */
  alExcepcion(error: unknown): void
  /** Espera tras el último cambio antes de guardar (ms). Por defecto 800 (§5.2). */
  demora?: number
  /** Por defecto un UUID v4: `crypto.randomUUID`, o `crypto.getRandomValues` donde no existe (fuera de
   *  un contexto seguro, p. ej. el dev abierto por la IP de la LAN). */
  nuevoId?: () => string
  ahora?: () => string
  /** Espera antes del reintento número `intento` (0, 1, …). Por defecto 1 s, 2 s, 4 s… hasta 30 s. */
  esperaReintento?: (intento: number) => number
}

/** Tras `destruir()`, cuánto se sigue reintentando en silencio un guardado sin conexión (spec §5.2). */
const TOPE_TRAS_DESTRUIR = 120_000

type Copia<D> = { doc: D; n: number }    // n: qué llamada a programar() la produjo (1, 2, …)
/** `hasta`: la copia rechazada; solo se retienen las de número igual o menor. Infinity = parada dura. */
type Detenida = { motivo: MotivoError; version?: VersionId; hasta: number }
type Leido<D> =
  | { tipo: 'ok'; rev: number }
  | { tipo: 'conflicto'; rev: number; documento: D }
  | { tipo: 'error'; motivo: MotivoError; version?: VersionId }

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const esRev = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0
const RARA = { tipo: 'error', motivo: 'respuesta' } as const

/** Lista cerrada: lo que no encaja exactamente en un ResultadoGuardado es error `respuesta`. El rev tiene
 *  que avanzar: un ok sube el rev enviado, y un conflicto trae otro rev (si no, no habría conflicto). */
function leer<D>(r: unknown, revEnviado: number): Leido<D> {
  if (!esObjeto(r)) return RARA
  if (r.ok === true) return esRev(r.rev) && r.rev > revEnviado ? { tipo: 'ok', rev: r.rev } : RARA
  if (r.ok !== false) return RARA
  switch (r.motivo) {
    case 'conflicto':
      return esRev(r.rev) && r.rev !== revEnviado && r.documento !== undefined && r.documento !== null
        ? { tipo: 'conflicto', rev: r.rev, documento: r.documento as D } : RARA
    case 'bloqueada':
      return r.version === 'asis' || r.version === 'tobe' ? { tipo: 'error', motivo: 'bloqueada', version: r.version } : RARA
    case 'estructura': case 'caracteres': case 'no_existe':
      return { tipo: 'error', motivo: r.motivo }
    default:
      return RARA
  }
}

function uuid(): string {
  const c = globalThis.crypto
  if (typeof c.randomUUID === 'function') return c.randomUUID()
  const b = c.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Cola de guardado del editor (spec §5.2–5.3). Lógica pura: nada de Next ni del DOM.
 *
 *  - Espera `demora` tras el último cambio y guarda la última copia. **Un solo guardado en vuelo**: lo
 *    que llega mientras viaja sale después, con el rev devuelto y un id nuevo.
 *  - **Corte de red** (`esReintentable`): reintenta con espera creciente, el **mismo id** y el **mismo
 *    rev** de la primera salida (aunque haya habido un `fijarRev`), y con la copia más reciente (§5.3).
 *    Mientras, el estado es `cola`.
 *  - **El ok de un reintento propio no garantiza lo último.** Si el reintento llevó una copia distinta
 *    de la primera que salió con ese id, el servidor pudo haber guardado la primera (se perdió la
 *    respuesta) y responder ok a la segunda sin escribirla, porque reconoce el id. Las dos respuestas
 *    son idénticas, así que la cola no lo da por guardado: reenvía esa copia con id nuevo y el rev
 *    devuelto (salvo que ya haya una más nueva, que sale en su lugar). Si de verdad había entrado la
 *    última, el reenvío la escribe otra vez; no se pierde nada.
 *  - `conflicto` descarta lo pendiente y llama a `alConflicto`. Lo que se programe desde ahí (ya sobre
 *    la copia del servidor) se guarda con normalidad.
 *  - Los demás motivos o una respuesta rara **paran** la copia rechazada en estado `error`, sin
 *    reintentar; se conserva (`hayPendientes()` sigue en true). Una copia **posterior** a la rechazada
 *    sí sale (si el usuario ya corrigió, la corrección se guarda).
 *  - Una excepción no reintentable, o un callback que lanza, es una **parada dura** (`excepcion`): nada
 *    sale hasta el siguiente `programar()`. La copia en juego se conserva y la excepción se relanza: a
 *    quienes esperan en `ahoraMismo()`/`exclusivo()`, o si nadie espera, a `alExcepcion`. Nunca queda
 *    como rechazo suelto ni deja la cola en un estado imposible.
 *  - `exclusivo(fn)` corre las acciones que suben el rev sin cruzarse con un guardado (§5.2).
 *  - `descartar()` suelta lo programado hasta ahora (la copia rechazada por un bloqueo, por ejemplo)
 *    cuando el editor la reemplazó por la del servidor; lo que estuviera en vuelo ya no vuelve a la cola.
 *  - `destruir()` (desmontaje) sigue intentando en silencio hasta guardar o hasta 2 minutos.
 *  - El rev solo sube (el del servidor es monótono): ni una respuesta ni un `fijarRev` tardíos lo bajan. */
export class ColaGuardado<D> {
  private revActual: number
  private readonly op: OpcionesCola<D>
  private n = 0                   // llamadas a programar()
  private confirmados = 0         // las copias hasta esta se saben guardadas (o descartadas)
  private descartadas = 0         // las copias hasta esta las soltó descartar(): ninguna vuelve a la cola
  private pendiente: Copia<D> | null = null
  private temporizador: ReturnType<typeof setTimeout> | null = null
  private ocupada = false         // hay una cadena de envío (con sus reintentos) en marcha
  private sinConexion = false
  private espera: { despertar: () => void } | null = null
  private detenida: Detenida | null = null
  private en: string | null = null
  private destruida = false
  private limite = Infinity       // tras destruir(): hasta cuándo se reintenta (Date.now())
  private retenida = false        // un exclusivo() tiene la cola: los guardados esperan
  private turno: Promise<void> = Promise.resolve()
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

  /** El rev con el que saldrá el próximo guardado. Las acciones que suben el rev NO lo leen a mano:
   *  van por `exclusivo()`. */
  get rev(): number { return this.revActual }

  get estado(): EstadoCola {
    const pendientes = this.n - this.confirmados
    const d = this.detenida
    if (d) return d.version ? { estado: 'error', en: this.en, pendientes, motivo: d.motivo, version: d.version }
      : { estado: 'error', en: this.en, pendientes, motivo: d.motivo }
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
   *  `await` (pagehide), quien llama debe encaminar ese rechazo él mismo. Mientras un `exclusivo()` tiene
   *  la cola y hay algo pendiente, espera a que la suelte; sin nada pendiente devuelve `ok` enseguida, y
   *  `rev` puede ser aún el de antes de la acción. No se llama dentro de la `fn` de un `exclusivo()`. */
  ahoraMismo(): Promise<ResultadoVaciado> { return this.vaciar(false) }

  /** Para las acciones que suben el rev (cambiar el prefijo, versión siguiente, enviar a revisión): toma
   *  la cola, vacía lo pendiente y, si el vaciado da `ok`, ejecuta `fn` con el rev vigente mientras
   *  **retiene** los guardados (lo que se programe mientras tanto espera). Fija el rev que devuelve `fn`
   *  (el vigente tras la acción; el mismo si no lo cambió) y reanuda: lo retenido sale con ese rev.
   *  - Vaciado sin `ok` (conflicto, error, sin conexión): `fn` NO corre; el resultado dice por qué.
   *  - Una excepción no reintentable al vaciar, o una que lance `fn`, rechaza esta promesa (`fn` no corre
   *    en el primer caso). En los dos, la cola se reanuda antes.
   *  - Dos `exclusivo()` seguidos corren uno detrás de otro. Uno que esperaba turno cuando se destruyó la
   *    cola rechaza sin ejecutar su acción.
   *  - **Prohibido** llamar a `ahoraMismo()` o a `exclusivo()` DENTRO de `fn`: con algo pendiente, esperan
   *    a que la cola se suelte, y la cola espera a `fn`: interbloqueo permanente.
   *  - Un `ahoraMismo()` de otro lado durante `fn`, sin nada pendiente, devuelve `ok` enseguida, con
   *    `rev` todavía el de antes de la acción: el rev nuevo solo está cuando `exclusivo()` resuelve. */
  async exclusivo(fn: (rev: number) => Promise<number>): Promise<ResultadoExclusivo> {
    if (this.destruida) throw new Error('ColaGuardado: exclusivo() después de destruir()')
    const previo = this.turno
    let soltarTurno!: () => void
    this.turno = new Promise(r => { soltarTurno = r })
    await previo
    if (this.destruida) {                       // se destruyó mientras esperaba su turno
      soltarTurno()
      throw new Error('ColaGuardado: exclusivo() después de destruir()')
    }
    this.retenida = true
    try {
      const v = await this.vaciar(true)
      if (!v.ok) return v
      this.fijarRev(await fn(this.revActual))
      return { ok: true, rev: this.revActual }
    } finally {
      this.retenida = false
      soltarTurno()
      this.reanudar()
    }
  }

  /** El editor reemplazó su copia por la del servidor (al aplicar la recarga de un bloqueo, o la de una
   *  versión nueva creada en el servidor): todo lo programado hasta ahora deja de importar, porque ya no
   *  está en pantalla y lo que valía de ello va en la copia nueva, que el editor programa después.
   *  - Lo pendiente (también la copia que paró la cola, `bloqueada` u otro motivo) se suelta y se quita
   *    el error: el indicador deja de estar en rojo y `ahoraMismo()`/`exclusivo()` vuelven a correr.
   *  - Lo que esté en vuelo sigue su curso, pero no vuelve: si entra, cuenta como guardado; si vuelve
   *    rechazado, ni se conserva ni para la cola; si su ok es dudoso (reintento con otra copia), no se
   *    reenvía; y si espera por un corte de red, no se reintenta (salvo que haya algo programado después,
   *    que sale en su lugar con el mismo id y rev, como siempre). Un conflicto o una excepción suyos se
   *    siguen entregando: dicen algo del servidor o de la sesión, no de la copia.
   *  - Lo programado después de descartar se guarda con normalidad.
   *  Tras `destruir()` no hace nada. */
  descartar(): void {
    if (this.destruida) return
    this.descartadas = this.n
    this.confirmados = Math.max(this.confirmados, this.n)
    this.pendiente = null
    this.limpiarTemporizador()
    this.detenida = null
    try {
      this.emitir()
    } finally {
      this.avisar()                             // quien esperaba lo retenido por un exclusivo() vuelve a mirar
    }
  }

  /** Desmontaje del editor. Lo que esperaba la demora sale ya, y una espera por corte de red se corta con
   *  un intento en el acto. Desmontar no es descargar la página: lo que no entre sigue reintentándose en
   *  silencio, con la última copia, hasta guardar o hasta 2 minutos (spec §5.2), y después no queda
   *  ningún temporizador. No se emiten más estados ni conflictos; una excepción aún va a `alExcepcion`. */
  destruir(): void {
    if (this.destruida) return
    this.destruida = true
    this.limite = Date.now() + TOPE_TRAS_DESTRUIR
    this.limpiarTemporizador()
    this.espera?.despertar()
    this.disparar()
  }

  private limpiarTemporizador() {
    if (this.temporizador) { clearTimeout(this.temporizador); this.temporizador = null }
  }

  private emitir() { if (!this.destruida) this.op.alCambiarEstado(this.estado) }

  /** Para los caminos sin un llamador que reciba la excepción: un alCambiarEstado que lanza es un fallo. */
  private emitirSeguro() {
    try { this.emitir() } catch (e) { this.fallo(e) }
  }

  private avisar() {
    const a = this.avisos; this.avisos = []
    for (const f of a) f()
  }

  /** Tras una cadena o un exclusivo(): lo que quedó pendiente sale (salvo que su demora siga corriendo),
   *  se pinta el estado y se despierta a quienes esperan. Nunca lanza. */
  private reanudar() {
    try {
      if (!this.temporizador) this.disparar()
      this.emitirSeguro()
    } finally {
      this.avisar()
    }
  }

  /** Una excepción no reintentable o de un callback: parada dura y se relanza (ver `alExcepcion`). No
   *  emite: quien la llama pinta el estado después. Nunca lanza. */
  private fallo(error: unknown) {
    this.sinConexion = false
    this.detenida = { motivo: 'excepcion', hasta: Infinity }
    this.excepciones++
    this.ultimaExcepcion = error
    if (this.esperando > 0) return            // la reciben quienes esperan (vaciar)
    try { this.op.alExcepcion(error) } catch (e) { queueMicrotask(() => { throw e }) }
  }

  /** La copia vuelve a la cola, salvo que ya haya otra más nueva o que `descartar()` la soltara. */
  private restaurar(copia: Copia<D>) { if (this.pendiente === null && copia.n > this.descartadas) this.pendiente = copia }

  private reintentable(error: unknown): boolean {
    try { return this.op.esReintentable(error) === true } catch { return false }
  }

  private puedeSalir(forzar: boolean): boolean {
    if (this.ocupada || this.pendiente === null) return false
    if (this.retenida && !forzar) return false
    return this.detenida === null || this.pendiente.n > this.detenida.hasta
  }

  /** `forzar`: el vaciado de un exclusivo(), el único que sale mientras la cola está retenida. */
  private disparar(forzar = false): void {
    if (!this.puedeSalir(forzar) || this.pendiente === null) return
    let id: string
    try {
      id = this.op.nuevoId ? this.op.nuevoId() : uuid()
    } catch (e) {                               // antes de mutar nada: la copia sigue pendiente
      this.fallo(e)
      this.emitirSeguro()
      return
    }
    const copia = this.pendiente
    this.limpiarTemporizador()
    this.detenida = null                        // la copia que sale es posterior a la rechazada
    this.pendiente = null
    this.ocupada = true
    /** La copia cuyo destino aún no se sabe: si la cadena lanza, vuelve a la cola. */
    const enJuego: { copia: Copia<D> | null } = { copia }
    void this.cadena(copia, this.revActual, id, enJuego)
      .catch((e: unknown) => {
        if (enJuego.copia) this.restaurar(enJuego.copia)
        this.fallo(e)
      })
      .finally(() => {
        this.ocupada = false
        this.reanudar()
      })
  }

  private async vaciar(forzar: boolean): Promise<ResultadoVaciado> {
    const c0 = this.conflictos, r0 = this.fallosRed, e0 = this.excepciones
    this.esperando++
    try {
      for (;;) {
        if (this.excepciones > e0) throw this.ultimaExcepcion
        if (this.conflictos > c0) return { ok: false, motivo: 'conflicto' }
        if (this.fallosRed > r0) return { ok: false, motivo: 'sin_conexion' }
        if (this.ocupada) {
          this.espera?.despertar()
        } else if (this.puedeSalir(forzar)) {
          this.disparar(forzar)                // si no arranca (nuevoId), la vuelta siguiente lo ve
          continue
        } else if (this.detenida) {
          return { ok: false, motivo: this.detenida.motivo }
        } else if (this.pendiente === null) {
          return { ok: true }
        }                                       // si no, lo retiene un exclusivo(): esperar a que suelte
        await new Promise<void>(res => { this.avisos.push(res) })
      }
    } finally {
      this.esperando--
    }
  }

  /** Un guardado con su id, y sus reintentos de red. `rev` es fijo: el reintento es la MISMA petición.
   *  Puede lanzar solo por un callback; `disparar` lo recoge. */
  private async cadena(primera: Copia<D>, rev: number, id: string, enJuego: { copia: Copia<D> | null }): Promise<void> {
    let copia = primera
    for (let intento = 0; ; intento++) {
      this.emitir()
      let r: unknown
      try {
        r = await this.op.enviar(copia.doc, rev, id)
      } catch (error) {
        if (!this.reintentable(error)) {
          this.restaurar(copia)
          enJuego.copia = null
          this.fallo(error)
          return
        }
        this.sinConexion = true
        this.fallosRed++
        const resta = this.limite - Date.now()
        if (resta <= 0) { enJuego.copia = null; return }   // tras destruir, pasado el tope: se pierde
        this.emitir()
        this.avisar()
        const ms = this.op.esperaReintento ? this.op.esperaReintento(intento) : Math.min(30_000, 1000 * 2 ** intento)
        await this.esperar(Math.min(ms, resta))
        if (this.pendiente) {
          copia = this.pendiente
          enJuego.copia = copia
          this.pendiente = null
          this.limpiarTemporizador()
        } else if (copia.n <= this.descartadas) {    // descartada mientras esperaba: no se reintenta
          this.sinConexion = false
          enJuego.copia = null
          return
        }
        continue
      }
      this.sinConexion = false
      this.resolver(leer<D>(r, rev), primera, copia, enJuego)
      return
    }
  }

  private esperar(ms: number): Promise<void> {
    return new Promise(res => {
      const timer = setTimeout(() => { this.espera = null; res() }, ms)
      this.espera = { despertar: () => { clearTimeout(timer); this.espera = null; res() } }
    })
  }

  private resolver(r: Leido<D>, primera: Copia<D>, copia: Copia<D>, enJuego: { copia: Copia<D> | null }) {
    if (r.tipo === 'ok') {
      const definitivo = copia.n === primera.n
      const en = definitivo ? (this.op.ahora ? this.op.ahora() : new Date().toISOString()) : null   // antes de mutar
      this.revActual = Math.max(this.revActual, r.rev)
      if (definitivo) {
        this.confirmados = Math.max(this.confirmados, copia.n)
        this.en = en
      } else {
        // Reintento propio con una copia más nueva que la primera: lo guardado pudo ser la primera.
        // Lo seguro es la primera; `copia` vuelve a salir con id nuevo, salvo que haya una más nueva.
        this.confirmados = Math.max(this.confirmados, primera.n)
        this.restaurar(copia)
      }
      enJuego.copia = null
      return
    }
    if (r.tipo === 'conflicto') {
      this.pendiente = null
      this.limpiarTemporizador()
      this.confirmados = this.n
      this.conflictos++
      enJuego.copia = null                      // descartada: si alConflicto lanza, no se restaura
      if (!this.destruida) this.op.alConflicto(r.documento, r.rev)   // lo que programe aquí se guarda
      // El rev avanza DESPUÉS de alConflicto. Si lanza, el editor no reemplazó su copia: con el rev
      // nuevo, su siguiente cambio (hecho sobre la copia vieja) pisaría sin aviso lo de la otra persona.
      // Con el viejo, vuelve a dar conflicto y se entrega otra vez: la cola se cura sola.
      this.revActual = Math.max(this.revActual, r.rev)
      return
    }
    enJuego.copia = null
    if (copia.n <= this.descartadas) return    // la rechazada ya no estaba en pantalla: ni para ni vuelve
    this.detenida = r.version ? { motivo: r.motivo, version: r.version, hasta: copia.n } : { motivo: r.motivo, hasta: copia.n }
    this.restaurar(copia)
  }
}
