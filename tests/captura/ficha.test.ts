import { describe, expect, it } from 'vitest'
import {
  aceptadosAlMantener, bloquesDelRelato, duracionDeEvento, enlaceAbrible, numeroDeFicha, semillaDelRelato, tamanoLegible,
  topeDecisiones, topeEventos, topeFormatos, topeSalidas,
} from '@/lib/captura/ficha'
import { agregarActividades, DESCONOCIDO, NA, nuevaActividad, nuevaDecision, nuevaFase, nuevoDocumento, nuevoEvento, nuevoFormato, nuevoModelo } from '@/lib/captura/modelo'
import { narradorDePasos } from '@/lib/captura/narrador'
import { revisarDecision } from '@/lib/captura/secuencia'
import { TOPES } from '@/lib/captura/documento'
import { leerDocumento } from '@/lib/captura/documento'
import type { Parrafo } from '@/lib/captura/narrador'
import type { Version } from '@/lib/captura/tipos'

describe('tamanoLegible (archivos.js:88-92)', () => {
  it('KB redondeado (mínimo 1) y MB con coma', () => {
    expect(tamanoLegible(0)).toBe('0 KB')
    expect(tamanoLegible(-5)).toBe('0 KB')
    expect(tamanoLegible(10)).toBe('1 KB')
    expect(tamanoLegible(2048)).toBe('2 KB')
    expect(tamanoLegible(1.5 * 1024 * 1024)).toBe('1,5 MB')
  })
})

describe('numeroDeFicha: lo que el documento admite en tProceso y tEspera', () => {
  it('un número, 0, «?», N/A y vacío pasan; un texto, no', () => {
    expect(numeroDeFicha(1.5)).toEqual({ ok: true, valor: 1.5 })
    expect(numeroDeFicha(0)).toEqual({ ok: true, valor: 0 })
    expect(numeroDeFicha(DESCONOCIDO)).toEqual({ ok: true, valor: DESCONOCIDO })
    expect(numeroDeFicha(NA)).toEqual({ ok: true, valor: NA })
    expect(numeroDeFicha(null)).toEqual({ ok: true, valor: null })
    expect(numeroDeFicha('mucho')).toEqual({ ok: false })
    expect(numeroDeFicha(Infinity)).toEqual({ ok: false })
  })
})

describe('duracionDeEvento: «Cuánto» de un evento es un número o nada', () => {
  it('solo números finitos o vacío', () => {
    expect(duracionDeEvento(3)).toEqual({ ok: true, valor: 3 })
    expect(duracionDeEvento(null)).toEqual({ ok: true, valor: null })
    expect(duracionDeEvento(DESCONOCIDO)).toEqual({ ok: false })
    expect(duracionDeEvento(NA)).toEqual({ ok: false })
    expect(duracionDeEvento('tres')).toEqual({ ok: false })
  })
  it('lo que deja pasar, el lector del documento lo acepta', () => {
    const doc = { versiones: { asis: nuevoModelo(), tobe: null } }
    const a = nuevaActividad('X')
    const e = nuevoEvento('limite')
    const r = duracionDeEvento(2.5)
    if (r.ok) e.n = r.valor
    a.eventos.push(e)
    doc.versiones.asis.actividades[a.clave] = a
    doc.versiones.asis.sinFase.push(a.clave)
    expect(leerDocumento(doc).descartes.filter(d => d.includes('.eventos'))).toEqual([])
  })
})

describe('enlaceAbrible', () => {
  it('solo http y https', () => {
    expect(enlaceAbrible('https://intranet.ejemplo.test/a')).toBe('https://intranet.ejemplo.test/a')
    expect(enlaceAbrible('http://ejemplo.test')).toBe('http://ejemplo.test')
    expect(enlaceAbrible('javascript:alert(1)')).toBeNull()
    expect(enlaceAbrible(' JavaScript:alert(1)')).toBeNull()
    expect(enlaceAbrible('data:text/html,hola')).toBeNull()
    expect(enlaceAbrible('intranet/ft-01')).toBeNull()
    expect(enlaceAbrible(null)).toBeNull()
    expect(enlaceAbrible('')).toBeNull()
  })
})

