// tests/captura/_rutas-referencia.ts  (no termina en .test.ts: Vitest no lo corre)
/* REFERENCIA, solo para pruebas: lib/captura/bpmn/rutas.ts tal como estaba en 03ae3d0, antes de pasar el A* a
   arrays tipados (Task 5.1). El de lib/ debe dar exactamente lo mismo (rutas, trabajo, agotado); las pruebas
   lo comparan contra este. No se toca: si el trazado cambia a propósito, se borra este archivo y sus pruebas.
   Único cambio: el separador NUL de bordesPara va escrito '\0' (el original lleva el byte tal cual). */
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

interface Entrada { f: number; g: number; k: number }
class Monticulo {
  a: Entrada[]
  constructor() { this.a = [] }
  push(x: Entrada): void { const a = this.a; a.push(x); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p } }
  pop(): Entrada {
    const a = this.a; const top = a[0]; const last = a.pop()
    if (a.length && last !== undefined) { a[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < a.length && a[l].f < a[m].f) m = l; if (r < a.length && a[r].f < a[m].f) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m } }
    return top
  }
  get size(): number { return this.a.length }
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
    const clave = excluir ? [...excluir].sort().join('\0') : ''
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
    // Estados perezosos: nodos (0 sin ver, 1 libre, 2 ocupado) y tramos horizontales/verticales.
    // Solo los nodos y tramos que la búsqueda toca (antes, tres arrays de W·H por búsqueda).
    const nodoE = new Map<number, boolean>(), horE = new Map<number, boolean>(), verE = new Map<number, boolean>()
    const cacheado = (m: Map<number, boolean>, k: number, libre: () => boolean): boolean => { let v = m.get(k); if (v === undefined) { v = libre(); m.set(k, v) } return v }
    const libreNodo = (i: number, j: number): boolean => cacheado(nodoE, j * W + i, () => !dentro(xs[i], ys[j], excluir))
    const libreH = (i: number, j: number): boolean => cacheado(horE, j * W + i, () => !dentro((xs[i] + xs[i + 1]) / 2, ys[j], excluir)) // tramo (i,j)→(i+1,j)
    const libreV = (i: number, j: number): boolean => cacheado(verE, j * W + i, () => !dentro(xs[i], (ys[j] + ys[j + 1]) / 2, excluir)) // tramo (i,j)→(i,j+1)
    // Tramos ya usados por otros conectores, llevados a esta rejilla. xs e ys están ordenadas: los i con
    // xs[i] >= lo y xs[i + 1] <= hi son un rango contiguo, que se halla con dos búsquedas binarias (antes
    // se recorría toda la fila por cada tramo usado; mismo resultado).
    const usoH = new Map<number, number>(), usoV = new Map<number, number>()
    const sumar = (m: Map<number, number>, k: number, n: number): void => { m.set(k, (m.get(k) ?? 0) + n) }
    usos.forEach((n, k) => {
      const [x1, y1, x2, y2] = tramos.get(k)!
      if (y1 === y2) {
        const j = iy.get(y1); if (j == null) return
        const desde = primeroMayorIgual(xs, Math.min(x1, x2)), hasta = ultimoMenorIgual(xs, Math.max(x1, x2)) - 1
        for (let i = desde; i <= Math.min(hasta, W - 2); i++) { sumar(usoH, j * W + i, n); gastado++ }
      } else if (x1 === x2) {
        const i = ix.get(x1); if (i == null) return
        const desde = primeroMayorIgual(ys, Math.min(y1, y2)), hasta = ultimoMenorIgual(ys, Math.max(y1, y2)) - 1
        for (let j = desde; j <= Math.min(hasta, H - 2); j++) { sumar(usoV, j * W + i, n); gastado++ }
      }
    })
    const h = (i: number, j: number): number => (t ? Math.abs(xs[i] - t.x) + Math.abs(ys[j] - t.y) : Math.abs(ys[j] - (yMeta ?? 0)))
    // Costo y predecesor solo de los estados que la búsqueda toca (antes, dos arrays de W·H·4 llenados por
    // búsqueda: la mayor parte del tiempo en procesos grandes). Sin entrada = Infinity / -1, como antes.
    const g = new Map<number, number>()
    const desdeDe = new Map<number, number>()
    const heap = new Monticulo()
    const k0 = (sy * W + sx) * 4 + d0
    g.set(k0, 0)
    heap.push({ f: h(sx, sy), g: 0, k: k0 })
    let fin: { k: number; costo: number } | null = null, visitas = 0
    while (heap.size && visitas < 80000 && gastado < presupuesto) {
      const cur = heap.pop()
      visitas++
      gastado++
      const gc = cur.g
      if (gc > (g.get(cur.k) ?? Infinity) + 0.001) continue
      const nodo = (cur.k / 4) | 0, dir = cur.k % 4
      const i = nodo % W, j = (nodo / W) | 0
      if (t ? (i === tx && j === ty) : (j === ty)) {
        const extra = dir === dF ? 0 : quiebre * (((dir + 2) % 4) === dF ? 2 : 1)
        if (!fin || gc + extra < fin.costo) fin = { k: cur.k, costo: gc + extra }
        if (!t) break
        continue
      }
      if (fin && gc >= fin.costo) break
      if (gc > tope) break
      for (let nd = 0; nd < 4; nd++) {
        if (nd === (dir + 2) % 4) continue // sin media vuelta
        let ni = i, nj = j, uso = 0
        if (nd === 0) { if (i + 1 >= W || !libreH(i, j)) continue; ni = i + 1; uso = usoH.get(j * W + i) ?? 0 }
        else if (nd === 2) { if (i < 1 || !libreH(i - 1, j)) continue; ni = i - 1; uso = usoH.get(j * W + i - 1) ?? 0 }
        else if (nd === 1) { if (j + 1 >= H || !libreV(i, j)) continue; nj = j + 1; uso = usoV.get(j * W + i) ?? 0 }
        else { if (j < 1 || !libreV(i, j - 1)) continue; nj = j - 1; uso = usoV.get((j - 1) * W + i) ?? 0 }
        if (!libreNodo(ni, nj)) continue
        const largo = Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j])
        const costo = gc + largo + (nd !== dir ? quiebre : 0) + uso * compartido
        const nk = (nj * W + ni) * 4 + nd
        if (costo < (g.get(nk) ?? Infinity)) {
          g.set(nk, costo)
          desdeDe.set(nk, cur.k)
          heap.push({ f: costo + h(ni, nj), g: costo, k: nk })
          gastado++   // cada estado que entra al montículo también cuenta
        }
      }
    }
    if (!fin) return null
    const camino: Punto[] = []
    let k = fin.k
    while (k >= 0) { const nodo = (k / 4) | 0; camino.push({ x: xs[nodo % W], y: ys[(nodo / W) | 0] }); k = desdeDe.get(k) ?? -1 }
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
    alguno(r: Rect, cumple: (o: Rect) => boolean): boolean {
      if (aparte.some(cumple)) return true
      const g = rango(r)
      if (!g) return [...celdas.values()].some(l => l.some(cumple))
      for (let cx = g[0]; cx <= g[1]; cx++) for (let cy = g[2]; cy <= g[3]; cy++) { const l = celdas.get(llave(cx, cy)); if (l && l.some(cumple)) return true }
      return false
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
