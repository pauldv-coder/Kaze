import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { generarBPMN, PRESUPUESTO_RUTAS, TOPE_POOLS } from '@/lib/captura/bpmn/generar'
import * as M from '@/lib/captura/modelo'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { procesoHostil, procesoRealista, type CantidadesHostiles } from './_procesos-grandes'
import { leerDocumento, TOPES } from '@/lib/captura/documento'

/* El tiempo del diagrama está acotado por el algoritmo (spec §5.3, Task 4.6c). Los procesos realistas de
   las medidas de la ronda 3 dan EXACTAMENTE el mismo XML que antes de acotar el enrutado (huellas tomadas
   con el código de be0219d/e1b9b32), en menos de 1 s y sin agotar el presupuesto. */

const TOPE_MS = 1000
const huella = (xml: string | null) => createHash('sha256').update(xml ?? '').digest('hex').slice(0, 16)
const ANTES: [number, string][] = [
  [35, 'aa9eb421adac7c99'], [50, '7b4d470820d40100'], [75, 'e0b3003b41299a90'],
  [100, '5b9c6bacb3391414'], [150, '91d8f06df21bc5fb'], [200, 'e052f6cc2f05acb5'],
]

describe('procesos realistas grandes', () => {
  it.each(ANTES)('%i actividades: mismo XML que antes, sin agotar el presupuesto y en menos de 1 s', (n, esperada) => {
    const d = procesoRealista(n)
    const t0 = performance.now()
    const g = generarBPMN(d, d.versiones.asis)
    const r = revisarDiagrama(d, d.versiones.asis, g)
    const ms = performance.now() - t0
    console.log('[tiempo] realista ' + n + ': ' + Math.round(ms) + ' ms')
    expect(huella(g.xml)).toBe(esperada)
    expect(r.errores).toEqual([])
    expect(g.avisos.map(a => a.texto).join(' ')).not.toMatch(/sin esquivar/)
    expect(ms).toBeLessThan(TOPE_MS)
  }, 60_000)
})

describe('el enrutado tiene un presupuesto de trabajo determinista por generación', () => {
  const hostil = () => procesoHostil({ actividades: 300, eventosPorActividad: 5, decisiones: 150, salidasPorDecision: 5, roles: 100 })
  it('un proceso hostil genera en menos de 1 s, siempre igual, y lo que no se pudo esquivar queda marcado', () => {
    const d = hostil()
    const t0 = performance.now()
    const g = generarBPMN(d, d.versiones.asis)
    const r = revisarDiagrama(d, d.versiones.asis, g)
    const ms = performance.now() - t0
    console.log('[tiempo] hostil 300×5, 150 decisiones de 5 salidas, 100 roles: ' + Math.round(ms) + ' ms')
    expect(ms).toBeLessThan(TOPE_MS)
    expect(g.avisos.map(a => a.texto).join(' ')).toMatch(/sin esquivar/)
    expect(r.avisos.map(a => a.texto).join(' ')).toMatch(/sin esquivar/)
    // Determinista: nada depende del reloj.
    expect(huella(generarBPMN(hostil(), hostil().versiones.asis).xml)).toBe(huella(g.xml))
  }, 120_000)
})

describe('presupuesto agotado (forzado con presupuestoRutas)', () => {
  it('lo que falta sale ortogonal simple, se marca en avisos y revisión, y es determinista', () => {
    const d = procesoRealista(100)
    const g = generarBPMN(d, d.versiones.asis, { presupuestoRutas: 300_000 })
    if (!g.xml) throw new Error('sin diagrama')
    expect(g.sinEsquivar.length).toBeGreaterThan(0)
    expect(g.trabajoRutas).toBeGreaterThanOrEqual(300_000)
    const r = revisarDiagrama(d, d.versiones.asis, g)
    const aviso = r.avisos.find(a => /sin esquivar/.test(a.texto))
    expect(aviso?.ids).toEqual(g.sinEsquivar)
    expect(aviso?.ir).toEqual({ tab: 'diagrama' })
    const otra = generarBPMN(procesoRealista(100), procesoRealista(100).versiones.asis, { presupuestoRutas: 300_000 })
    expect(huella(otra.xml)).toBe(huella(g.xml))
    // Con el presupuesto de siempre, ese mismo proceso no agota nada.
    const normal = generarBPMN(d, d.versiones.asis)
    if (!normal.xml) throw new Error('sin diagrama')
    expect(normal.sinEsquivar).toEqual([])
    expect(normal.trabajoRutas).toBeLessThan(PRESUPUESTO_RUTAS)
  })
})

