import { describe, it, expect } from 'vitest'
import * as D from 'docx'
import {
  aprobacionesDe, armarDocumento, cargarDocx, componerSvg, fichaDeFotografia, medidasDiagrama, nombreDocumento, origenFicha, planFranjas,
  planHojasFase, PAPELES, revisarDocumento, svgIcono, type SolicitudDocumento,
} from '@/lib/captura/word'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { armarFotografia } from '@/lib/captura/fotografia'
import { conInfoDeVersiones } from '@/lib/captura/modelo'
import { generarBPMN, type GeoBPMN } from '@/lib/captura/bpmn/generar'
import { lienzoDe } from '@/lib/captura/bpmn/revision'
import type { ProcesoVista } from '@/lib/captura/tipos'
import { leerEntradaZip, parrafosDocx, titulosDocx } from '../../e2e/_zip'
import { grandePrototipo, semillaPrototipo } from './_fixtures'

/* Task 6.3 · lib/captura/word.ts: lo puro del documento Word (documento.js del prototipo). Corre en Node con la
   librería `docx` de verdad (la misma que el navegador carga con `import('docx')`). */

const vista = (crudo: Record<string, unknown>, estado: 'borrador' | 'aprobado' = 'borrador'): ProcesoVista =>
  conInfoDeVersiones(documentoDesdePrototipo(crudo, {}), { asis: { numero: 1, estado }, tobe: null })
const semilla = () => vista(semillaPrototipo())
const geoDe = (p: ProcesoVista): GeoBPMN => {
  const g = generarBPMN(p, p.versiones.asis)
  if (!g.geo) throw new Error('sin diagrama')
  return g.geo
}
/** La caja del SVG que dibujaría bpmn-js: la del pool y los externos, con el margen de `medidasDiagrama`. */
const cajaDe = (geo: GeoBPMN) => { const m = medidasDiagrama(geo); return { x: geo.pool.x - 4, y: geo.pool.y - 4, w: m.w, h: m.h } }
async function xmlDe(doc: D.Document): Promise<string> {
  return leerEntradaZip(await D.Packer.toBuffer(doc), 'word/document.xml')!.toString('utf8')
}
const FECHA = '2026-11-30T17:00:00Z'

