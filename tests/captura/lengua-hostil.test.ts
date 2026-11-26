import { describe, it, expect } from 'vitest'
import { conArticulo, tercera, aTercera, generoNumero, elementos, TOPE_ELEMENTOS } from '@/lib/captura/lengua'
import { narrarProceso, frecuenciaComun, plano } from '@/lib/captura/narrador'
import { anexosDe } from '@/lib/captura/anexos'
import { armarFotografia, contenidoPublico } from '@/lib/captura/fotografia'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import * as M from '@/lib/captura/modelo'
import type { ProcesoDoc } from '@/lib/captura/tipos'
import { semillaPrototipo } from './_fixtures'

/* Spec §5.3: los diccionarios de la gramática se leen solo por clave propia. «Constructor» es una palabra
   española real, y `ACRONIMO_ROL['constructor']` devolvía la función Object: el relato que ve quien
   aprueba decía «Participan function Object() { [native code] } Constructor de obra». */

const PALABRAS = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf']
const SIN_CODIGO = /function|native code|\[object|undefined|NaN/

describe('lengua: diccionarios por clave propia', () => {
  it('conArticulo con una palabra de Object.prototype al inicio no pinta código', () => {
    for (const p of PALABRAS) {
      for (const t of [p + ' de obra', p.charAt(0).toUpperCase() + p.slice(1) + ' de obra', p, p + 's']) {
        for (const modo of ['comun', 'rol', 'herramienta'] as const) expect(conArticulo(t, modo), t).not.toMatch(SIN_CODIGO)
      }
    }
  })
  it('tercera y aTercera con verbos que son nombres de Object.prototype', () => {
    for (const p of PALABRAS) {
      expect(String(tercera(p))).not.toMatch(SIN_CODIGO)
      expect(String(tercera(p, true))).not.toMatch(SIN_CODIGO)
      expect(aTercera(p + ' la factura')).not.toMatch(SIN_CODIGO)
      expect(aTercera('Revisar ' + p)).not.toMatch(SIN_CODIGO)
      expect(JSON.stringify(generoNumero(p))).not.toMatch(SIN_CODIGO)
    }
  })
})

describe('narrador y fotografía con esas palabras en nombres, responsables, verbos, frecuencias y formatos', () => {
  function conPalabra(p: string): ProcesoDoc {
    const d = documentoDesdePrototipo(semillaPrototipo(), {})
    const P = p.charAt(0).toUpperCase() + p.slice(1)
    d.departamentos = [P + ' de obra']
    d.proveedores = [p]
    d.cliente = P
    const acts = Object.values(d.versiones.asis.actividades)
    acts.forEach((a, i) => {
      a.responsable = i % 2 ? P + ' de obra' : p
      a.apoyo = P
      a.entregable = P + ' firmado'
      a.receptor = p
      a.frecuencia = p
      a.herramientas = P
      a.descripcion = P + ' la factura del ' + p + '.'
      a.formatos = [M.nuevoFormato({ nombre: p }), M.nuevoFormato({ nombre: P })]
    })
    acts[0].nombre = P + ' el extracto'
    return d
  }
  it.each(PALABRAS)('%s', p => {
    const d = conPalabra(p)
    const m = d.versiones.asis
    const r = narrarProceso(d, m, { anexos: anexosDe(m) })
    const texto = JSON.stringify(r)
    expect(texto).not.toMatch(SIN_CODIGO)
    expect(frecuenciaComun(m, M.secuencia(m).filter(s => s.numero != null))).toBe(p)
    // Los dos formatos de una actividad («constructor» y «Constructor») son el mismo: va uno.
    const parrafos = r.fases.flatMap(f => f.pasos.flatMap(x => x.parrafos.map(plano)))
    expect(parrafos.join(' ')).not.toMatch(SIN_CODIGO)
    const P = p.charAt(0).toUpperCase() + p.slice(1)
    if (P !== p) expect(parrafos.some(l => l.includes('«' + p + '»') && l.includes('«' + P + '»')), 'los dos formatos son uno').toBe(false)
    expect(parrafos.some(l => l.includes('«' + p + '»') || l.includes('«' + P + '»')), 'el formato se nombra').toBe(true)
    const publico = JSON.stringify(contenidoPublico(armarFotografia(d, 'asis', 1)))
    expect(publico).not.toMatch(SIN_CODIGO)
  })
})

describe('elementos: una lista larga se lee hasta TOPE_ELEMENTOS', () => {
  it('pasado el tope, los primeros y «N más (ver la ficha)»; hasta el tope, tal cual', () => {
    const muchos = Array.from({ length: 80 }, (_, i) => 'Informe ' + i).join(', ')
    const xs = elementos(muchos)
    expect(xs).toHaveLength(TOPE_ELEMENTOS + 1)
    expect(xs[TOPE_ELEMENTOS - 1]).toBe('Informe ' + (TOPE_ELEMENTOS - 1))
    expect(xs[TOPE_ELEMENTOS]).toBe((80 - TOPE_ELEMENTOS) + ' más (ver la ficha)')
    expect(conArticulo(xs[TOPE_ELEMENTOS])).toBe((80 - TOPE_ELEMENTOS) + ' más (ver la ficha)')
    const justos = Array.from({ length: TOPE_ELEMENTOS }, (_, i) => 'Informe ' + i).join('; ')
    expect(elementos(justos)).toHaveLength(TOPE_ELEMENTOS)
  })
})
