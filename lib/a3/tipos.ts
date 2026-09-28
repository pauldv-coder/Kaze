// Forma de projects.a3_content (spec §3.2) y de las herramientas del paso 4 (spec §6).
import type { Categoria6M, Icono, IdGenerica } from './catalogo'

export const CMS = ['C1', 'C2', 'C3', 'C4', 'C5'] as const
export type Cm = (typeof CMS)[number]
export const DIFICULTADES = ['Baja', 'Media', 'Alta'] as const
export type Dificultad = (typeof DIFICULTADES)[number]
export const IMPACTOS = ['Alto', 'Medio', 'Bajo'] as const
export type Impacto = (typeof IMPACTOS)[number]
export const TIPOS_CAMBIO = ['igual', 'nuevo', 'modificado', 'eliminado'] as const
export type TipoCambio = (typeof TIPOS_CAMBIO)[number]

export type DatoGeneral = { icono: Icono; etiqueta: string; valor: string }
export type ActividadFlujo = { etiqueta: string; kpiId: string | null }
export type Contexto = {
  descripcion: string
  generales: DatoGeneral[]
  flujo: { inicio: string; actividades: ActividadFlujo[]; fin: string }
}

export type MetricaActual = { etiqueta: string; valor: string; unidad: string; dolor: string }
export type Actual = { metricas: MetricaActual[]; flujo: { etiqueta: string; problema: boolean }[] }

export type Meta = { objetivo: string; fecha: string | null }

export type DatosPorques = { problema: string; porques: string[]; causaRaiz: string }
export type DatosIshikawa = { efecto: string; categorias: { nombre: Categoria6M; causas: string[] }[]; conclusion: string }
export type DatosPareto = { filas: { causa: string; n: number | null }[] }
export type EtapaVsm = {
  nombre: string
  ct: number | null      // tiempo de ciclo, min
  co: number | null      // cambio de formato, min
  disp: number | null    // disponibilidad, %
  espera: number | null  // inventario / espera, días
  ca: number | null      // calidad a la primera, %
  cuello: boolean
}
export type EstadoVsm = { proveedor: string; cliente: string; control: string; infoElectronica: boolean; takt: number | null; etapas: EtapaVsm[] }
export type DatosVsm = { vista: 'actual' | 'futuro'; actual: EstadoVsm; futuro: EstadoVsm }
export type DatosGenerica = { objetivo: string; filas: { campo: string; dato: string }[]; hallazgos: string; conclusion: string }

export type Herramienta =
  | { clave: string; toolId: 'cincoporques'; datos: DatosPorques }
  | { clave: string; toolId: 'ishikawa'; datos: DatosIshikawa }
  | { clave: string; toolId: 'pareto'; datos: DatosPareto }
  | { clave: string; toolId: 'vsm'; datos: DatosVsm }
  | { clave: string; toolId: IdGenerica; datos: DatosGenerica }

export type Analisis = { herramientas: Herramienta[] }

export type Propuesta = {
  id: string
  nombre: string
  resultado: string
  dificultad: Dificultad
  impacto: Impacto
  cm: Cm
  alPlan: boolean
}
export type Contramedidas = {
  titulos: Partial<Record<Cm, string>>
  propuestas: Propuesta[]
  flujoFuturo: { etiqueta: string; cambio: TipoCambio }[]
}

export type ContenidoPorPaso = { 1: Contexto; 2: Actual; 3: Meta; 4: Analisis; 5: Contramedidas }
