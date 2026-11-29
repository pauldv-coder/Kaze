/* Lógica pura de la «Tabla» de Actividades. Port de lo que `VistaTabla` (reference/captura/prototipo/src/
   actividades.jsx:687-796) decide sin tocar la interfaz: el filtro «Mostrar» (697-704), las columnas (729) y
   cuándo lo pegado en el alta es una lista (781). Lo nuevo es de los topes (spec §5.3): ver `listar.ts`. */
import { CAMPOS_FICHA, completitud, DESCONOCIDO } from './modelo'
import type { ActividadSecuenciada } from './secuencia'
import type { Version } from './tipos'

export type FiltroTabla = 'todas' | 'incompletas' | 'preguntas' | 'ia' | 'sinfase'

/** Las opciones de «Mostrar», en el orden del prototipo (actividades.jsx:722-723; «Todas» lleva la cuenta). */
export const FILTROS_TABLA: [Exclude<FiltroTabla, 'todas'>, string][] = [
  ['incompletas', 'Por completar'], ['preguntas', 'Con datos por preguntar'], ['ia', 'Sugerencias de la IA'], ['sinfase', 'Sin fase'],
]

/** Las filas que deja ver el filtro (actividades.jsx:697-704), en el orden de la secuencia. */
export function filasDeTabla(m: Pick<Version, 'actividades'>, seq: ActividadSecuenciada[], filtro: FiltroTabla): ActividadSecuenciada[] {
  return seq.filter(s => {
    const a = m.actividades[s.clave]
    if (!a) return false
    if (filtro === 'preguntas') return a.estado === 'pregunta' || CAMPOS_FICHA.some(k => a[k] === DESCONOCIDO)
    if (filtro === 'incompletas') return !completitud(a).completa
    if (filtro === 'ia') return a.estado === 'sugerencia'
    if (filtro === 'sinfase') return s.numero == null
    return true
  })
}

/** Los encabezados (actividades.jsx:729): «Cambio» solo cuando hay un As-Is con qué comparar (el To-Be). */
export const columnasDeTabla = (conCambio: boolean): string[] =>
  ['N.º', 'Actividad', 'Fase', 'Responsable', 'Entregable', 'Proceso', 'Espera', 'Datos', 'Estado'].concat(conCambio ? ['Cambio'] : [])

/** Lo pegado en el alta es una lista si, sin los espacios de los extremos, tiene más de una línea (actividades.jsx:781). */
export const esListaPegada = (texto: string): boolean => /\r?\n/.test(texto.trim())
