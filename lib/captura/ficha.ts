/* Lógica pura de «2 · Caracterizar» (la ficha de una actividad). Port de lo que la ficha del prototipo hace sin
   tocar la interfaz (reference/captura/prototipo/src/actividades.jsx): la agrupación de las ramas del relato
   (`Relato`, 32-38) y `tamanoLegible` (archivos.js:88-92). Lo nuevo, de la Task 4.10:
   - Lo que el documento no admite, la ficha no lo guarda (spec §5.3): el prototipo guardaba lo que leyera el
     campo, y un texto en un campo numérico (o «?» en «Cuánto») daba `estructura` y paraba TODOS los
     guardados siguientes. `numeroDeFicha` y `duracionDeEvento` dicen si el valor entra.
   - Los topes de cantidad de la ficha (eventos, formatos, decisiones, salidas): el «agregar» se apaga y su
     `title` nombra la lista, como en el tablero y en el Resumen.
   - `enlaceAbrible`: solo un http(s) se abre desde «Abrir enlace». El enlace de un formato es texto libre del
     documento, y un `javascript:` en un `href` se ejecutaría al pulsarlo. */
import { TOPES } from './documento'
import { esNumero, finito } from './leer'
import { revisarDecision, type ActividadSecuenciada, type DecisionRevisar } from './secuencia'
import type { Parrafo, PasoNarrado } from './narrador'
import type { Actividad, Decision, Numero, Version } from './tipos'

/** `tamanoLegible` de archivos.js:88-92. */
export function tamanoLegible(b: number): string {
  if (!(b > 0)) return '0 KB'
  if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + ' KB'
  return (b / (1024 * 1024)).toFixed(1).replace('.', ',') + ' MB'
}

/** Lo que entra en el documento, o que no entra. */
export type Admitido<T> = { ok: true; valor: T } | { ok: false }

/** tProceso y tEspera (`Numero` de tipos.ts): un número finito, «?», N/A o vacío. */
export const numeroDeFicha = (v: unknown): Admitido<Numero> => (esNumero(v) ? { ok: true, valor: v } : { ok: false })

/** «Cuánto» de un evento (`Evento.n`): un número finito o vacío. «?» y N/A no: el documento no los admite. */
export const duracionDeEvento = (v: unknown): Admitido<number | null> =>
  v === null || finito(v) ? { ok: true, valor: v } : { ok: false }

/** El enlace, si se puede abrir sin riesgo (http o https); si no, null. */
export function enlaceAbrible(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null
  try {
    const u = new URL(v.trim())
    return u.protocol === 'http:' || u.protocol === 'https:' ? v.trim() : null
  } catch {
    return null
  }
}

/** Por qué no se agregan más eventos a la actividad (el `title` del botón), o null si caben. Cuentan los de la
 *  actividad y los de toda la versión: cada uno es una forma más del diagrama. */
export function topeEventos(m: Pick<Version, 'actividades'>, clave: string): string | null {
  const a = m.actividades[clave]
  if (a && (a.eventos || []).length >= TOPES.eventosPorActividad) return 'Hasta ' + TOPES.eventosPorActividad + ' eventos por actividad'
  let n = 0
  for (const x of Object.values(m.actividades)) n += (x.eventos || []).length
  return n >= TOPES.eventosPorVersion ? 'Hasta ' + TOPES.eventosPorVersion + ' eventos por versión' : null
}

export const topeFormatos = (a: Pick<Actividad, 'formatos'>): string | null =>
  (a.formatos || []).length >= TOPES.formatosPorActividad ? 'Hasta ' + TOPES.formatosPorActividad + ' formatos por actividad' : null

export const topeDecisiones = (m: Pick<Version, 'decisiones'>): string | null =>
  m.decisiones.length >= TOPES.decisiones ? 'Hasta ' + TOPES.decisiones + ' decisiones' : null

export const topeSalidas = (d: Pick<Decision, 'salidas'>): string | null =>
  d.salidas.length >= TOPES.salidasPorDecision ? 'Hasta ' + TOPES.salidasPorDecision + ' salidas por decisión' : null

/** Un bloque del relato de un paso: un párrafo, o las ramas seguidas de una decisión juntas en una lista.
 *  `k` es el índice del primer párrafo del bloque (la `key` de React). */
export type BloqueRelato = { tipo: 'ramas'; items: Parrafo[]; k: number } | (Parrafo & { k: number })

/** `Relato` de actividades.jsx:32-38: las ramas seguidas van juntas; lo demás, párrafo a párrafo. */
export function bloquesDelRelato(parrafos: Parrafo[]): BloqueRelato[] {
  const bloques: BloqueRelato[] = []
  parrafos.forEach((q, i) => {
    if (q.tipo === 'rama') {
      const ult = bloques[bloques.length - 1]
      if (ult && ult.tipo === 'ramas') ult.items.push(q)
      else bloques.push({ tipo: 'ramas', items: [q], k: i })
    } else bloques.push({ ...q, k: i })
  })
  return bloques
}

/** Con qué texto empieza «Tu texto para este paso» («Escribir mi propio texto», actividades.jsx:70): el
 *  automático del paso, o el nombre si no hay. Recortado a `TOPES.texto` (revisión de la 4.10): el automático
 *  junta varios campos de la ficha, cada uno de hasta ese tope, y se escribe sin pasar por el `maxLength` de un
 *  campo; uno más largo daba `estructura` y paraba todos los guardados siguientes. */
export const semillaDelRelato = (paso: Pick<PasoNarrado, 'automatico'>, nombre: string): string =>
  (paso.automatico || nombre).slice(0, TOPES.texto)

/** Los `aceptados` de una decisión tras «Mantener así» con los motivos `nuevos` (decisiones.jsx:92 los
 *  concatenaba): solo los que la revisión de la secuencia de ahora sigue reportando, sin repetir y hasta
 *  `TOPES.listaInterna`. Los ids llevan números de paso: sin limpiar, cada renumeración dejaba ids muertos que se
 *  acumulaban hasta pasar del tope y dar `estructura` (revisión de la 4.10). */
export function aceptadosAlMantener(d: DecisionRevisar, seq: ActividadSecuenciada[], nuevos: string[]): string[] {
  const vigentes = new Set(revisarDecision({ ...d, aceptados: [] }, seq).map(m => m.id))
  const out: string[] = []
  for (const id of (d.aceptados || []).concat(nuevos)) if (vigentes.has(id) && !out.includes(id)) out.push(id)
  return out.slice(0, TOPES.listaInterna)
}
