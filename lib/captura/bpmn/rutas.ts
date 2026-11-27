/* Enrutado ortogonal de conectores: A* sobre una rejilla dispersa de líneas candidatas.
   Ningún tramo pasa por dentro de una forma (tarea, compuerta, evento, dato o etiqueta);
   se castigan los quiebres y los tramos compartidos con conectores ya trazados.

   Portado de `reference/captura/prototipo/src/rutas.js` (Task 1.5 del plan de captura).
   Cambios frente al prototipo, y solo estos:
   · Tipos. El destino de una ruta es una forma (`ExtremoRuta`) o una línea horizontal
     (`MetaLinea`, pool externo); `esLinea` reproduce el `hasta.linea != null` del original.
   · Donde el original pasaba `null` a `Math.min`/`Math.max`/`Math.round`/una resta (la línea
     meta cuando no la hay, caso que no ocurre), se escribe `?? 0`, que es lo que JS hace con
     `null` en esas operaciones. */

export interface Punto { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export type Lado = 'E' | 'S' | 'O' | 'N'
/** Forma que los conectores no pueden atravesar, ya con su margen. */
export interface Obstaculo extends Rect { id: string }
/** Líneas preferidas para los tramos. */
export interface Canales { xs?: number[]; ys?: number[] }
export interface Area { x1: number; y1: number; x2: number; y2: number }
/** Forma de la que sale o a la que llega un conector, con los lados permitidos. */
export interface ExtremoRuta { rect: Rect; id?: string; lados?: Lado[] }
/** Llegar a esta línea horizontal (el borde superior de un pool externo). */
export interface MetaLinea { linea: number }
export type DestinoRuta = ExtremoRuta | MetaLinea
export interface OpcionesRuteador {
  obstaculos: Obstaculo[]; canales: Canales; area: Area
  margen?: number; quiebre?: number; compartido?: number
  /** Presupuesto de trabajo de TODAS las rutas de este ruteador (spec §5.3): nodos expandidos por el A*
   *  y empujados al montículo, más obstáculos, tramos usados y obstáculos de cada celda consultada que se
   *  recorren. Se cuenta, no se mide con el reloj:
   *  el mismo documento da siempre el mismo diagrama. Agotado, `ruta` devuelve null. */
  presupuesto?: number
}
/** Lo que cambia de una ruta a otra con el mismo ruteador (el ruteador se arma una vez por generación). */
export interface OpcionesRuta {
  /** Ids de obstáculos que esta ruta ignora: no estorban ni dan líneas candidatas. */
  excluir?: ReadonlySet<string>
  /** Área de búsqueda de esta ruta; por defecto, la del ruteador. */
  area?: Area
  /** Ruta aparte: no ve los tramos que usaron las demás ni deja los suyos (como un ruteador nuevo). */
  aparte?: boolean
}
export interface Ruteador {
  ruta(desde: ExtremoRuta, hasta: DestinoRuta, op?: OpcionesRuta | null): Punto[] | null
  dentro(x: number, y: number, excluir?: ReadonlySet<string>): boolean
  marcarUsada(pts: Punto[]): void
  /** Si se acabó el presupuesto (desde entonces, `ruta` devuelve null sin buscar). */
  agotado(): boolean
  /** Trabajo gastado hasta ahora, en las unidades del presupuesto. */
  trabajo(): number
}

/** Tope del índice de celdas de `crearRuteador` y rango de celdas que codifica su llave. */
export const MAX_CELDAS = 100_000
const LIM_CELDA = 2047

const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]] // E, S, O, N
export const PUERTOS: Record<Lado, number> = { E: 0, S: 1, O: 2, N: 3 }

/** Montículo binario de mínimos sobre f, en arrays tipados paralelos (f, g, k) que el ruteador reusa de
 *  una búsqueda a otra (antes, un objeto por entrada: con el diagrama al tope, la mitad del tiempo era
 *  recolector de basura). Mismo algoritmo, comparación por comparación, que el de objetos: sube mientras
 *  el padre tenga f mayor ESTRICTO; al bajar elige el hijo izquierdo si su f es menor estricto que la del
 *  nodo y luego el derecho si es menor estricto que la del elegido. Así los empates salen en el mismo orden
 *  y el A* da la misma ruta. `pop` deja la entrada sacada en `topG`/`topK`. */