const solicitud = (extra: Partial<SolicitudDocumento> = {}): SolicitudDocumento => ({
  version: 'asis', numero: 1, estado: 'aprobada', remitente_nombre: 'Carmen Vidal', cerrada_at: '2026-11-20T15:00:00Z',
  personas: [
    { etapa: 'vobo', nombre: 'Marta Ríos', cargo: 'Analista contable', decision: 'aprobado', respondida_at: '2026-11-19T15:00:00Z' },
    { etapa: 'final', nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', decision: 'aprobado', respondida_at: '2026-11-20T15:00:00Z' },
    { etapa: 'final', nombre: 'Laura Gómez', cargo: null, decision: 'aprobado', respondida_at: '2026-11-20T15:00:00Z' },
  ],
  ...extra,
})

describe('cargarDocx', () => {
  it('carga la librería con import()', async () => {
    const L = await cargarDocx()
    expect(L.Document).toBe(D.Document)
  })
})

describe('nombreDocumento', () => {
  it('código, nombre y versión, sin caracteres que un sistema de archivos rechace', () => {
    const p = semilla()
    expect(nombreDocumento(p, p.versiones.asis, 'asis')).toBe('PR-CON-01 Conciliación bancaria mensual - As-Is v1')
    expect(nombreDocumento({ codigoDoc: null, nombre: 'A/B: "c"?' }, { numero: 3 }, 'tobe')).toBe('A B c - To-Be v3')
    expect(nombreDocumento({ codigoDoc: '', nombre: '' }, { numero: 1 }, 'asis')).toBe('Proceso - As-Is v1')
  })
})

describe('revisarDocumento', () => {
  it('cuenta la semilla y dice lo que conviene saber antes de exportar', () => {
    const p = semilla()
    const r = revisarDocumento(p, p.versiones.asis, geoDe(p))
    expect(r).toMatchObject({ actividades: 8, fases: 3, anexos: 2, conArchivo: 0 })
    expect(r.med).not.toBeNull()
    expect(r.notas).toContain('2 formatos no tienen archivo ni enlace: el anexo solo los nombra.')
    expect(r.notas.some(n => /«por confirmar»/.test(n))).toBe(true)
  })
  it('sin la geometría (el diagrama aún se calcula) no recomienda la hoja por fase', () => {
    const p = semilla()
    const r = revisarDocumento(p, p.versiones.asis, null)
    expect(r.med).toBeNull()
    expect(r.diagramaChico).toBe(false)
  })
  it('grande.json no se lee en una hoja: recomienda una hoja por fase', () => {
    const p = vista(grandePrototipo())
    const r = revisarDocumento(p, p.versiones.asis, geoDe(p))
    expect(r.actividades).toBe(35)
    expect(r.diagramaChico).toBe(true)
  })
  it('sin objetivo, alcance, proveedores ni código, lo dice', () => {
    const p = semilla()
    Object.assign(p, { objetivo: '', alcance: '', proveedores: [], codigoDoc: null })
    const r = revisarDocumento(p, p.versiones.asis, null)
    expect(r.notas.slice(0, 4)).toEqual([
      'Falta el objetivo: la sección 1 dirá «Por definir».',
      'Falta el alcance: la sección 2 dirá «alcance por definir».',
      'Sin proveedores: en el SIPOC salen solo los que se deducen de los mensajes externos. Agrégalos en el Resumen.',
      'Sin código del documento: agrégalo en el Resumen para la portada y el encabezado.',
    ])
  })
})

describe('fichaDeFotografia', () => {
  it('la ficha sale de la fotografía; las versiones y lo que la fotografía no guarda, del documento', () => {
    const p = semilla()
    const foto = armarFotografia(p, 'asis', 1)
    const cambiado = { ...p, objetivo: 'Otro', nombre: 'Otro nombre', referencias: [], participantes: p.participantes.slice(0, 1) }
    const f = fichaDeFotografia(cambiado, foto)
    expect(f.objetivo).toBe(p.objetivo)
    expect(f.nombre).toBe(p.nombre)
    expect(f.referencias).toEqual(p.referencias)
    expect(f.participantes).toBe(cambiado.participantes)
    expect(f.versiones).toBe(cambiado.versiones)
  })
})

describe('origenFicha', () => {
  const s = (id: string, o: Partial<{ version: 'asis' | 'tobe'; numero: number; estado: string }> = {}) => ({ id, version: 'asis' as const, numero: 1, estado: 'revision', ...o })
  it('la ficha viva si la versión no está bloqueada; si lo está, la solicitud de la que sale', () => {
    const lista = [s('ret', { estado: 'retirada' }), s('v2', { numero: 2 }), s('tobe', { version: 'tobe' }), s('abierta'), s('aprob', { numero: 3, estado: 'aprobada' })]
    expect(origenFicha(lista, 'asis', { numero: 1, estado: 'borrador' })).toEqual({ tipo: 'viva' })
    expect(origenFicha(lista, 'asis', { numero: 1, estado: 'cambios' })).toEqual({ tipo: 'viva' })
    // En revisión: la abierta de esa versión y número (no la retirada, ni la de otro número o del To-Be).
    expect(origenFicha(lista, 'asis', { numero: 1, estado: 'revision' })).toEqual({ tipo: 'solicitud', id: 'abierta' })
    expect(origenFicha(lista, 'tobe', { numero: 1, estado: 'revision' })).toEqual({ tipo: 'solicitud', id: 'tobe' })
    // Aprobada: la aprobada de ese número.
    expect(origenFicha(lista, 'asis', { numero: 3, estado: 'aprobado' })).toEqual({ tipo: 'solicitud', id: 'aprob' })
  })
  it('bloqueada sin su solicitud en la lista: `sin` (nunca la ficha viva en silencio)', () => {
    expect(origenFicha([], 'asis', { numero: 1, estado: 'revision' })).toEqual({ tipo: 'sin' })
    // Una abierta no sirve para una versión aprobada, ni una aprobada para una en revisión.
    expect(origenFicha([s('abierta')], 'asis', { numero: 1, estado: 'aprobado' })).toEqual({ tipo: 'sin' })
    expect(origenFicha([s('aprob', { estado: 'aprobada' })], 'asis', { numero: 1, estado: 'revision' })).toEqual({ tipo: 'sin' })
    expect(origenFicha([s('ret', { estado: 'retirada' })], 'asis', { numero: 1, estado: 'revision' })).toEqual({ tipo: 'sin' })
  })
})

describe('aprobacionesDe', () => {
  it('la aprobación de esa versión y número, y el historial de las aprobadas con sus cargos', () => {
    const v1 = solicitud()
    const v2 = solicitud({ numero: 2, cerrada_at: '2026-11-28T15:00:00Z', personas: [v1.personas[1]] })
    const abierta = solicitud({ numero: 3, estado: 'revision', cerrada_at: null })
    const tobe = solicitud({ version: 'tobe' })
    const a = aprobacionesDe([abierta, v2, tobe, v1], 'asis', 1)
    expect(a.aprobada).toEqual({ fecha: v1.cerrada_at, remitente: 'Carmen Vidal', etapas: [
      { tipo: 'vobo', personas: [{ nombre: 'Marta Ríos', cargo: 'Analista contable', estado: 'aprobado', fecha: '2026-11-19T15:00:00Z' }] },
      { tipo: 'final', personas: [
        { nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', estado: 'aprobado', fecha: '2026-11-20T15:00:00Z' },
        { nombre: 'Laura Gómez', cargo: null, estado: 'aprobado', fecha: '2026-11-20T15:00:00Z' },
      ] },
    ] })
    expect(a.historial).toEqual([
      { numero: 1, fecha: v1.cerrada_at, aprobadores: ['Rosa Álvarez (Jefe de contabilidad)', 'Laura Gómez'], vobo: ['Marta Ríos (Analista contable)'] },
      { numero: 2, fecha: v2.cerrada_at, aprobadores: ['Rosa Álvarez (Jefe de contabilidad)'], vobo: [] },
    ])
    // La v3 en revisión no tiene aprobación (solo las aprobadas cuentan); el historial es el mismo.
    expect(aprobacionesDe([abierta, v2, v1], 'asis', 3).aprobada).toBeNull()
    expect(aprobacionesDe([], 'asis', 1)).toEqual({ aprobada: null, historial: [] })
  })
})

describe('imágenes del diagrama', () => {
  it('componerSvg pone las vistas lado a lado y avisa entre franjas', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><defs><marker id="m"/></defs><rect width="100" height="50"/></svg>'
    const r = componerSvg(svg, [{ y: 0, h: 50, vistas: [{ x: 0, w: 20 }, { x: 40, w: 30 }] }, { y: 0, h: 50, vistas: [{ x: 0, w: 20 }, { x: 70, w: 30, separada: true }] }])
    expect(r).toMatchObject({ w: 64, h: 130 })
    expect(r.svg).toContain('<defs><marker id="m"/><g id="kzTodo"><rect width="100" height="50"/></g></defs>')
    expect(r.svg.match(/<use /g)).toHaveLength(4)
    expect(r.svg).toContain('El proceso continúa en la franja de abajo ↓')
  })
  it('planHojasFase: una hoja (o más tramos) por fase, de izquierda a derecha', () => {
    const p = semilla()
    const geo = geoDe(p)
    const hojas = planHojasFase(geo, cajaDe(geo), PAPELES.carta)
    expect(hojas.filter(h => h.parte === 1).map(h => h.indice)).toEqual([0, 1, 2])
    expect(hojas[0].pegado).toBe(true)
    for (let i = 1; i < hojas.length; i++) expect(hojas[i].x1).toBeGreaterThanOrEqual(hojas[i - 1].x1)
    expect(planHojasFase(null, cajaDe(geo), PAPELES.carta)).toEqual([])
  })
  it('planFranjas: la semilla cabe en una franja; grande.json va en varias', () => {
    const s = semilla()
    const gs = geoDe(s)
    expect(planFranjas(gs, cajaDe(gs), PAPELES.carta)).toBeNull()
    const g = vista(grandePrototipo())
    const gg = geoDe(g)
    const franjas = planFranjas(gg, cajaDe(gg), PAPELES.carta)!
    expect(franjas.length).toBeGreaterThan(1)
    expect(franjas[0].x1).toBe(gg.pool.x + gg.etqCarril)
    for (let i = 1; i < franjas.length; i++) expect(franjas[i].x1).toBe(franjas[i - 1].x2)
  })
  it('svgIcono dibuja los íconos de ICONOS_BPMN', () => {
    expect(svgIcono('persona')).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="16" height="16".*<circle cx="8" cy="4.9" r="2.7" fill="none"/)
    expect(svgIcono('nada')).toBeNull()
  })
})

