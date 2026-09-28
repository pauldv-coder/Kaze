// Los 7 pasos del A3 y su estado (spec §2–§4). Lógica pura.

export const PASOS = [
  { n: 1, clave: 'contexto', etiqueta: 'Contexto' },
  { n: 2, clave: 'actual', etiqueta: 'Condición actual' },
  { n: 3, clave: 'meta', etiqueta: 'Meta' },
  { n: 4, clave: 'analisis', etiqueta: 'Análisis' },
  { n: 5, clave: 'contramedidas', etiqueta: 'Contramedidas' },
  { n: 6, clave: 'plan', etiqueta: 'Plan' },
  { n: 7, clave: 'seguimiento', etiqueta: 'Seguimiento' },
] as const

export type NumeroPaso = (typeof PASOS)[number]['n']
/** Pasos cuyo contenido vive en `projects.a3_content`; el 6 y el 7 viven en tablas. */
export type PasoContenido = 1 | 2 | 3 | 4 | 5
export type EstadoPaso = 'todo' | 'wip' | 'done'
export type EstadosPasos = Record<NumeroPaso, EstadoPaso>

/** Guarda de entrada no confiable (URL, server actions, filas de la base): entero 1–7. */
export function esNumeroPaso(v: unknown): v is NumeroPaso {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 7
}

export function parsearPaso(s: string): NumeroPaso | null {
  return /^[1-7]$/.test(s) ? (Number(s) as NumeroPaso) : null
}

export function esPasoContenido(n: unknown): n is PasoContenido {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 5
}

export function esEstadoPaso(v: unknown): v is EstadoPaso {
  return v === 'todo' || v === 'wip' || v === 'done'
}

/** Fila ausente = `todo` (spec §3.3). */
export function estadosDesdeFilas(filas: readonly { paso: number; estado: string }[]): EstadosPasos {
  const e: EstadosPasos = { 1: 'todo', 2: 'todo', 3: 'todo', 4: 'todo', 5: 'todo', 6: 'todo', 7: 'todo' }
  for (const f of filas) if (esNumeroPaso(f.paso) && esEstadoPaso(f.estado)) e[f.paso] = f.estado
  return e
}

/** Destino de `/proyectos/[code]`: el primer paso no completado; con los 7 completos, el 1. */
export function primerPasoPendiente(e: EstadosPasos): NumeroPaso {
  for (const p of PASOS) if (e[p.n] !== 'done') return p.n
  return 1
}
