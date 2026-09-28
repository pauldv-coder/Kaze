// Coerción de lo que llega del navegador (spec §4.7). Todo entra como `unknown`. Sin trim: el editor
// conserva su copia mientras se escribe; recortar espacios aquí no aporta y confunde.

export const MAX_CORTO = 200
export const MAX_LARGO = 4000

/** Solo strings, bien formados y cortados en `max` puntos de código. No por unidades UTF-16: cortar a
 *  mitad de un emoji deja un sustituto suelto, que Postgres rechaza al convertir a jsonb (el guardado
 *  fallaría en cada reintento). toWellFormed cubre el que ya llegue suelto del navegador. */
export function texto(v: unknown, max: number): string {
  if (typeof v !== 'string') return ''
  const s = v.toWellFormed()
  return s.length <= max ? s : Array.from(s).slice(0, max).join('')
}
export const corto = (v: unknown) => texto(v, MAX_CORTO)
export const largo = (v: unknown) => texto(v, MAX_LARGO)

export function booleano(v: unknown): boolean {
  return v === true
}

export function objeto(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

/** Lista acotada: descarta lo que `f` rechaza (null) y corta en `max`. */
export function lista<T>(v: unknown, max: number, f: (x: unknown) => T | null): T[] {
  if (!Array.isArray(v)) return []
  const out: T[] = []
  for (const x of v) {
    if (out.length >= max) break
    const y = f(x)
    if (y !== null) out.push(y)
  }
  return out
}

/** Miles es-CO sin decimales: '12.500' es doce mil quinientos, no 12,5 (con coma manda la coma). */
const MILES = /^[+-]?\d{1,3}(\.\d{3})+$/
/** Decimal escrito con coma o con punto: '6,5' → 6.5; '1.234,5' → 1234.5; '12.500' → 12500; '6.5' → 6.5. */
export function decimal(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string') return null
  // \s quita también el NBSP y el espacio fino que llegan al pegar desde Excel.
  let s = v.trim().replace(/\s/g, '')
  if (s === '') return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (MILES.test(s)) s = s.replace(/\./g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/** Como fmtNum del prototipo (proto:1703): redondeo y coma decimal, sin separador de miles. */
export function formatoDecimal(n: number | null, decimales = 1): string {
  if (n === null || !Number.isFinite(n)) return ''
  const f = 10 ** decimales
  return String(Math.round(n * f) / f).replace('.', ',')
}

const RE_FECHA = /^(?!0000)\d{4}-\d{2}-\d{2}$/
/** 'YYYY-MM-DD' de calendario real (rechaza 2026-02-30). */
export function esFecha(v: unknown): v is string {
  if (typeof v !== 'string' || !RE_FECHA.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
export function fechaONull(v: unknown): string | null {
  return esFecha(v) ? v : null
}

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function esUuid(v: unknown): v is string {
  return typeof v === 'string' && RE_UUID.test(v)
}

/** Peso de acción o actividad: entero 0–100, o null. */
export function peso(v: unknown): number | null {
  const n = decimal(v)
  return n === null ? null : Math.min(100, Math.max(0, Math.round(n)))
}