// Desde la Task 7.4b, con los números de la tabla de TOPES (en su fix round 1: 285 actividades, 30 decisiones de 4 salidas,
// 40 eventos por versión y 10 por actividad): antes eran 500, 500 de 20 y 2000, que ya no están dentro de los topes.
describe('el documento más hostil dentro de los topes genera el diagrama en menos de 1 s (spec §5.3)', () => {
  const T = { actividades: TOPES.actividades, eventosPorActividad: 4, eventosPorVersion: TOPES.eventosPorVersion, decisiones: TOPES.decisiones,
    salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades }
  const casos: [string, CantidadesHostiles][] = [
    [T.actividades + ' actividades en ' + T.actividades + ' fases, ' + T.roles + ' carriles, ' + T.eventosPorVersion + ' eventos, ' + T.decisiones + ' decisiones de ' +
      T.salidasPorDecision + ' salidas lejanas', { ...T, actividadesPorFase: 1 }],
    [T.actividades + ' actividades en una sola fase', { ...T, actividadesPorFase: T.actividades }],
    ['40 actividades, ' + Math.ceil(TOPES.eventosPorVersion / TOPES.eventosPorActividad) + ' con ' + TOPES.eventosPorActividad + ' eventos cada una (los ' + TOPES.eventosPorVersion + ' de la versión)',
      { ...T, actividades: 40, eventosPorActividad: TOPES.eventosPorActividad, roles: 40, actividadesPorFase: 1 }],
  ]
  it.each(casos)('%s', (_, c) => {
    const d = procesoHostil(c)
    expect(leerDocumento(d).descartes).toEqual([])          // está dentro de los topes
    // El trabajo es determinista; el reloj no (GC, otra carga en la máquina): el mejor de dos intentos.
    let ms = Infinity
    for (let i = 0; i < 2; i++) {
      const t0 = performance.now()
      revisarDiagrama(d, d.versiones.asis, generarBPMN(d, d.versiones.asis))
      ms = Math.min(ms, performance.now() - t0)
    }
    console.log('[tiempo] al tope · ' + _ + ': ' + Math.round(ms) + ' ms')
    expect(ms).toBeLessThan(TOPE_MS)
  }, 120_000)
})

describe('las partes que dejaron de ser cuadráticas dan lo mismo que antes', () => {
  it('un proceso hostil con el presupuesto agotado a propósito: mismo XML que con los recorridos completos', () => {
    // Huella tomada antes de indexar etiquetas, XML y fases (f9195b0, bef1c43), con el mismo presupuesto.
    const d = procesoHostil({ actividades: 120, eventosPorActividad: 3, decisiones: 60, salidasPorDecision: 4, roles: 40 })
    expect(huella(generarBPMN(d, d.versiones.asis, { presupuestoRutas: 500_000 }).xml)).toBe('e095f6e6e96ff54c')
  })
  it('un conector guardado que pasa por encima de una forma es un error de la revisión, con sus nombres', () => {
    const d = procesoRealista(35)
    const g0 = generarBPMN(d, d.versiones.asis)
    if (!g0.geo) throw new Error('sin diagrama')
    const geo = g0.geo
    const fr = (r: { x: number; y: number; w: number; h: number }) => [r.x, r.y, r.w, r.h].map(Math.round).join(',')
    // El conector que sale de ACT-02, guardado recto hasta muy a la derecha: cruza las formas de por medio.
    const [id, c] = Object.entries(geo.conectores).find(([, k]) => k.src === 'Act_a_0001' && !k.mensaje)!
    const a = geo.final[c.src], b = geo.final[c.tgt], lejos = geo.final['Act_a_0020']
    const y = a.y + a.h / 2
    const puntos: [number, number][] = [[a.x + a.w, y], [lejos.x + lejos.w + 20, y], [lejos.x + lejos.w + 20, b.y + b.h / 2], [b.x + b.w, b.y + b.h / 2]]
    const g = generarBPMN(d, d.versiones.asis, { ajustes: { rutas: { [id]: { firma: fr(a) + '|' + fr(b), puntos } } } })
    const r = revisarDiagrama(d, d.versiones.asis, g)
    const pisa = r.errores.filter(e => /pasa por encima de/.test(e.texto))
    expect(pisa).toHaveLength(1)
    expect(pisa[0].ids).toEqual([id])
    expect(pisa[0].texto).toMatch(/^El conector de ACT-02 a .+ pasa por encima de .*ACT-\d\d/)
  })
})

describe('pools externos (C1 de la 2.ª re-revisión de la 4.6c)', () => {
  it('pasado el tope de pools distintos, los mensajes con los demás salen sin pool y se avisa', () => {
    const d = procesoRealista(40)
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      a.eventos = [{ ...M.nuevoEvento('mensaje'), id: 'e_' + i, externo: true, quien: 'Proveedor externo de servicios generales ' + i }]
    })
    const g = generarBPMN(d, d.versiones.asis)
    if (!g.xml) throw new Error('sin diagrama')
    expect(g.resumen.externos).toBe(TOPE_POOLS)
    expect(g.avisos.map(a => a.texto).join(' ')).toMatch(new RegExp('más de ' + TOPE_POOLS + ' organizaciones externas'))
    // Dos nombres que solo difieren después del carácter 40 son dos pools, con ids distintos.
    expect(new Set(g.geo.externos.map(e => e.id)).size).toBe(TOPE_POOLS)
  })
  it('el mismo nombre (sin tildes ni mayúsculas que lo distingan) es el mismo pool', () => {
    const d = procesoRealista(35)
    const nombres = ['Banco de Bogotá', 'banco de bogota', 'BANCO DE BOGOTÁ ']
    Object.values(d.versiones.asis.actividades).slice(0, 3).forEach((a, i) => { a.eventos = [{ ...M.nuevoEvento('mensaje'), id: 'e_' + i, externo: true, quien: nombres[i] }] })
    const g = generarBPMN(d, d.versiones.asis)
    if (!g.xml) throw new Error('sin diagrama')
    // (El proceso realista ya habla con «Cliente»: ese es otro pool.)
    expect(g.geo.externos.map(e => e.id).filter(x => /banco/.test(x))).toEqual(['Externo_banco_de_bogota'])
  })
})
