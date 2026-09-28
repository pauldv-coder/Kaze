// Catálogo del paso 4 (spec §6), copiado de proto:1383-1407. En código, no en la base.

export const CAT_ORDER = ['Causa raíz', 'Lean / flujo', 'Estadística', 'Calidad'] as const
export type CategoriaHerramienta = (typeof CAT_ORDER)[number]
export type KindHerramienta = 'whys' | 'ishikawa' | 'pareto' | 'vsm' | 'generic'

type Item = { id: string; kind: KindHerramienta; cat: CategoriaHerramienta; icono: string; nombre: string; desc: string }

export const CATALOGO = [
  { id: 'cincoporques', kind: 'whys', cat: 'Causa raíz', icono: '5?', nombre: '5 Por qués', desc: 'Cadena causal hasta la causa raíz.' },
  { id: 'ishikawa', kind: 'ishikawa', cat: 'Causa raíz', icono: '⤙', nombre: 'Diagrama de Ishikawa', desc: 'Causas agrupadas por categoría (6M).' },
  { id: 'pareto', kind: 'pareto', cat: 'Causa raíz', icono: '▦', nombre: 'Análisis de Pareto', desc: 'Las pocas causas vitales, priorizadas.' },
  { id: 'a3', kind: 'generic', cat: 'Causa raíz', icono: 'A3', nombre: 'A3 (Resolución de problemas)', desc: 'Estructura de resolución en una página.' },
  { id: 'vsm', kind: 'vsm', cat: 'Lean / flujo', icono: '⇶', nombre: 'Value Stream Mapping', desc: 'Flujo de valor con tiempos y esperas.' },
  { id: 'cincos', kind: 'generic', cat: 'Lean / flujo', icono: '5S', nombre: '5S', desc: 'Orden y estandarización del puesto.' },
  { id: 'celulas', kind: 'generic', cat: 'Lean / flujo', icono: 'CM', nombre: 'Células de Manufactura', desc: 'Reorganiza el flujo en células.' },
  { id: 'heijunka', kind: 'generic', cat: 'Lean / flujo', icono: 'HJ', nombre: 'Heijunka', desc: 'Nivelación de la carga de trabajo.' },
  { id: 'hoshin', kind: 'generic', cat: 'Lean / flujo', icono: 'HK', nombre: 'Hoshin Kanri', desc: 'Despliegue de objetivos estratégicos.' },
  { id: 'jit', kind: 'generic', cat: 'Lean / flujo', icono: 'JIT', nombre: 'JIT (Just in Time)', desc: 'Producir lo justo, cuando se necesita.' },
  { id: 'kanban', kind: 'generic', cat: 'Lean / flujo', icono: 'KB', nombre: 'Kanban', desc: 'Señal visual que regula el flujo.' },
  { id: 'kaizen', kind: 'generic', cat: 'Lean / flujo', icono: 'KZ', nombre: 'Kaizen (Eventos)', desc: 'Evento de mejora rápida y enfocada.' },
  { id: 'muda', kind: 'generic', cat: 'Lean / flujo', icono: 'MU', nombre: 'Muda (Desperdicios)', desc: 'Identifica los 8 desperdicios.' },
  { id: 'smed', kind: 'generic', cat: 'Lean / flujo', icono: 'SM', nombre: 'SMED (Cambio rápido)', desc: 'Reduce el tiempo de setup.' },
  { id: 'takt', kind: 'generic', cat: 'Lean / flujo', icono: 'TT', nombre: 'Takt Time', desc: 'Ritmo de la demanda del cliente.' },
  { id: 'anova', kind: 'generic', cat: 'Estadística', icono: 'AV', nombre: 'ANOVA (Análisis de varianza)', desc: 'Compara medias de varios grupos.' },
  { id: 'doe', kind: 'generic', cat: 'Estadística', icono: 'DOE', nombre: 'Diseño de Experimentos (DOE)', desc: 'Prueba factores e interacciones.' },
  { id: 'hipotesis', kind: 'generic', cat: 'Estadística', icono: 'PH', nombre: 'Pruebas de Hipótesis', desc: 'Contrasta una afirmación con datos.' },
  { id: 'regresion', kind: 'generic', cat: 'Estadística', icono: 'RG', nombre: 'Regresión (Lineal)', desc: 'Relación entre variables.' },
  { id: 'fmea', kind: 'generic', cat: 'Calidad', icono: 'FM', nombre: 'FMEA (AMFE)', desc: 'Modos de fallo, efectos y riesgo.' },
  { id: 'jidoka', kind: 'generic', cat: 'Calidad', icono: 'JD', nombre: 'Jidoka (Autonomación)', desc: 'Detener ante el defecto.' },
  { id: 'pokayoke', kind: 'generic', cat: 'Calidad', icono: 'PY', nombre: 'Poka-Yoke', desc: 'A prueba de error: previene el defecto.' },
  { id: 'tpm', kind: 'generic', cat: 'Calidad', icono: 'TPM', nombre: 'TPM (Mant. productivo total)', desc: 'Mantenimiento que evita paradas.' },
] as const satisfies readonly Item[]

export type EntradaCatalogo = (typeof CATALOGO)[number]
export type IdHerramienta = EntradaCatalogo['id']
export type IdGenerica = Extract<EntradaCatalogo, { kind: 'generic' }>['id']

const POR_ID = new Map<string, EntradaCatalogo>(CATALOGO.map(c => [c.id, c]))

/** Con un id ya probado (`esIdHerramienta`) devuelve la entrada, sin `undefined` ni `!` en quien llama. */
export function itemCatalogo(id: IdHerramienta): EntradaCatalogo
export function itemCatalogo(id: string): EntradaCatalogo | undefined
export function itemCatalogo(id: string): EntradaCatalogo | undefined {
  return POR_ID.get(id)
}
export function esIdHerramienta(v: unknown): v is IdHerramienta {
  return typeof v === 'string' && POR_ID.has(v)
}
export function esIdGenerica(v: unknown): v is IdGenerica {
  return esIdHerramienta(v) && POR_ID.get(v)!.kind === 'generic'
}

/** Iconos de los datos generales del paso 1 (proto:1410). Ojo: ⏱️, 🗂️ y ⚠️ llevan un selector de
 *  variación (U+FE0F) invisible; `esIcono` compara los codepoints exactos, así que el glifo «pelado»
 *  escrito a mano en una semilla o fixture NO es el mismo icono y el normalizador lo descarta. */
export const ICONOS = ['🏢', '👥', '🔁', '🏦', '🧾', '⏱️', '📉', '💸', '📊', '🗂️', '✅', '⚠️'] as const
export type Icono = (typeof ICONOS)[number]
export function esIcono(v: unknown): v is Icono {
  return typeof v === 'string' && (ICONOS as readonly string[]).includes(v)
}

/** Las 6M del Ishikawa, fijas y en este orden (proto:1666). */
export const CATEGORIAS_6M = ['Método', 'Mano de obra', 'Medición', 'Material / dato', 'Máquina / sistema', 'Entorno'] as const
export type Categoria6M = (typeof CATEGORIAS_6M)[number]
