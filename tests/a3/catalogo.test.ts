import { describe, it, expect } from 'vitest'
import { CATALOGO, CAT_ORDER, CATEGORIAS_6M, ICONOS, esIcono, esIdGenerica, esIdHerramienta, itemCatalogo } from '@/lib/a3/catalogo'

describe('catálogo (proto:1383-1407)', () => {
  it('23 herramientas: 4 con editor propio y 19 genéricas', () => {
    expect(CATALOGO).toHaveLength(23)
    expect(CATALOGO.filter(c => c.kind !== 'generic').map(c => c.id)).toEqual(['cincoporques', 'ishikawa', 'pareto', 'vsm'])
    expect(CATALOGO.filter(c => c.kind === 'generic')).toHaveLength(19)
  })
  it('ids únicos y categorías del orden del prototipo', () => {
    expect(new Set(CATALOGO.map(c => c.id)).size).toBe(23)
    for (const c of CATALOGO) expect(CAT_ORDER).toContain(c.cat)
    // El selector del paso 4 agrupa por CAT_ORDER y respeta el orden del array (§6).
    expect(CAT_ORDER).toEqual(['Causa raíz', 'Lean / flujo', 'Estadística', 'Calidad'])
    expect(CATALOGO.filter(c => c.cat === 'Estadística').map(c => c.id)).toEqual(['anova', 'doe', 'hipotesis', 'regresion'])
    expect(CATALOGO.filter(c => c.cat === 'Calidad').map(c => c.id)).toEqual(['fmea', 'jidoka', 'pokayoke', 'tpm'])
  })
  it('búsqueda y guardas', () => {
    expect(itemCatalogo('vsm')?.nombre).toBe('Value Stream Mapping')
    expect(itemCatalogo('nada')).toBeUndefined()
    expect(esIdHerramienta('kanban')).toBe(true)
    expect(esIdHerramienta(3)).toBe(false)
    expect(esIdGenerica('kanban')).toBe(true)
    expect(esIdGenerica('pareto')).toBe(false)
  })
  it('12 iconos fijos y las 6M', () => {
    expect(ICONOS).toHaveLength(12)
    expect(esIcono('🏢')).toBe(true)
    expect(esIcono('💀')).toBe(false)
    expect(CATEGORIAS_6M).toEqual(['Método', 'Mano de obra', 'Medición', 'Material / dato', 'Máquina / sistema', 'Entorno'])
  })
})
