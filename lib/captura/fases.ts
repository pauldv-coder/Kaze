/* Lógica pura de la pestaña Fases. Port de lo que `TabFases` (reference/captura/prototipo/src/actividades.jsx:797-869)
   y su entorno (`normal`, línea 797; `vacioOPregunta`, línea 300) hacen sin tocar la interfaz.
   Los topes (spec §5.3): las fases son una lista de hasta `TOPES.lista`, y los entregables de una fase,
   una lista interna de hasta `TOPES.listaInterna`. */
import { DESCONOCIDO, tieneValor } from './modelo'
import { TOPES } from './documento'
import type { Actividad, Fase } from './tipos'

/** `normal` de actividades.jsx:797: sin mayúsculas, sin tildes, recortado (no colapsa espacios internos). */
export const normal = (t: unknown): string => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

/** `vacioOPregunta` de actividades.jsx:300: vacío o «?» (desconocido). N/A cuenta como respuesta. */
export const vacioOPregunta = (v: unknown): boolean => v == null || v === '' || v === DESCONOCIDO

/** «2 actividades pasarán», «1 actividad pasará». */
export const plural = (n: number, uno: string, varios: string): string => n + ' ' + (n === 1 ? uno : varios)

/** Los entregables de las actividades de la fase que la fase aún no tiene (sin repetirse, sin tildes ni
 *  mayúsculas de por medio), en el orden de las actividades (actividades.jsx:832-833). */
export function entregablesDeActividades(propios: string[], acts: Pick<Actividad, 'entregable'>[]): string[] {
  const out: string[] = []
  acts.forEach(a => {
    const e = a.entregable
    if (tieneValor(e) && !propios.some(x => normal(x) === normal(e)) && !out.some(x => normal(x) === normal(e))) out.push(String(e))
  })
  return out
}

/** `setF` de actividades.jsx:812 para los entregables: por comas, recortado y sin vacíos; con el tope de la
 *  lista interna. `recortada` dice si algo no entró, para avisar. */
export function entregablesDeTexto(v: unknown): { items: string[]; recortada: boolean } {
  const items = String(v || '').split(',').map(x => x.trim()).filter(Boolean)
  return items.length > TOPES.listaInterna ? { items: items.slice(0, TOPES.listaInterna), recortada: true } : { items, recortada: false }
}

/** Cuánto se llenó cada lista de la pestaña: las fases (`lista`) y los entregables de una fase (`listaInterna`). */
export const fasesLlenas = (fases: Pick<Fase, 'id'>[]): boolean => fases.length >= TOPES.lista
export const entregablesLlenos = (f: Pick<Fase, 'entregables'>): boolean => (f.entregables || []).length >= TOPES.listaInterna