class Monticulo {
  private f = new Float64Array(64)
  private g = new Float64Array(64)
  private k = new Float64Array(64)
  private n = 0
  topG = 0
  topK = 0
  vaciar(): void { this.n = 0 }
  get size(): number { return this.n }
  private crecer(): void {
    const cap = this.f.length * 2
    const f = new Float64Array(cap), g = new Float64Array(cap), k = new Float64Array(cap)
    f.set(this.f); g.set(this.g); k.set(this.k)
    this.f = f; this.g = g; this.k = k
  }
  push(fx: number, gx: number, kx: number): void {
    if (this.n === this.f.length) this.crecer()
    const F = this.f, G = this.g, K = this.k
    let i = this.n++
    F[i] = fx; G[i] = gx; K[i] = kx
    while (i > 0) {
      const p = (i - 1) >> 1
      if (F[p] <= F[i]) break
      const tf = F[p], tg = G[p], tk = K[p]; F[p] = F[i]; G[p] = G[i]; K[p] = K[i]; F[i] = tf; G[i] = tg; K[i] = tk
      i = p
    }
  }
  /** Saca la de menor f (el montículo no puede estar vacío) y la deja en `topG`/`topK`. */
  pop(): void {
    const F = this.f, G = this.g, K = this.k
    this.topG = G[0]; this.topK = K[0]
    const n = --this.n
    if (n > 0) {
      F[0] = F[n]; G[0] = G[n]; K[0] = K[n]
      let i = 0
      for (;;) {
        const l = 2 * i + 1, r = l + 1
        let m = i
        if (l < n && F[l] < F[m]) m = l
        if (r < n && F[r] < F[m]) m = r
        if (m === i) break
        const tf = F[m], tg = G[m], tk = K[m]; F[m] = F[i]; G[m] = G[i]; K[m] = K[i]; F[i] = tf; G[i] = tg; K[i] = tk
        i = m
      }
    }
  }
}

/** Hasta esta cantidad de nodos de la rejilla, `NodosBusqueda` indexa directo (la clave es la ranura). */
const RANGO_DIRECTO = 1 << 17
/** Capacidad inicial de `NodosBusqueda` cuando los nodos no caben en el índice directo. */
const CAP_DISPERSA = 1 << 12

/* Una entrada por nodo de la rejilla, en un solo Float64Array de PASO números por ranura. */
const PASO = 10
const C_CLAVE = 1   // (0 es la época de la ranura)
/** Bits 0-1: el nodo; 2-3: su tramo horizontal (i,j)→(i+1,j); 4-5: su tramo vertical (i,j)→(i,j+1).
 *  Cada uno 0 sin ver, 1 libre, 2 ocupado. */
const C_LIBRE = 2
const B_NODO = 0, B_HOR = 2, B_VER = 4
/** Cuántas veces otros conectores usan el tramo horizontal / vertical del nodo. */
const C_USO_H = 3, C_USO_V = 4
/** Costo de llegar al nodo moviéndose en la dirección d (0-3): C_G + d. Sin llegar = Infinity. */
const C_G = 5
/** Predecesor de cada uno de los 4 estados del nodo, 3 bits por dirección (bits 3d a 3d+2): 0 ninguno, o
 *  1 + la dirección del estado anterior. Su nodo no hace falta guardarlo: es este menos un paso en d. */
const C_PRED = 9
const BITS_PRED = 3
const MASCARA_PRED = (1 << BITS_PRED) - 1
/** Estado k del A*: el nodo `nodoDe(k)` llegando en la dirección `k % ESTADOS_POR_NODO` (0 E, 1 S, 2 O, 3 N).
 *  `| 0` trunca como en el código de antes (vale con W·H·4 < 2^31, que los topes cumplen de sobra). */
const ESTADOS_POR_NODO = 4
const nodoDe = (k: number): number => (k / ESTADOS_POR_NODO) | 0

/** Lo que una búsqueda sabe de cada nodo de la rejilla que toca: si él y sus dos tramos están libres,
 *  cuánto se usan sus tramos, y costo y predecesor de sus cuatro estados (llegar en cada dirección).
 *  Reemplaza a los `Map` de antes (g, predecesor, libres de nodos y tramos, usos) con lo mismo que se leía
 *  y escribía de ellos: solo se lee y escribe por clave, nunca se recorre, así que el orden de inserción no
 *  importa. Juntarlo por nodo deja en una sola consulta lo que eran cinco, y la ranura entera va seguida
 *  en memoria (época, clave, valores). Se reusa entre búsquedas: `empezar` sube la época y lo de búsquedas
 *  anteriores deja de existir sin borrarlo. Con una rejilla chica (lo normal: una ventana de unos miles de
 *  nodos) el nodo j·W + i es la ranura, y los vecinos de una fila quedan contiguos; con la ventana grande
 *  sobre el diagrama al tope (W·H de millones) es dispersa, con sondeo lineal, y crece con los nodos que se
 *  tocan (que el presupuesto acota), no con W·H. `ranura` y `crear` devuelven el índice de la ranura en
 *  `d`; un índice deja de valer cuando la tabla crece (solo en `crear`, o en `reservar`). */