describe('armarDocumento', () => {
  it('la semilla: portada, contenido y las siete secciones en su orden', async () => {
    const p = semilla()
    const g = lienzoDe(generarBPMN(p, p.versiones.asis))
    const xml = await xmlDe(armarDocumento(D, p, p.versiones.asis, 'asis', { fecha: FECHA, gen: g }))
    expect(titulosDocx(xml).filter(t => /^[12] /.test(t))).toEqual([
      '1 1. Objetivo', '1 2. Alcance', '1 3. SIPOC', '1 4. Diagrama del proceso',
      '1 5. El proceso paso a paso', '2 5.1 Fase 1: Preparación', '2 5.2 Fase 2: Cuadre', '2 5.3 Fase 3: Cierre',
      '1 6. Anexos', '2 6.1 Formatos', '2 6.2 Ficha técnica de las actividades', '1 7. Referencias',
    ])
    expect(titulosDocx(xml).filter(t => t.startsWith('3 '))).toHaveLength(8)
    const p0 = parrafosDocx(xml)
    expect(p0.slice(0, 2)).toEqual(['DOCUMENTO DEL PROCESO', 'Conciliación bancaria mensual'])
    expect(p0[p0.indexOf('Estado') + 1]).toBe('Borrador')
    expect(p0[p0.indexOf('Generado el') + 1]).toBe('30 nov 2026')
    expect(p0).not.toContain('Elaboró')
    expect(p0).not.toContain('Aprobaciones')
    expect(p0).toContain('El diagrama aparece cuando haya actividades ubicadas en fases.')
    // «Sigue con» lee los siguientes del diagrama.
    expect(p0.filter(t => t === 'Sigue con').length).toBeGreaterThan(0)
    // Carta, y las tres secciones: retrato, la hoja horizontal del diagrama y el cuerpo.
    expect(xml).toContain('w:w="12240"')
    expect((xml.match(/<w:sectPr/g) || []).length).toBe(3)
    expect(xml).toContain('w:orient="landscape"')
  })

  it('«Sigue con» lee los siguientes del diagrama (del worker: `lienzoDe` los trae)', async () => {
    const p = semilla()
    const gen = generarBPMN(p, p.versiones.asis)
    if (!gen.xml) throw new Error('sin diagrama')
    expect(lienzoDe(gen).siguientes).toEqual(gen.siguientes)
    const sigueCon = async (siguientes: Record<string, unknown>) => {
      const ps = parrafosDocx(await xmlDe(armarDocumento(D, p, p.versiones.asis, 'asis', { fecha: FECHA, gen: { siguientes: siguientes as never } })))
      return ps[ps.indexOf('Sigue con') + 1]
    }
    // ACT-01 sigue con ACT-02; si el diagrama dice que ahí se une con otras ramas o termina, el documento lo dice.
    expect(await sigueCon({})).toBe('ACT-02 · Cargar extracto al sistema contable')
    expect(await sigueCon({ a_descargar: { union: true, destino: null } })).toBe('Se une con las demás ramas y termina el proceso.')
    expect(await sigueCon({ a_descargar: { fin: true } })).toMatch(/^Termina el proceso/)
  })

  it('una versión aprobada: estado con fecha, «Elaboró», aprobaciones y «8. Control de cambios»', async () => {
    const p = vista(semillaPrototipo(), 'aprobado')
    const aps = aprobacionesDe([solicitud()], 'asis', 1)
    const xml = await xmlDe(armarDocumento(D, p, p.versiones.asis, 'asis', { fecha: FECHA, aprobaciones: aps }))
    const ps = parrafosDocx(xml)
    expect(ps[ps.indexOf('Estado') + 1]).toBe('Aprobado el 20 nov 2026')
    expect(ps[ps.indexOf('Elaboró') + 1]).toBe('Carmen Vidal')
    const ap = ps.slice(ps.indexOf('Aprobaciones'))
    expect(ap.slice(0, 13)).toEqual(['Aprobaciones', 'Etapa', 'Nombre', 'Decisión', 'Fecha',
      'Visto bueno', 'Marta Ríos · Analista contable', 'Dio su visto bueno', '19 nov 2026',
      'Aprobación', 'Rosa Álvarez · Jefe de contabilidad', 'Aprobó', '20 nov 2026'])
    expect(titulosDocx(xml)).toContain('1 8. Control de cambios')
    const cc = ps.slice(ps.lastIndexOf('8. Control de cambios'))
    expect(cc.slice(1, 7)).toEqual(['Versión', 'Fecha', 'Descripción', 'As-Is v1', '20 nov 2026',
      'Aprobada por Rosa Álvarez (Jefe de contabilidad) y Laura Gómez, con el visto bueno de Marta Ríos (Analista contable)'])
  })

  it('«Elaboró» prefiere a quien tiene el papel «elabora»', async () => {
    const p = vista(semillaPrototipo(), 'aprobado')
    p.participantes[1].papel = 'elabora'
    const xml = await xmlDe(armarDocumento(D, p, p.versiones.asis, 'asis', { fecha: FECHA, aprobaciones: aprobacionesDe([solicitud()], 'asis', 1) }))
    const ps = parrafosDocx(xml)
    expect(ps[ps.indexOf('Elaboró') + 1]).toBe('Diego López (Auxiliar contable)')
  })

  it('una versión siguiente sin aprobar: el control de cambios lista la anterior y «esta versión»', async () => {
    const p = vista(semillaPrototipo())
    p.versiones.asis.numero = 2
    const xml = await xmlDe(armarDocumento(D, p, p.versiones.asis, 'asis', { fecha: FECHA, aprobaciones: aprobacionesDe([solicitud()], 'asis', 2) }))
    const ps = parrafosDocx(xml)
    expect(ps[ps.indexOf('Estado') + 1]).toBe('Borrador')
    expect(ps).not.toContain('Aprobaciones')
    const cc = ps.slice(ps.lastIndexOf('8. Control de cambios'))
    expect(cc.slice(4, 10)).toEqual(['As-Is v1', '20 nov 2026', expect.stringMatching(/^Aprobada por /), 'As-Is v2', '30 nov 2026', 'Borrador (esta versión)'])
  })

  it('A4 y con anexos en el .zip: el tamaño de página y la ruta de cada archivo', async () => {
    const p = semilla()
    const anexos = (await import('@/lib/captura/anexos')).anexosDe(p.versiones.asis).map((x, i) => (i === 0 ? { ...x, ruta: 'Anexos/Anexo 01 - FT-CON-02 partidas.xlsx' } : x))
    const xml = await xmlDe(armarDocumento(D, p, p.versiones.asis, 'asis', { fecha: FECHA, papel: PAPELES.a4, anexos, conAnexos: true }))
    expect(xml).toContain('w:w="11906"')
    expect(xml).toContain('w:h="16838"')
    const ps = parrafosDocx(xml)
    expect(ps).toContain('Formatos que se usan en los pasos. Los archivos van en la carpeta «Anexos», junto a este documento.')
    expect(ps).toContain('Anexo 01 - FT-CON-02 partidas.xlsx')
  })
})
