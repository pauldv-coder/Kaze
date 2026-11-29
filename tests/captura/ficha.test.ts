import { describe, expect, it } from 'vitest'
import {
  bloquesDelRelato, duracionDeEvento, enlaceAbrible, numeroDeFicha, tamanoLegible,
  topeDecisiones, topeEventos, topeFormatos, topeSalidas,
} from '@/lib/captura/ficha'
import { DESCONOCIDO, NA, nuevaActividad, nuevaDecision, nuevoEvento, nuevoFormato, nuevoModelo } from '@/lib/captura/modelo'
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