class NodosBusqueda {
  d = new Float64Array(0)
  private cap = 0
  private mascara = 0
  private epoca = 0
  private directo = false
  private n = 0
  private asignar(cap: number): void {
    this.d = new Float64Array(cap * PASO)
    this.cap = cap
    this.mascara = cap - 1
    this.epoca = 0
  }
  /** Empieza una búsqueda sobre una rejilla de `nodos` nodos (claves 0 a nodos - 1). */
  empezar(nodos: number): void {
    this.n = 0
    this.directo = nodos <= RANGO_DIRECTO
    const minimo = this.directo ? Math.max(nodos, 64) : CAP_DISPERSA
    if (this.cap < minimo) { let cap = Math.max(64, this.cap); while (cap < minimo) cap *= 2; this.asignar(cap) }
    this.epoca++   // empieza en 1: la época 0 es la de una ranura nunca usada
  }
  private static mezcla(k: number): number {
    // fmix32 de MurmurHash3 sobre los 32 bits bajos mezclados con los altos: las claves de una rejilla
    // tienen estructura, y sin mezclar bien se amontonan en el sondeo lineal.
    let h = (k >>> 0) ^ Math.imul((k / 4294967296) | 0, 0x9E3779B1)
    h ^= h >>> 16; h = Math.imul(h, 0x85EBCA6B)
    h ^= h >>> 13; h = Math.imul(h, 0xC2B2AE35)
    h ^= h >>> 16
    return h
  }
  /** Índice de la ranura del nodo k en `d`, o -1 si en esta búsqueda no se creó. */
  ranura(k: number): number {
    const d = this.d, e = this.epoca
    if (this.directo) { const b = k * PASO; return d[b] === e ? b : -1 }
    const msk = this.mascara
    let s = NodosBusqueda.mezcla(k) & msk
    for (;;) {
      const b = s * PASO
      if (d[b] !== e) return -1
      if (d[b + C_CLAVE] === k) return b
      s = (s + 1) & msk
    }
  }
  /** Índice de la ranura del nodo k en `d`, creándola si no existía (nada visto, sin usos, sin llegar). En
   *  modo disperso puede hacer crecer la tabla: el índice de antes y `d` de antes dejan de valer. */
  crear(k: number): number {
    if (this.directo) {
      const b = k * PASO
      if (this.d[b] !== this.epoca) this.iniciar(b, k)
      return b
    }
    if ((this.n + 1) * 2 > this.cap) this.crecer()
    const d = this.d, e = this.epoca, msk = this.mascara
    let s = NodosBusqueda.mezcla(k) & msk
    for (;;) {
      const b = s * PASO
      if (d[b] !== e) { this.iniciar(b, k); this.n++; return b }   // hueco: la clave no estaba
      if (d[b + C_CLAVE] === k) return b
      s = (s + 1) & msk
    }
  }
  /** Deja la ranura `b` como la del nodo k en esta búsqueda, sin nada visto ni usos ni costos. */
  private iniciar(b: number, k: number): void {
    const d = this.d
    d[b] = this.epoca; d[b + C_CLAVE] = k
    d[b + C_LIBRE] = 0; d[b + C_USO_H] = 0; d[b + C_USO_V] = 0
    d[b + C_G] = Infinity; d[b + C_G + 1] = Infinity; d[b + C_G + 2] = Infinity; d[b + C_G + 3] = Infinity
    d[b + C_PRED] = 0
  }
  /** Que quepan `m` nodos nuevos sin crecer (así los índices tomados después siguen valiendo). */
  reservar(m: number): void { if (!this.directo && (this.n + m) * 2 > this.cap) this.crecer() }
  /** Duplica la capacidad (solo en modo disperso) y vuelve a ubicar lo de esta búsqueda. */
  private crecer(): void {
    const viejo = this.d, e = this.epoca, cap = this.cap
    this.asignar(cap * 2)
    this.epoca = 1
    this.n = 0
    for (let s = 0; s < cap; s++) {
      const b = s * PASO
      if (viejo[b] !== e) continue
      const t = this.crear(viejo[b + C_CLAVE])
      for (let v = C_LIBRE; v < PASO; v++) this.d[t + v] = viejo[b + v]
    }
  }
}

const uniq = (arr: number[]): number[] => Array.from(new Set(arr.map(v => Math.round(v)))).sort((a, b) => a - b)

/** En un array ordenado ascendente: el primer índice con a[i] >= v (a.length si no hay). */
function primeroMayorIgual(a: number[], v: number): number {
  let lo = 0, hi = a.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] >= v) hi = m; else lo = m + 1 }
  return lo
}
/** En un array ordenado ascendente: el último índice con a[i] <= v (-1 si no hay). */
function ultimoMenorIgual(a: number[], v: number): number {
  let lo = 0, hi = a.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m + 1; else hi = m }
  return lo - 1
}

/** Los valores de `base` (redondeados, únicos, ordenados) dentro de [lo - 0.5, hi + 0.5], con los de
 *  `extra` (se redondean) que también caigan ahí: únicos y ordenados, como `uniq(todo).filter(enV)`. */
function ventana(base: number[], extra: number[], lo: number, hi: number): number[] {
  const desde = primeroMayorIgual(base, lo - 0.5), hasta = ultimoMenorIgual(base, hi + 0.5)
  const ex = uniq(extra).filter(v => v >= lo - 0.5 && v <= hi + 0.5)
  const out: number[] = []
  let i = desde, j = 0
  while (i <= hasta || j < ex.length) {
    const v = j >= ex.length || (i <= hasta && base[i] <= ex[j]) ? base[i++] : ex[j++]
    if (!out.length || out[out.length - 1] !== v) out.push(v)
  }
  return out
}

const esLinea = (h: DestinoRuta): h is MetaLinea => (h as Partial<MetaLinea>).linea != null

/* Punto de anclaje de un lado de una forma (rect o rombo/círculo: mismo punto medio del lado). */
export function puntoPuerto(r: Rect, lado: Lado): Punto {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2
  if (lado === 'E') return { x: r.x + r.w, y: cy }
  if (lado === 'O') return { x: r.x, y: cy }
  if (lado === 'N') return { x: cx, y: r.y }
  return { x: cx, y: r.y + r.h }
}

