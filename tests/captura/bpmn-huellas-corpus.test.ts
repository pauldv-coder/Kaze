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
   Fix round 1 de la 7.4b: regeneradas otra vez A PROPÓSITO, por lo mismo: los topes que eligió el usuario entre los
   puntos medidos (285 actividades, 30 decisiones de 4 salidas, 40 eventos por versión y 10 por actividad) dan otros
   documentos; los realistas al tope de actividades se quedan dentro de los de decisiones y eventos (`dentroDeTopes`).
   Las mismas tres no cambiaron. */

const huella = (d: ProcesoDoc, m: Version) => {
  const g = generarBPMN(d, m)
  const resto = g.xml ? { sinEsquivar: g.sinEsquivar, trabajo: g.trabajoRutas } : {}
  return {
    huella: createHash('sha256').update((g.xml ?? '') + '\n' + JSON.stringify(g.avisos) + '\n' + JSON.stringify(resto)).digest('hex').slice(0, 16),
    trabajo: g.xml ? g.trabajoRutas : null,
  }
}

const CORPUS: Record<string, { huella: string; trabajo: number | null }> = {
  '40 mensajes a pools externos casi iguales': { huella: '470c3268727dd1df', trabajo: 249_367 },
  '80 actividades con textos de 49 000 casi iguales': { huella: '013af30a1fd1b389', trabajo: 437_577 },
  '285 actividades con receptores de 8000': { huella: '4e50ae8306119cd0', trabajo: 3_003_244 },
  '285 actividades con nombres y responsables casi iguales': { huella: '1b2848edfc05ec74', trabajo: 3_000_034 },
  'ficha al tope (1000 de cada lista)': { huella: 'e8989dca2c81ca5d', trabajo: 243_705 },
  '14 250 formatos casi iguales': { huella: '1d1b9ed835851deb', trabajo: 3_003_244 },
  'diagrama al tope': { huella: '2075f3bbf2ceead8', trabajo: 3_003_685 },
  'decisiones y eventos con textos largos casi iguales': { huella: 'cd24769f41a4cdb9', trabajo: 3_008_790 },
  '285 actividades que usan lo que entregan todas': { huella: '106f880269ce7cc1', trabajo: 3_003_244 },
  'todo al tope (TOPES), con el diagrama guardado': { huella: '853a8fc11a408758', trabajo: 3_014_762 },
  'todo al tope, con textos de 50 000 en 10 actividades': { huella: '755c5ec2d8795be0', trabajo: 3_014_762 },
}

/** Los de bpmn-grandes.test.ts que no fijan su XML (el de una fase por actividad es «diagrama al tope» del corpus). */
const T = { actividades: TOPES.actividades, eventosPorActividad: 4, eventosPorVersion: TOPES.eventosPorVersion, decisiones: TOPES.decisiones,
  salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades }
const AL_TOPE: [string, CantidadesHostiles, { huella: string; trabajo: number | null }][] = [
  [T.actividades + ' actividades en una sola fase', { ...T, actividadesPorFase: T.actividades },
    { huella: 'dd64b373c9431c1f', trabajo: 3_003_685 }],
  ['40 actividades, ' + Math.ceil(TOPES.eventosPorVersion / TOPES.eventosPorActividad) + ' con ' + TOPES.eventosPorActividad + ' eventos cada una (los ' + TOPES.eventosPorVersion + ' de la versión)',
    { ...T, actividades: 40, eventosPorActividad: TOPES.eventosPorActividad, roles: 40, actividadesPorFase: 1 },
    { huella: '3dc9454508d51fd1', trabajo: 3_001_090 }],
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