describe('topes de la ficha (spec §5.3)', () => {
  const conEventos = (porActividad: number[]): Version => {
    const m = nuevoModelo()
    porActividad.forEach((n, i) => {
      const a = nuevaActividad('A' + i, { clave: 'a' + i })
      for (let j = 0; j < n; j++) a.eventos.push(nuevoEvento('hito'))
      m.actividades[a.clave] = a
      m.sinFase.push(a.clave)
    })
    return m
  }
  it('eventos: por actividad y por versión', () => {
    expect(topeEventos(conEventos([TOPES.eventosPorActividad - 1]), 'a0')).toBeNull()
    expect(topeEventos(conEventos([TOPES.eventosPorActividad]), 'a0')).toBe('Hasta 50 eventos por actividad')
    const llena = conEventos(Array.from({ length: TOPES.eventosPorVersion / TOPES.eventosPorActividad }, (): number => TOPES.eventosPorActividad).concat([0]))
    expect(topeEventos(llena, 'a' + (TOPES.eventosPorVersion / TOPES.eventosPorActividad))).toBe('Hasta 2000 eventos por versión')
    const casi = conEventos([TOPES.eventosPorActividad - 1, 0])
    expect(topeEventos(casi, 'a1')).toBeNull()
  })
  it('formatos, decisiones y salidas', () => {
    const a = nuevaActividad('A')
    expect(topeFormatos(a)).toBeNull()
    for (let i = 0; i < TOPES.formatosPorActividad; i++) a.formatos.push(nuevoFormato({ nombre: 'F' + i }))
    expect(topeFormatos(a)).toBe('Hasta 50 formatos por actividad')
    expect(topeDecisiones({ decisiones: Array.from({ length: TOPES.decisiones - 1 }, () => nuevaDecision()) })).toBeNull()
    expect(topeDecisiones({ decisiones: Array.from({ length: TOPES.decisiones }, () => nuevaDecision()) })).toBe('Hasta 500 decisiones')
    const d = nuevaDecision()
    expect(topeSalidas(d)).toBeNull()
    while (d.salidas.length < TOPES.salidasPorDecision) d.salidas.push({ condicion: '', destino: null, porDefecto: false, clase: null })
    expect(topeSalidas(d)).toBe('Hasta 20 salidas por decisión')
  })
})

describe('bloquesDelRelato (actividades.jsx:32-38)', () => {
  const p = (tipo: Parrafo['tipo'], t: string): Parrafo => ({ tipo, runs: [{ t }] })
  it('junta las ramas seguidas en una lista y deja lo demás como párrafos, con su índice de origen', () => {
    const b = bloquesDelRelato([p('texto', 'a'), p('rama', 'r1'), p('rama', 'r2'), p('atencion', 'x'), p('rama', 'r3')])
    expect(b.map(x => (x.tipo === 'ramas' ? 'ramas:' + x.items.map(i => i.runs[0].t).join(',') : x.tipo) + '@' + x.k))
      .toEqual(['texto@0', 'ramas:r1,r2@1', 'atencion@3', 'ramas:r3@4'])
  })
  it('sin párrafos, sin bloques', () => {
    expect(bloquesDelRelato([])).toEqual([])
  })
})

describe('semillaDelRelato: «Escribir mi propio texto» parte del automático, sin pasar del tope (revisión 4.10, I1)', () => {
  it('con una descripción en el tope, el automático pasa de TOPES.texto y la semilla no, y el lector la acepta', () => {
    const doc = nuevoDocumento('P')
    const m = doc.versiones.asis
    const f = nuevaFase(m, 'Fase')
    const [k] = agregarActividades(m, f.id, ['Revisar la cuenta'])
    m.actividades[k].descripcion = 'x'.repeat(TOPES.texto)
    m.actividades[k].herramientas = 'Siigo'
    const paso = narradorDePasos(doc, m)(k)!
    expect(paso.automatico.length).toBeGreaterThan(TOPES.texto)
    const semilla = semillaDelRelato(paso, m.actividades[k].nombre)
    expect(semilla.length).toBeLessThanOrEqual(TOPES.texto)
    expect(paso.automatico.startsWith(semilla)).toBe(true)
    m.actividades[k].relato = semilla
    expect(leerDocumento(doc).descartes).toEqual([])
  })
  it('sin automático, el nombre (también recortado)', () => {
    expect(semillaDelRelato({ automatico: '' }, 'Revisar')).toBe('Revisar')
    expect(semillaDelRelato({ automatico: '' }, 'y'.repeat(TOPES.texto + 5)).length).toBe(TOPES.texto)
  })
})

describe('aceptadosAlMantener: «Mantener así» no acumula ids viejos (revisión 4.10, m3)', () => {
  const seq = [
    { clave: 'a1', nombre: 'Uno', numero: 1, codigo: 'ACT-01', fase: 'f', faseNombre: 'F' },
    { clave: 'a2', nombre: 'Dos', numero: 2, codigo: 'ACT-02', fase: 'f', faseNombre: 'F' },
  ]
  const d = { ...nuevaDecision({ origen: 'a2' }), salidas: [{ condicion: 'Otra vez', destino: 'a1', porDefecto: true, clase: null }] }
  it('se queda con los ids que la revisión aún reporta, más los nuevos, sin repetir', () => {
    const vigente = revisarDecision(d, seq).map(x => x.id)
    expect(vigente).toEqual(['atras:0:2>1'])
    const viejos = { ...d, aceptados: ['atras:0:5>3', 'atras:0:2>1', 'origen-sin-fase:zz'] }
    expect(aceptadosAlMantener(viejos, seq, vigente)).toEqual(['atras:0:2>1'])
  })
  it('con más ids muertos que TOPES.listaInterna (los que dejaron las renumeraciones), queda dentro del tope: solo lo vigente', () => {
    const muchos = { ...d, aceptados: Array.from({ length: TOPES.listaInterna + 20 }, (_, i) => 'atras:0:' + i + '>0') }
    expect(aceptadosAlMantener(muchos, seq, ['atras:0:2>1', 'atras:0:2>1'])).toEqual(['atras:0:2>1'])
  })
})