interface Resultado { puntos: Punto[]; costo: number }
interface Camino { camino: Punto[]; costo: number }

/* obstaculos: [{x,y,w,h,id}] ya con su margen. canales: { xs:[], ys:[] } líneas preferidas.
   area: {x1,y1,x2,y2}. */
export function crearRuteador({ obstaculos, canales, area: areaRuteador, margen = 12, quiebre = 36, compartido = 60, presupuesto = Infinity }: OpcionesRuteador): Ruteador {
  let gastado = 0
  const usados = new Map<string, number>()
  const ninguno = new Map<string, number>()
  /** Las coordenadas de cada tramo usado, ya leídas de su clave (se leían en cada búsqueda). */
  const tramos = new Map<string, number[]>()
  const usar = (k: string): void => { if (!tramos.has(k)) tramos.set(k, k.split(',').map(Number)); usados.set(k, (usados.get(k) || 0) + 1) }
  const claveTramo = (x1: number, y1: number, x2: number, y2: number): string => (x1 < x2 || (x1 === x2 && y1 < y2)) ? x1 + ',' + y1 + ',' + x2 + ',' + y2 : x2 + ',' + y2 + ',' + x1 + ',' + y1
  // Índice espacial: celdas de 120 px con los obstáculos que las tocan.
  const CEL = 120
  const celda = (cx: number, cy: number): number => (cx + 2048) * 8192 + (cy + 2048)
  const celdas = new Map<number, Obstaculo[]>()
  // Con tope (Task 4.6c, C2): las celdas se acotan al rango que la llave puede codificar (±2047, unos
  // 245 000 px) y el índice entero a MAX_CELDAS. Un obstáculo con coordenadas no finitas, o que ya no
  // cabe, no se indexa (las rutas pueden pasarle por encima): antes, uno en x ≥ 2^53 dejaba `cx++` sin
  // avanzar (bucle sin fin) y uno de 1e9 px agotaba la memoria del servidor. Un diagrama normal usa
  // unos cientos de celdas.
  let usadas = 0
  obstaculos.forEach(o => {
    if (![o.x, o.y, o.w, o.h].every(Number.isFinite)) return
    const x1 = Math.max(-LIM_CELDA, Math.floor(o.x / CEL)), x2 = Math.min(LIM_CELDA, Math.floor((o.x + o.w) / CEL))
    const y1 = Math.max(-LIM_CELDA, Math.floor(o.y / CEL)), y2 = Math.min(LIM_CELDA, Math.floor((o.y + o.h) / CEL))
    if (x2 < x1 || y2 < y1) return
    const n = (x2 - x1 + 1) * (y2 - y1 + 1)
    if (usadas + n > MAX_CELDAS) return
    usadas += n
    for (let cx = x1; cx <= x2; cx++) {
      for (let cy = y1; cy <= y2; cy++) {
        const k = celda(cx, cy); let l = celdas.get(k); if (!l) celdas.set(k, l = []); l.push(o)
      }
    }
  })
  const dentro = (x: number, y: number, excluir?: ReadonlySet<string>): boolean => {
    const l = celdas.get(celda(Math.floor(x / CEL), Math.floor(y / CEL)))
    if (!l) return false
    gastado += l.length   // lo que se recorre cuenta para el presupuesto (una celda puede tener cientos)
    for (let i = 0; i < l.length; i++) {
      const o = l[i]
      if (excluir && excluir.has(o.id)) continue
      if (x > o.x + 0.5 && x < o.x + o.w - 0.5 && y > o.y + 0.5 && y < o.y + o.h - 0.5) return true
    }
    return false
  }

  /* desde/hasta: { rect, id, lados: ['E','S','N'] }. meta opcional: { linea: y } = llegar a esa línea horizontal (pool externo). */
  function ruta(desde: ExtremoRuta, hasta: DestinoRuta, opciones?: OpcionesRuta | null): Punto[] | null {
    const op: OpcionesRuta = opciones || {}
    let mejor: Resultado | null = null
    const ladosD: Lado[] = desde.lados || ['E', 'S', 'N']
    const ladosH: Lado[] = esLinea(hasta) ? ['N'] : (hasta.lados || ['O', 'N', 'S'])
    const combos: { ld: Lado; lh: Lado; cota: number }[] = []
    ladosD.forEach(ld => ladosH.forEach(lh => {
      const a = puntoPuerto(desde.rect, ld)
      const b = esLinea(hasta) ? { x: a.x, y: hasta.linea } : puntoPuerto(hasta.rect, lh)
      combos.push({ ld, lh, cota: Math.abs(a.x - b.x) + Math.abs(a.y - b.y) })
    }))
    combos.sort((x, y) => x.cota - y.cota)
    for (const c of combos) {
      if (mejor && c.cota >= mejor.costo) continue
      const r: Resultado | null = intento(desde, c.ld, hasta, c.lh, op, mejor ? mejor.costo : Infinity)
      if (r && (!mejor || r.costo < mejor.costo)) mejor = r
    }
    if (!mejor) return null
    const puntos = mejor.puntos
    if (!op.aparte) puntos.forEach((p, i) => { if (i) { const q = puntos[i - 1]; usar(claveTramo(q.x, q.y, p.x, p.y)) } })
    return puntos
  }

  function intento(desde: ExtremoRuta, ld: Lado, hasta: DestinoRuta, lh: Lado, op: OpcionesRuta, tope: number): Resultado | null {
    const p0 = puntoPuerto(desde.rect, ld)
    const d0 = PUERTOS[ld]
    const s = { x: p0.x + DIRS[d0][0] * margen, y: p0.y + DIRS[d0][1] * margen }
    let pF: Punto | undefined, dF: number, t: Punto | null
    if (esLinea(hasta)) { t = null; dF = 1 }
    else {
      pF = puntoPuerto(hasta.rect, lh)
      dF = (PUERTOS[lh] + 2) % 4 // llega moviéndose hacia la forma
      t = { x: pF.x - DIRS[dF][0] * margen, y: pF.y - DIRS[dF][1] * margen }
    }
    if (dentro(s.x, s.y, op.excluir) || (t && dentro(t.x, t.y, op.excluir))) return null
    // Ventana de búsqueda: primero cerca, luego toda el área.
    for (const holgura of [240, 100000]) {
      const r = buscar(s, d0, t, dF, esLinea(hasta) ? hasta.linea : null, holgura, op, tope)
      if (r) {
        const pts = [p0].concat(r.camino)
        if (t && pF) pts.push(pF)
        return { puntos: simplificar(pts), costo: r.costo }
      }
    }
    return null
  }

  /** Bordes redondeados, únicos y ordenados de los obstáculos no excluidos, con los canales. */
  const bordes = new Map<string, { xs: number[]; ys: number[] }>()
  function bordesPara(excluir: ReadonlySet<string> | undefined): { xs: number[]; ys: number[] } {
    const clave = excluir ? [...excluir].sort().join(' ') : ''
    let b = bordes.get(clave)
    if (!b) {
      const xs: number[] = [], ys: number[] = []
      obstaculos.forEach(o => {
        if (excluir && excluir.has(o.id)) return
        // Como antes: con un número que no es finito, la condición de la ventana nunca se cumplía.
        if (Number.isFinite(o.x) && Number.isFinite(o.w)) xs.push(o.x, o.x + o.w)
        if (Number.isFinite(o.y) && Number.isFinite(o.h)) ys.push(o.y, o.y + o.h)
      })
      ;(canales.xs || []).forEach(x => xs.push(x))
      ;(canales.ys || []).forEach(y => ys.push(y))
      b = { xs: uniq(xs).filter(Number.isFinite), ys: uniq(ys).filter(Number.isFinite) }
      bordes.set(clave, b)
    }
    return b
  }

  // Lo que cada búsqueda reusa en vez de crearlo (ver `NodosBusqueda` y `Monticulo`).
  const nodos = new NodosBusqueda()
  const heap = new Monticulo()

  function buscar(s: Punto, d0: number, t: Punto | null, dF: number, linea: number | null, holgura: number, op: OpcionesRuta, tope: number): Camino | null {
    if (gastado >= presupuesto) return null
    const area = op.area ?? areaRuteador
    const excluir = op.excluir
    const usos = op.aparte ? ninguno : usados
    gastado += obstaculos.length + usos.size
    const minX = Math.max(area.x1, Math.min(s.x, t ? t.x : s.x) - holgura), maxX = Math.min(area.x2, Math.max(s.x, t ? t.x : s.x) + holgura)
    const yMeta = linea != null ? linea : null
    const minY = Math.max(area.y1, Math.min(s.y, t ? t.y : yMeta ?? 0) - holgura), maxY = Math.min(yMeta != null ? Math.max(area.y2, yMeta) : area.y2, Math.max(s.y, t ? t.y : yMeta ?? 0) + holgura)
    // Las líneas candidatas: los bordes de los obstáculos y los canales que caen en la ventana, más los
    // extremos. Los bordes vienen ya redondeados y ordenados (`bordesPara`, una vez por juego de
    // excluidos); aquí solo se toma la ventana con dos búsquedas binarias (antes, cada búsqueda recorría
    // y ordenaba todos los obstáculos). Mismo conjunto: un borde redondeado dentro de la ventana es de un
    // obstáculo que la toca, y lo de fuera la condición de la ventana lo quitaba igual.
    const b = bordesPara(excluir)
    const xsExtra = [s.x, minX, maxX], ysExtra = [s.y, minY, maxY]
    if (t) { xsExtra.push(t.x); ysExtra.push(t.y) }
    if (yMeta != null) ysExtra.push(yMeta)
    const xs = ventana(b.xs, xsExtra, minX, maxX)
    const ys = ventana(b.ys, ysExtra, minY, maxY)
    const W = xs.length, H = ys.length
    const ix = new Map(xs.map((x, i): [number, number] => [x, i])), iy = new Map(ys.map((y, i): [number, number] => [y, i]))
    const sx = ix.get(Math.round(s.x)), sy = iy.get(Math.round(s.y))
    if (sx == null || sy == null) return null
    const tx = t ? ix.get(Math.round(t.x)) : null, ty = t ? iy.get(Math.round(t.y)) : iy.get(Math.round(yMeta ?? 0))
    if ((t && tx == null) || ty == null) return null
    // Estados perezosos: si un nodo, su tramo horizontal o su tramo vertical está libre, solo de los que la
    // búsqueda toca (antes, tres arrays de W·H por búsqueda; después, tres `Map`). `dentro` se llama
    // exactamente cuando antes (la primera vez que se pregunta por cada uno, y en el mismo orden), así que
    // el trabajo que cuenta para el presupuesto es el mismo.
    nodos.empezar(W * H)
    /** ¿Está libre lo que dicen los bits `b` del nodo de la ranura `r`? (la primera vez, se le pregunta a
     *  `dentro` en (x, y)). */
    const libre = (r: number, b: number, x: number, y: number): boolean => {
      const d = nodos.d
      const st = (d[r + C_LIBRE] >> b) & 3
      if (st === 0) { const v = !dentro(x, y, excluir); d[r + C_LIBRE] = d[r + C_LIBRE] | ((v ? 1 : 2) << b); return v }
      return st === 1
    }
    // Tramos ya usados por otros conectores, llevados a esta rejilla. xs e ys están ordenadas: los i con
    // xs[i] >= lo y xs[i + 1] <= hi son un rango contiguo, que se halla con dos búsquedas binarias (antes
    // se recorría toda la fila por cada tramo usado; mismo resultado). Sin entrada = 0 usos.
    usos.forEach((n, k) => {
      const [x1, y1, x2, y2] = tramos.get(k)!
      if (y1 === y2) {
        const j = iy.get(y1); if (j == null) return
        const desde = primeroMayorIgual(xs, Math.min(x1, x2)), hasta = ultimoMenorIgual(xs, Math.max(x1, x2)) - 1
        for (let i = desde; i <= Math.min(hasta, W - 2); i++) { const r = nodos.crear(j * W + i); nodos.d[r + C_USO_H] += n; gastado++ }
      } else if (x1 === x2) {
        const i = ix.get(x1); if (i == null) return
        const desde = primeroMayorIgual(ys, Math.min(y1, y2)), hasta = ultimoMenorIgual(ys, Math.max(y1, y2)) - 1
        for (let j = desde; j <= Math.min(hasta, H - 2); j++) { const r = nodos.crear(j * W + i); nodos.d[r + C_USO_V] += n; gastado++ }
      }
    })
    const h = (i: number, j: number): number => (t ? Math.abs(xs[i] - t.x) + Math.abs(ys[j] - t.y) : Math.abs(ys[j] - (yMeta ?? 0)))
    // Costo y predecesor solo de los estados que la búsqueda toca (antes, dos arrays de W·H·4 llenados por
    // búsqueda; después, dos `Map`). Sin llegar = Infinity / ninguno, como antes: el estado inicial tiene
    // costo 0 y ningún predecesor (ver `nodoDe` para cómo un estado k nombra nodo y dirección).
    heap.vaciar()
    const k0 = (sy * W + sx) * ESTADOS_POR_NODO + d0
    // En dos sentencias: `crear` puede hacer crecer la tabla y cambiar `nodos.d`, y en `nodos.d[crear(..)]`
    // JS lee `nodos.d` antes de llamar a `crear` (el 0 iba al array descartado).
    const r0 = nodos.crear(sy * W + sx)
    nodos.d[r0 + C_G + d0] = 0
    heap.push(h(sx, sy), 0, k0)
    let fin: { k: number; costo: number } | null = null, visitas = 0
    while (heap.size && visitas < 80000 && gastado < presupuesto) {
      heap.pop()
      const curK = heap.topK
      visitas++
      gastado++
      const gc = heap.topG
      const nodo = nodoDe(curK), dir = curK % ESTADOS_POR_NODO
      // Todo estado que entra al montículo tiene su costo escrito: la ranura existe.
      let r = nodos.ranura(nodo)
      if (gc > nodos.d[r + C_G + dir] + 0.001) continue
      const i = nodo % W, j = (nodo / W) | 0
      if (t ? (i === tx && j === ty) : (j === ty)) {
        const extra = dir === dF ? 0 : quiebre * (((dir + 2) % 4) === dF ? 2 : 1)
        if (!fin || gc + extra < fin.costo) fin = { k: curK, costo: gc + extra }
        if (!t) break
        continue
      }
      if (fin && gc >= fin.costo) break
      if (gc > tope) break
      // Se crean a lo sumo 3 vecinos: con lugar para ellos, ninguna ranura se mueve en esta vuelta.
      nodos.reservar(3)
      r = nodos.ranura(nodo)
      for (let nd = 0; nd < 4; nd++) {
        if (nd === (dir + 2) % 4) continue // sin media vuelta
        let ni = i, nj = j, uso = 0, rv: number
        // rv: la ranura del vecino. Al este y al sur el tramo es de este nodo; al oeste y al norte, del vecino.
        // Mismo orden que antes: primero el tramo (si no hay vecino, ni se mira), después el nodo vecino.
        if (nd === 0) {          // E
          if (i + 1 >= W || !libre(r, B_HOR, (xs[i] + xs[i + 1]) / 2, ys[j])) continue
          ni = i + 1
          uso = nodos.d[r + C_USO_H]
          rv = nodos.crear(nodo + 1)
        } else if (nd === 2) {   // O
          if (i < 1) continue
          rv = nodos.crear(nodo - 1)
          if (!libre(rv, B_HOR, (xs[i - 1] + xs[i]) / 2, ys[j])) continue
          ni = i - 1
          uso = nodos.d[rv + C_USO_H]
        } else if (nd === 1) {   // S
          if (j + 1 >= H || !libre(r, B_VER, xs[i], (ys[j] + ys[j + 1]) / 2)) continue
          nj = j + 1
          uso = nodos.d[r + C_USO_V]
          rv = nodos.crear(nodo + W)
        } else {                 // N
          if (j < 1) continue
          rv = nodos.crear(nodo - W)
          if (!libre(rv, B_VER, xs[i], (ys[j - 1] + ys[j]) / 2)) continue
          nj = j - 1
          uso = nodos.d[rv + C_USO_V]
        }
        if (!libre(rv, B_NODO, xs[ni], ys[nj])) continue
        const largo = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j])
        const costo = gc + largo + (nd !== dir ? quiebre : 0) + uso * compartido
        const nk = (nj * W + ni) * ESTADOS_POR_NODO + nd
        const d = nodos.d
        if (costo < d[rv + C_G + nd]) {
          d[rv + C_G + nd] = costo
          d[rv + C_PRED] = (d[rv + C_PRED] & ~(MASCARA_PRED << (BITS_PRED * nd))) | ((dir + 1) << (BITS_PRED * nd))
          heap.push(costo + h(ni, nj), costo, nk)
          gastado++   // cada estado que entra al montículo también cuenta
        }
      }
    }
    if (!fin) return null
    const camino: Punto[] = []
    let k = fin.k
    while (k >= 0) {
      // Defensa: la cadena de predecesores pasa por estados distintos que salieron del montículo (cada uno
      // es predecesor porque se expandió), así que no puede tener más de `visitas`. Si los tiene es un ciclo
      // (un costo mal escrito): sin esto, el bucle llenaba la memoria del servidor; así, la búsqueda falla.
      if (camino.length > visitas) return null
      const nodo = nodoDe(k), dir = k % ESTADOS_POR_NODO
      camino.push({ x: xs[nodo % W], y: ys[(nodo / W) | 0] })
      const r = nodos.ranura(nodo)
      const p = r < 0 ? 0 : (nodos.d[r + C_PRED] >> (BITS_PRED * dir)) & MASCARA_PRED
      // El anterior está un paso atrás en la dirección de llegada: E (0) +1, S (1) +W, O (2) -1, N (3) -W.
      k = p === 0 ? -1 : (nodo - (dir === 0 ? 1 : dir === 1 ? W : dir === 2 ? -1 : -W)) * ESTADOS_POR_NODO + (p - 1)
    }
    camino.reverse()
    return { camino, costo: fin.costo }
  }

  return { ruta, dentro, agotado: () => gastado >= presupuesto, trabajo: () => gastado, marcarUsada: pts => pts.forEach((p, i) => { if (i) { const q = pts[i - 1]; usar(claveTramo(Math.round(q.x), Math.round(q.y), Math.round(p.x), Math.round(p.y))) } }) }
}

