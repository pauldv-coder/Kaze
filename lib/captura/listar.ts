/* Lógica pura del paso «1 · Listar y agrupar». Port de lo que `TabActividades` y `VistaListar`
   (reference/captura/prototipo/src/actividades.jsx:77-158) y `ModalPegar` (tabs.jsx:412-424) hacen sin tocar
   la interfaz: `usosDe` y `porcentaje` (actividades.jsx:78-79), la cuenta de datos de `TabActividades` (84) y
   la limpieza de las líneas pegadas (tabs.jsx:416). Lo nuevo es de los topes (spec §5.3): una versión admite
   hasta `TOPES.actividades` actividades, y lo que se pegue de más se queda fuera con un aviso. */
import { completitud } from './modelo'
import { TOPES } from './documento'
import type { Version } from './tipos'

/** `porcentaje` de actividades.jsx:79. */
export const porcentaje = (a: number, b: number): number => (b ? Math.round((100 * a) / b) : 0)

/** `usosDe` de actividades.jsx:78: cuántas decisiones salen de la actividad o llegan a ella. */
export const usosDe = (m: Pick<Version, 'decisiones'>, clave: string): number =>
  m.decisiones.filter(d => d.origen === clave || d.salidas.some(x => x.destino === clave)).length

/** La cuenta de `TabActividades` (actividades.jsx:84): datos respondidos y total, sumados en todas las fichas. */
export function datosDe(m: Pick<Version, 'actividades'>): { resp: number; total: number } {
  return Object.values(m.actividades).reduce((t, a) => { const c = completitud(a); t.resp += c.resp; t.total += c.total; return t }, { resp: 0, total: 0 })
}

/** Una línea pegada sin su viñeta ni su numeración (tabs.jsx:416; la misma regla que el alta del tablero). */
export const limpiarLinea = (s: string): string => s.replace(/^\s*(?:[-*•·]|\d+[.)-])\s*/, '').trim()
/** Una actividad por línea no vacía (tabs.jsx:416). */
export const lineasDe = (texto: string): string[] => texto.split(/\r?\n/).map(limpiarLinea).filter(Boolean)

/** «+ Agregar actividad» y «Pegar lista» se apagan con la versión llena, y lo dicen en su `title`. */
export const actividadesLlenas = (m: Pick<Version, 'actividades'>): boolean => Object.keys(m.actividades).length >= TOPES.actividades
export const TITULO_TOPE_ACTIVIDADES = 'Hasta ' + TOPES.actividades + ' actividades'
/** El aviso cuando lo pegado no cabe entero: como el de los entregables de una fase (Task 4.8), nombra la lista. */
export const AVISO_TOPE_ACTIVIDADES = '«Actividades» admite hasta ' + TOPES.actividades + ': se agregaron las primeras.'

/** Los nombres que caben en la versión, en orden: los primeros hasta llenar `TOPES.actividades`. Cada nombre
 *  queda en `TOPES.texto`, como lo dejaría el `maxLength` de un campo (al pegar varias líneas en el tablero el
 *  campo no interviene). `recortada` dice si alguno se quedó fuera, para avisar. */
export function nombresQueCaben(m: Pick<Version, 'actividades'>, nombres: string[]): { nombres: string[]; recortada: boolean } {
  const libres = Math.max(0, TOPES.actividades - Object.keys(m.actividades).length)
  const cortos = nombres.map(n => n.slice(0, TOPES.texto))
  return cortos.length > libres ? { nombres: cortos.slice(0, libres), recortada: true } : { nombres: cortos, recortada: false }
}
