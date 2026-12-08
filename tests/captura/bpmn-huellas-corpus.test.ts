import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import * as M from '@/lib/captura/modelo'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { corpusHostil } from './_corpus-hostil'
import { procesoHostil, type CantidadesHostiles } from './_procesos-grandes'
import { TOPES } from '@/lib/captura/documento'
import type { ProcesoDoc, Version } from '@/lib/captura/tipos'

/* El diagrama de los documentos hostiles queda fijo (spec §5.3). Las optimizaciones del enrutado (arrays
   tipados en el A*, Task 5.1) no cambian el resultado: XML, avisos, conectores «sin esquivar» y trabajo
   gastado, en las unidades del presupuesto. Si una optimización futura cambia alguno, esta prueba lo dice;
   si el cambio es a propósito (otro trazado), se actualizan las huellas sabiéndolo. Las piezas de cada huella
   (XML, avisos, sinEsquivar y trabajo) son las mismas con el código de antes de los arrays tipados (03ae3d0).
   Task 7.4b: huellas regeneradas A PROPÓSITO. Los topes bajaron (250 actividades, 50 decisiones de 4 salidas, 50 eventos
   por versión, 10 notas) y el corpus sale de la tabla de TOPES: son otros documentos (más pequeños), no otro trazado. Las
   que no dependen de esos topes («80 actividades con textos…», «ficha al tope», el hostil de 300 × 5) no cambiaron.
   Fix round 1 de la 7.4b: regeneradas otra vez A PROPÓSITO, por lo mismo: los topes del punto medio medido (290
   actividades, 30 decisiones de 4 salidas, 30 eventos por versión y 10 por actividad) dan otros documentos; los realistas
   al tope de actividades se quedan dentro de los de decisiones y eventos (`dentroDeTopes`). Las mismas tres no cambiaron. */

const huella = (d: ProcesoDoc, m: Version) => {
  const g = generarBPMN(d, m)
  const resto = g.xml ? { sinEsquivar: g.sinEsquivar, trabajo: g.trabajoRutas } : {}
  return {
    huella: createHash('sha256').update((g.xml ?? '') + '\n' + JSON.stringify(g.avisos) + '\n' + JSON.stringify(resto)).digest('hex').slice(0, 16),
    trabajo: g.xml ? g.trabajoRutas : null,
  }
}

const CORPUS: Record<string, { huella: string; trabajo: number | null }> = {
  '30 mensajes a pools externos casi iguales': { huella: '82e094e748135339', trabajo: 249_136 },
  '80 actividades con textos de 49 000 casi iguales': { huella: '013af30a1fd1b389', trabajo: 437_577 },
  '290 actividades con receptores de 8000': { huella: '49d91d57da533964', trabajo: 3_003_098 },
  '290 actividades con nombres y responsables casi iguales': { huella: '11f74f6172ebf43b', trabajo: 3_001_188 },
  'ficha al tope (1000 de cada lista)': { huella: 'e8989dca2c81ca5d', trabajo: 243_705 },
  '14 500 formatos casi iguales': { huella: 'de3f4ebb4491c01f', trabajo: 3_003_098 },
  'diagrama al tope': { huella: '758d497db800618f', trabajo: 3_003_529 },
  'decisiones y eventos con textos largos casi iguales': { huella: 'b9a05c0d2913de8a', trabajo: 3_004_538 },
  '290 actividades que usan lo que entregan todas': { huella: '1a6e0437758ca396', trabajo: 3_003_098 },
  'todo al tope (TOPES), con el diagrama guardado': { huella: 'dabe72cf5b0a4f73', trabajo: 3_009_566 },
  'todo al tope, con textos de 50 000 en 10 actividades': { huella: '155968eed479781d', trabajo: 3_009_566 },
}

/** Los de bpmn-grandes.test.ts que no fijan su XML (el de una fase por actividad es «diagrama al tope» del corpus). */
const T = { actividades: TOPES.actividades, eventosPorActividad: 4, eventosPorVersion: TOPES.eventosPorVersion, decisiones: TOPES.decisiones,
  salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades }
const AL_TOPE: [string, CantidadesHostiles, { huella: string; trabajo: number | null }][] = [
  [T.actividades + ' actividades en una sola fase', { ...T, actividadesPorFase: T.actividades },
    { huella: '07f925d1c30a9c9c', trabajo: 3_003_529 }],
  ['40 actividades, ' + Math.ceil(TOPES.eventosPorVersion / TOPES.eventosPorActividad) + ' con ' + TOPES.eventosPorActividad + ' eventos cada una (los ' + TOPES.eventosPorVersion + ' de la versión)',
    { ...T, actividades: 40, eventosPorActividad: TOPES.eventosPorActividad, roles: 40, actividadesPorFase: 1 },
    { huella: '0cec881b19c1a1e4', trabajo: 3_001_082 }],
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