/* Quita puntos intermedios alineados y duplicados. */
export function simplificar(pts: Punto[]): Punto[] {
  const r: Punto[] = []
  pts.forEach(p => {
    const q = { x: Math.round(p.x), y: Math.round(p.y) }
    if (r.length && r[r.length - 1].x === q.x && r[r.length - 1].y === q.y) return
    r.push(q)
  })
  for (let i = r.length - 2; i > 0; i--) {
    const a = r[i - 1], b = r[i], c = r[i + 1]
    if ((a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y)) r.splice(i, 1)
  }
  return r
}

/* ¿Algún tramo pasa por dentro de alguna forma? (para pruebas y avisos) */
export function cruces(puntos: Punto[], formas: (Rect & { id: string })[], ignorar?: string[] | null): string[] {
  const out: string[] = []
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1], b = puntos[i]
    formas.forEach(f => {
      if (ignorar && ignorar.indexOf(f.id) >= 0) return
      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y)
      if (x2 > f.x + 1 && x1 < f.x + f.w - 1 && y2 > f.y + 1 && y1 < f.y + f.h - 1) out.push(f.id)
    })
  }
  return out
}

/** Índice por celdas de rectángulos para preguntar «¿alguno cumple?» sin recorrerlos todos. Da lo mismo
 *  que recorrerlos todos (`some`) para cualquier predicado que solo pueda cumplirse si el rectángulo se
 *  solapa con el de la consulta: dos rectángulos que se solapan comparten alguna celda. Uno que no es
 *  finito o que cubre demasiadas celdas va a una lista aparte que siempre se recorre. */
