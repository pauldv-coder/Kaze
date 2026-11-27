import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import * as M from '@/lib/captura/modelo'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { corpusHostil } from './_corpus-hostil'
import { procesoHostil, type CantidadesHostiles } from './_procesos-grandes'
import type { ProcesoDoc, Version } from '@/lib/captura/tipos'

/* El diagrama de los documentos hostiles queda fijo (spec §5.3). Las optimizaciones del enrutado (arrays
   tipados en el A*, Task 5.1) no cambian el resultado: XML, avisos, conectores «sin esquivar» y trabajo
   gastado, en las unidades del presupuesto. Si una optimización futura cambia alguno, esta prueba lo dice;
   si el cambio es a propósito (otro trazado), se actualizan las huellas sabiéndolo. Las piezas de cada huella
   (XML, avisos, sinEsquivar y trabajo) son las mismas con el código de antes de los arrays tipados (03ae3d0). */

const huella = (d: ProcesoDoc, m: Version) => {
  const g = generarBPMN(d, m)
  const resto = g.xml ? { sinEsquivar: g.sinEsquivar, trabajo: g.trabajoRutas } : {}
  return {
    huella: createHash('sha256').update((g.xml ?? '') + '\n' + JSON.stringify(g.avisos) + '\n' + JSON.stringify(resto)).digest('hex').slice(0, 16),
    trabajo: g.xml ? g.trabajoRutas : null,
  }
}

const CORPUS: Record<string, { huella: string; trabajo: number | null }> = {
  '2000 mensajes a pools externos casi iguales': { huella: '58350cf0c898a913', trabajo: 3_027_910 },
  '80 actividades con textos de 49 000 casi iguales': { huella: '013af30a1fd1b389', trabajo: 437_577 },
  '500 actividades con receptores de 8000': { huella: '6e87b55e34c8ab83', trabajo: 3_017_984 },
  '500 actividades con nombres y responsables casi iguales': { huella: '7f3a217ffbc3c31b', trabajo: 3_015_249 },
  'ficha al tope (1000 de cada lista)': { huella: 'e8989dca2c81ca5d', trabajo: 243_705 },
  '25 000 formatos casi iguales': { huella: 'fd43717f567a2b67', trabajo: 3_017_984 },
  'diagrama al tope': { huella: 'a778ea5ecc33fa80', trabajo: 3_242_205 },
  'decisiones y eventos con textos largos casi iguales': { huella: '943f6fc0c0d5263b', trabajo: 3_265_183 },
  '500 actividades que usan lo que entregan todas': { huella: '58c9393d831342fb', trabajo: 3_017_984 },
  'todo al tope (TOPES), con el diagrama guardado': { huella: 'b51d439783c867f0', trabajo: 3_297_999 },
  'todo al tope, con textos de 50 000 en 10 actividades': { huella: '8a83d26b3f21c445', trabajo: 3_297_999 },
}

/** Los de bpmn-grandes.test.ts que no fijan su XML (el de 500 fases es «diagrama al tope» del corpus). */
const AL_TOPE: [string, CantidadesHostiles, { huella: string; trabajo: number | null }][] = [
  ['500 actividades en una sola fase',
    { actividades: 500, eventosPorActividad: 4, decisiones: 500, salidasPorDecision: 20, roles: 500, actividadesPorFase: 500 },
    { huella: '22979385c66565dc', trabajo: 3_242_205 }],
  ['40 actividades con 50 eventos cada una',
    { actividades: 40, eventosPorActividad: 50, decisiones: 40, salidasPorDecision: 20, roles: 40, actividadesPorFase: 1 },
    { huella: '9c367799b9ea2be8', trabajo: 3_081_683 }],
  ['300 actividades × 5 eventos, 150 decisiones de 5 salidas, 100 roles',
    { actividades: 300, eventosPorActividad: 5, decisiones: 150, salidasPorDecision: 5, roles: 100 },
    { huella: 'ce35ef4cf280826b', trabajo: 3_070_048 }],
]

describe('huellas del diagrama de los documentos hostiles', () => {
  it('cada documento del corpus tiene su huella', () => {
    expect(corpusHostil().map(([n]) => n).sort()).toEqual(Object.keys(CORPUS).sort())
  }, 120_000)
  it.each(corpusHostil())('%s', (n, d) => {
    const vista = M.conInfoDeVersiones(d, { asis: { numero: 1, estado: 'borrador' }, tobe: null })
    expect(huella(vista, vista.versiones.asis)).toEqual(CORPUS[n])
  }, 120_000)
  it.each(AL_TOPE)('al tope · %s', (_, c, esperada) => {
    const d = procesoHostil(c)
    expect(huella(d, d.versiones.asis)).toEqual(esperada)
  }, 120_000)
})
