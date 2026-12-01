/* Task 5.3 · Qué XML exporta la pestaña Diagrama (`xmlParaExportar`): solo con la revisión lista y sin errores, y solo el
   del diagrama de la copia, la versión y las opciones que se ven, ya dibujado en el lienzo. Un XML viejo no se exporta. */
import { describe, expect, it } from 'vitest'
import { OPCIONES_LIENZO, xmlParaExportar, type EstadoRevision } from '@/lib/captura/bpmn/revision'

const proc = { p: 1 }
const lista: EstadoRevision = { tipo: 'lista', resultado: { errores: [], avisos: [] } }
const base = () => ({
  revision: lista, proc, version: 'asis' as const, op: { ...OPCIONES_LIENZO },
  diagrama: { xml: '<bpmn/>', proc, version: 'asis' as const, op: { ...OPCIONES_LIENZO } }, xmlEnLienzo: '<bpmn/>', lienzoLimpio: true,
})

describe('xmlParaExportar', () => {
  it('con todo al día, el XML del diagrama', () => {
    expect(xmlParaExportar(base())).toBe('<bpmn/>')
  })
  it('con errores, calculándose o con la revisión fallida, nada', () => {
    const error = { texto: 'x', ir: { tab: 'diagrama' as const }, ids: [] }
    expect(xmlParaExportar({ ...base(), revision: { tipo: 'lista', resultado: { errores: [error], avisos: [] } } })).toBeNull()
    expect(xmlParaExportar({ ...base(), revision: { tipo: 'calculando' } })).toBeNull()
    expect(xmlParaExportar({ ...base(), revision: { tipo: 'fallo' } })).toBeNull()
  })
  it('los avisos no bloquean', () => {
    const aviso = { texto: 'x', ir: { tab: 'diagrama' as const }, ids: [] }
    expect(xmlParaExportar({ ...base(), revision: { tipo: 'lista', resultado: { errores: [], avisos: [aviso] } } })).toBe('<bpmn/>')
  })
  it('un diagrama de otra copia, otra versión u otras opciones, o aún no dibujado en el lienzo, no se exporta', () => {
    const b = base()
    expect(xmlParaExportar({ ...b, diagrama: null })).toBeNull()
    expect(xmlParaExportar({ ...b, diagrama: { ...b.diagrama, xml: null } })).toBeNull()
    expect(xmlParaExportar({ ...b, proc: { p: 2 } })).toBeNull()
    expect(xmlParaExportar({ ...b, version: 'tobe' })).toBeNull()
    expect(xmlParaExportar({ ...b, op: { ...OPCIONES_LIENZO, fases: false } })).toBeNull()
    expect(xmlParaExportar({ ...b, xmlEnLienzo: '<viejo/>' })).toBeNull()
    expect(xmlParaExportar({ ...b, xmlEnLienzo: null })).toBeNull()
  })
  it('con un gesto sin guardar en el lienzo (o un nombre a medio escribir), nada: el SVG saldría del lienzo, no del XML', () => {
    expect(xmlParaExportar({ ...base(), lienzoLimpio: false })).toBeNull()
  })
})