export function indiceRects(cel = 240) {
  const celdas = new Map<number, Rect[]>()
  const aparte: Rect[] = []
  const llave = (cx: number, cy: number): number => (cx + 32768) * 65536 + (cy + 32768)
  const rango = (r: Rect): [number, number, number, number] | null => {
    if (![r.x, r.y, r.w, r.h].every(Number.isFinite)) return null
    // Con min/max: un ancho o alto negativo también se indexa donde está.
    const x1 = Math.floor(Math.min(r.x, r.x + r.w) / cel), x2 = Math.floor(Math.max(r.x, r.x + r.w) / cel)
    const y1 = Math.floor(Math.min(r.y, r.y + r.h) / cel), y2 = Math.floor(Math.max(r.y, r.y + r.h) / cel)
    if (x1 < -32000 || y1 < -32000 || x2 > 32000 || y2 > 32000 || (x2 - x1 + 1) * (y2 - y1 + 1) > 256) return null
    return [x1, x2, y1, y2]
  }
  return {
    meter(r: Rect): void {
      const g = rango(r)
      if (!g) { aparte.push(r); return }
      for (let cx = g[0]; cx <= g[1]; cx++) for (let cy = g[2]; cy <= g[3]; cy++) { const k = llave(cx, cy); const l = celdas.get(k); if (l) l.push(r); else celdas.set(k, [r]) }
    },
    /** `cumple` no debe tener efectos: solo importa si alguno cumple, no cuál ni en qué orden se prueban.
     *  Por eso las celdas van antes que `aparte` (con el diagrama al tope, cientos de notas de 10 000 px que
     *  casi nunca tocan la consulta): da lo mismo y prueba veinte veces menos. */
    alguno(r: Rect, cumple: (o: Rect) => boolean): boolean {
      const g = rango(r)
      if (!g) return [...celdas.values()].some(l => l.some(cumple)) || aparte.some(cumple)
      for (let cx = g[0]; cx <= g[1]; cx++) for (let cy = g[2]; cy <= g[3]; cy++) { const l = celdas.get(llave(cx, cy)); if (l && l.some(cumple)) return true }
      return aparte.some(cumple)
    },
  }
}

