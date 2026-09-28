// Normalizador del paso 4 (spec §4.7 y §6). Se aplica en el servidor antes de guardar y al leer.
import { CATEGORIAS_6M, esIdGenerica, esIdHerramienta, itemCatalogo, type IdHerramienta } from './catalogo'
import type {
  Analisis, DatosGenerica, DatosIshikawa, DatosPareto, DatosPorques, DatosVsm, EstadoVsm, EtapaVsm, Herramienta,
} from './tipos'
import { booleano, corto, decimal, largo, lista, objeto, texto } from './texto'

export const TOPES_ANALISIS = { herramientas: 12, porques: 5, causas: 10, filasPareto: 20, etapas: 20, filasGenerica: 20 } as const

function noNegativo(v: unknown): number | null {
  const n = decimal(v)
  return n === null || n < 0 ? null : n
}

function porques(raw: unknown): DatosPorques {
  const o = objeto(raw)
  const ps = lista(o.porques, TOPES_ANALISIS.porques, x => (typeof x === 'string' ? largo(x) : null))
  return { problema: largo(o.problema), porques: ps.length ? ps : [''], causaRaiz: largo(o.causaRaiz) }
}

function ishikawa(raw: unknown): DatosIshikawa {
  const o = objeto(raw)
  const cats = Array.isArray(o.categorias) ? o.categorias.map(objeto) : []
  return {
    efecto: largo(o.efecto),
    categorias: CATEGORIAS_6M.map(nombre => {
      const c = cats.find(x => x.nombre === nombre)
      const causas = lista(c?.causas, TOPES_ANALISIS.causas, x => (typeof x === 'string' ? corto(x) : null))
      return { nombre, causas: causas.length ? causas : [''] }
    }),
    conclusion: largo(o.conclusion),
  }
}

function pareto(raw: unknown): DatosPareto {
  const filas = lista(objeto(raw).filas, TOPES_ANALISIS.filasPareto, x => {
    const f = objeto(x)
    return { causa: corto(f.causa), n: noNegativo(f.n) }
  })
  return { filas: filas.length ? filas : [{ causa: '', n: null }] }
}

export function etapaVsmVacia(): EtapaVsm {
  return { nombre: '', ct: null, co: null, disp: null, espera: null, ca: null, cuello: false }
}
export function estadoVsmVacio(): EstadoVsm {
  return { proveedor: '', cliente: '', control: '', infoElectronica: false, takt: null, etapas: [etapaVsmVacia(), etapaVsmVacia(), etapaVsmVacia()] }
}

function estadoVsm(raw: unknown): EstadoVsm {
  const o = objeto(raw)
  if (Object.keys(o).length === 0) return estadoVsmVacio()
  return {
    proveedor: corto(o.proveedor),
    cliente: corto(o.cliente),
    control: corto(o.control),
    infoElectronica: booleano(o.infoElectronica),
    takt: noNegativo(o.takt),
    etapas: lista(o.etapas, TOPES_ANALISIS.etapas, x => {
      const e = objeto(x)
      return {
        nombre: corto(e.nombre), ct: noNegativo(e.ct), co: noNegativo(e.co), disp: noNegativo(e.disp),
        espera: noNegativo(e.espera), ca: noNegativo(e.ca), cuello: booleano(e.cuello),
      }
    }),
  }
}

function vsm(raw: unknown): DatosVsm {
  const o = objeto(raw)
  return { vista: o.vista === 'futuro' ? 'futuro' : 'actual', actual: estadoVsm(o.actual), futuro: estadoVsm(o.futuro) }
}

function generica(raw: unknown): DatosGenerica {
  const o = objeto(raw)
  const filas = lista(o.filas, TOPES_ANALISIS.filasGenerica, x => {
    const f = objeto(x)
    return { campo: corto(f.campo), dato: corto(f.dato) }
  })
  return { objetivo: largo(o.objetivo), filas: filas.length ? filas : [{ campo: '', dato: '' }], hallazgos: largo(o.hallazgos), conclusion: largo(o.conclusion) }
}

export function normalizarHerramienta(raw: unknown, clave: string): Herramienta | null {
  const o = objeto(raw)
  // La rama genérica primero: con la guarda, el toolId entra en el tipo sin cast (son 19 de las 23).
  if (esIdGenerica(o.toolId)) return { clave, toolId: o.toolId, datos: generica(o.datos) }
  if (!esIdHerramienta(o.toolId)) return null
  switch (itemCatalogo(o.toolId).kind) {
    case 'whys': return { clave, toolId: 'cincoporques', datos: porques(o.datos) }
    case 'ishikawa': return { clave, toolId: 'ishikawa', datos: ishikawa(o.datos) }
    case 'pareto': return { clave, toolId: 'pareto', datos: pareto(o.datos) }
    case 'vsm': return { clave, toolId: 'vsm', datos: vsm(o.datos) }
    default: return null // 'generic' ya salió arriba
  }
}

export function claveNueva(existentes: readonly string[]): string {
  let i = 1
  while (existentes.includes(`h${i}`)) i++
  return `h${i}`
}

export function normalizarAnalisis(raw: unknown): Analisis {
  const vistas: string[] = []
  const herramientas = lista(objeto(raw).herramientas, TOPES_ANALISIS.herramientas, x => {
    let clave = texto(objeto(x).clave, 40)
    if (clave === '' || vistas.includes(clave)) clave = claveNueva(vistas)
    const h = normalizarHerramienta(x, clave)
    if (h) vistas.push(clave)
    return h
  })
  return { herramientas }
}

/** Herramienta recién añadida, con los valores iniciales del prototipo (defaultArtData, proto:1663). */
export function herramientaNueva(toolId: IdHerramienta, clave: string): Herramienta {
  const kind = itemCatalogo(toolId).kind
  const datos =
    kind === 'whys' ? { porques: ['', '', ''] }
    : kind === 'pareto' ? { filas: [{}, {}, {}] }
    : kind === 'generic' ? { filas: [{}, {}] }
    : {}
  return normalizarHerramienta({ toolId, datos }, clave)!
}
