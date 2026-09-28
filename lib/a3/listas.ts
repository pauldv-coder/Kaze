// Actualizaciones inmutables de listas para los editores (nunca mutan la entrada).

export function reemplazar<T>(a: readonly T[], i: number, v: T): T[] {
  return a.map((x, j) => (j === i ? v : x))
}
export function actualizar<T>(a: readonly T[], i: number, cambio: Partial<T>): T[] {
  return a.map((x, j) => (j === i ? { ...x, ...cambio } : x))
}
export function quitar<T>(a: readonly T[], i: number): T[] {
  return a.filter((_, j) => j !== i)
}
export function agregar<T>(a: readonly T[], v: T, max: number): T[] {
  return a.length >= max ? [...a] : [...a, v]
}
export function mover<T>(a: readonly T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir
  if (i < 0 || i >= a.length || j < 0 || j >= a.length) return [...a]
  const b = [...a]
  ;[b[i], b[j]] = [b[j], b[i]]
  return b
}