/** `cruces` para muchos conectores contra las mismas formas: indexa las formas una vez por celdas y, por
 *  cada tramo, solo prueba las de sus celdas, en el orden de `formas`. Devuelve exactamente lo mismo que
 *  `cruces(puntos, formas, ignorar)` (mismo contenido y orden). */
/** Tope de trabajo de un índice de cruces (formas probadas, sumando todos los tramos que se le pasan).
 *  Una revisión normal prueba unos miles; sin tope, rutas guardadas que cruzan el diagrama en diagonal
 *  probaban cada tramo contra casi todas las formas (segundos por revisión, también en el servidor).
 *  Agotado, los tramos que quedan no se prueban (determinista: cuenta, no mide el reloj). */
export const TOPE_CRUCES = 2_000_000

export function indiceCruces(formas: (Rect & { id: string })[], cel = 240, tope = TOPE_CRUCES): (puntos: Punto[], ignorar?: string[] | null) => string[] {
  let probadas = 0
  const celdas = new Map<number, number[]>()
  const siempre: number[] = []
  const llave = (cx: number, cy: number): number => (cx + 32768) * 65536 + (cy + 32768)
  const rango = (xa: number, xb: number, ya: number, yb: number, max: number): [number, number, number, number] | null => {
    if (![xa, xb, ya, yb].every(Number.isFinite)) return null
    const x1 = Math.floor(Math.min(xa, xb) / cel), x2 = Math.floor(Math.max(xa, xb) / cel), y1 = Math.floor(Math.min(ya, yb) / cel), y2 = Math.floor(Math.max(ya, yb) / cel)
    if (x1 < -32000 || y1 < -32000 || x2 > 32000 || y2 > 32000 || (x2 - x1 + 1) * (y2 - y1 + 1) > max) return null
    return [x1, x2, y1, y2]
  }
  formas.forEach((f, i) => {
    const g = rango(f.x, f.x + f.w, f.y, f.y + f.h, 256)
    if (!g) { siempre.push(i); return }
    for (let cx = g[0]; cx <= g[1]; cx++) for (let cy = g[2]; cy <= g[3]; cy++) { const k = llave(cx, cy); const l = celdas.get(k); if (l) l.push(i); else celdas.set(k, [i]) }
  })
  return (puntos, ignorar) => {
    const out: string[] = []
    for (let p = 1; p < puntos.length && probadas < tope; p++) {
      const a = puntos[p - 1], b = puntos[p]
      const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x), y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y)
      const g = rango(x1, x2, y1, y2, 4096)
      let candidatas: number[]
      if (!g) candidatas = formas.map((_, i) => i)
      else {
        const vistas = new Set<number>(siempre)
        for (let cx = g[0]; cx <= g[1]; cx++) for (let cy = g[2]; cy <= g[3]; cy++) { const l = celdas.get(llave(cx, cy)); if (l) l.forEach(i => vistas.add(i)) }
        candidatas = [...vistas].sort((m, n) => m - n)
      }
      probadas += candidatas.length
      for (const i of candidatas) {
        const f = formas[i]
        if (ignorar && ignorar.indexOf(f.id) >= 0) continue
        if (x2 > f.x + 1 && x1 < f.x + f.w - 1 && y2 > f.y + 1 && y1 < f.y + f.h - 1) out.push(f.id)
      }
    }
    return out
  }
}
