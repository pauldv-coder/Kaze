import { describe, expect, it } from 'vitest'
import { avisarAlSalir, avisoPegadoRecortado, pegadoSeRecorta, borradorCambiado, borradorSigueAlValor, enlaceDeBusqueda, fusionarTrasBloqueo, leerEntrada, textoDeEntrada } from '@/lib/captura/editor'
import type { ProcesoDoc, ProcesoVista } from '@/lib/captura/tipos'
import { DESCONOCIDO, NA } from '@/lib/captura/modelo'

/* Task 4.7b · Lo que decide el borrador de un campo (spec §5.2) y el enlace leído en el cliente. */

describe('borradorSigueAlValor (Entrada)', () => {
  const v = (texto: string, foco: boolean, ajeno = 0) => ({ texto, foco, ajeno })
  it('sin foco, el borrador sigue al valor guardado (como antes)', () => {
    expect(borradorSigueAlValor(v('a', false), v('b', false))).toBe(true)
    expect(borradorSigueAlValor(v('a', true), v('a', false))).toBe(true)        // al salir del campo
  })
  it('con el foco, el propio commit (Enter) no le cambia el borrador al usuario', () => {
    expect(borradorSigueAlValor(v('a', true), v('a, b', true))).toBe(false)
    expect(borradorSigueAlValor(v('a', false), v('a', true))).toBe(false)       // al entrar
  })
  it('con el foco, un documento ajeno (conflicto, bloqueo, conciliación) que cambió el campo lo resincroniza', () => {
    expect(borradorSigueAlValor(v('viejo', true, 0), v('de la otra persona', true, 1))).toBe(true)
  })
  it('con el foco, un documento ajeno que NO cambió el campo conserva lo que se está escribiendo', () => {
    expect(borradorSigueAlValor(v('igual', true, 0), v('igual', true, 1))).toBe(false)
  })
})

describe('avisarAlSalir con el borrador de un campo', () => {
  const guardado = { estado: 'guardado', en: null, pendientes: 0 } as const
  it('avisa si un campo tiene texto sin guardar, aunque la cola no tenga nada', () => {
    expect(avisarAlSalir(guardado, false, true)).toBe(true)
  })
  it('también con la versión bloqueada: la ficha se puede editar y ese texto no está en ninguna copia', () => {
    expect(avisarAlSalir({ estado: 'error', en: null, pendientes: 1, motivo: 'bloqueada' }, true, true)).toBe(true)
  })
  it('sin borrador, igual que antes', () => {
    expect(avisarAlSalir(guardado, false, false)).toBe(false)
    expect(avisarAlSalir(guardado, false)).toBe(false)
  })
})

describe('enlaceDeBusqueda (useSearchParams → enlace)', () => {
  it('lee lo mismo que leerEnlace con el searchParams del servidor', () => {
    expect(enlaceDeBusqueda(new URLSearchParams('v=tobe&tab=fases'), true)).toEqual({ v: 'tobe', tab: 'fases', sub: null })
    expect(enlaceDeBusqueda(new URLSearchParams('v=tobe&tab=actividades&sub=tabla'), false)).toEqual({ v: 'asis', tab: 'actividades', sub: 'tabla' })
    expect(enlaceDeBusqueda(new URLSearchParams(''), true)).toEqual({ v: 'asis', tab: 'resumen', sub: null })
  })
  it('un parámetro repetido no vale (en el servidor llega como lista)', () => {
    expect(enlaceDeBusqueda(new URLSearchParams('tab=fases&tab=diagrama'), true).tab).toBe('resumen')
    expect(enlaceDeBusqueda(new URLSearchParams('v=tobe&v=tobe'), true).v).toBe('asis')
  })
})

describe('borradorCambiado (Entrada: ¿hay algo que guardar?)', () => {
  // Hallazgo 1 de la revisión de la 4.7b: se comparaba lo leído del borrador con el valor guardado CRUDO.
  it('un campo de texto vaciado (guardado como \'\') no tiene nada que guardar al volver a pasar por él', () => {
    expect(borradorCambiado('texto', textoDeEntrada('texto', ''), '')).toBe(false)
    expect(borradorCambiado('texto', '', '')).toBe(false)
    expect(borradorCambiado('texto', '', null)).toBe(false)
  })
  it('un «especial» guardado con espacios alrededor no cambia con solo pasar por él', () => {
    expect(borradorCambiado('especial', textoDeEntrada('especial', '  abc '), '  abc ')).toBe(false)
    expect(borradorCambiado('especial', '?', DESCONOCIDO)).toBe(false)
    expect(borradorCambiado('especial', 'n/a', NA)).toBe(false)
  })
  it('lo que sí se escribió es un cambio', () => {
    expect(borradorCambiado('texto', 'abc', '')).toBe(true)
    expect(borradorCambiado('texto', '', 'abc')).toBe(true)
    expect(borradorCambiado('especial', 'abd', 'abc')).toBe(true)
    expect(borradorCambiado('especial', '?', 'abc')).toBe(true)
  })
  it('leerEntrada es la lectura de cada modo', () => {
    expect(leerEntrada('texto', '  ')).toBeNull()
    expect(leerEntrada('texto', ' a ')).toBe(' a ')
    expect(leerEntrada('especial', ' a ')).toBe('a')
    expect(leerEntrada('numero', '2,5')).toBe(2.5)
  })
})

describe('Entrada en modo número: lo que se muestra se vuelve a leer igual', () => {
  // Hallazgo 2 de la revisión de la 4.7b (y bug del prototipo, ui.jsx:12): `mostrarTexto(1234)` es «1.234» en
  // es-CO y `leerNumero('1.234')` es 1,234; pasar por el campo (o escribir al final) reescribía el número.
  const numeros = [0, 7, 1234, 1234567.5, 2.5, -3.75, 0.001, 1e21]
  it('ida y vuelta sin escribir', () => {
    for (const n of numeros) {
      expect(leerEntrada('numero', textoDeEntrada('numero', n)), String(n)).toBe(n)
      expect(borradorCambiado('numero', textoDeEntrada('numero', n), n), String(n)).toBe(false)
    }
  })
  it('se muestra con coma decimal y sin separador de miles', () => {
    expect(textoDeEntrada('numero', 1234)).toBe('1234')
    expect(textoDeEntrada('numero', 1234.5)).toBe('1234,5')
  })
  it('escribir al final de lo mostrado es el número que se ve', () => {
    expect(leerEntrada('numero', textoDeEntrada('numero', 1234) + '5')).toBe(12345)
  })
  it('lo demás, como en los otros modos', () => {
    expect(textoDeEntrada('numero', null)).toBe('')
    expect(textoDeEntrada('numero', DESCONOCIDO)).toBe('?')
    expect(textoDeEntrada('numero', NA)).toBe('N/A')
    expect(textoDeEntrada('numero', 'texto')).toBe('texto')
  })
})

describe('un bloqueo con el foco en un campo (fusionarTrasBloqueo + borradorSigueAlValor)', () => {
  // Hallazgo A de la revisión de la 4.7b. En el editor, el bloqueo reemplaza la copia por `reemplazarDocumento`,
  // el mismo camino que el conflicto (cubierto por el e2e N2), que sube `ajeno`.
  const ver = (n: string) => ({ fases: [{ id: 'f', nombre: n }], sinFase: [], actividades: {}, decisiones: [], diagrama: {} })
  const local = { nombre: 'P', objetivo: 'Objetivo nuevo', versiones: {
    asis: { ...ver('fase editada'), numero: 1, estado: 'borrador' }, tobe: null,
  } } as unknown as ProcesoVista
  const servidor = { nombre: 'P', objetivo: 'Objetivo viejo', versiones: { asis: ver('fase original'), tobe: null } } as unknown as ProcesoDoc
  const info = { asis: { numero: 1, estado: 'revision' as const }, tobe: null }
  const { proceso } = fusionarTrasBloqueo(local, servidor, info)
  it('un campo de la versión bloqueada con el foco pasa a lo del servidor (no se guarda lo rechazado al salir)', () => {
    const campo = (p: ProcesoVista) => p.versiones.asis.fases[0].nombre
    expect(borradorSigueAlValor({ texto: campo(local), foco: true, ajeno: 0 }, { texto: campo(proceso), foco: true, ajeno: 1 })).toBe(true)
  })
  it('un campo de la ficha con el foco conserva lo que se escribe: la ficha se puede editar con la versión bloqueada', () => {
    expect(borradorSigueAlValor({ texto: local.objetivo, foco: true, ajeno: 0 }, { texto: proceso.objetivo, foco: true, ajeno: 1 })).toBe(false)
  })
})

/* Task 4.13 · Pegar en un campo con tope (`maxLength`): el navegador recorta en silencio. Se avisa nombrando el campo. */
describe('pegadoSeRecorta y avisoPegadoRecortado (Entrada)', () => {
  it('se recorta si lo que queda más lo pegado pasa del tope (lo seleccionado se reemplaza)', () => {
    expect(pegadoSeRecorta({ largo: 0, desde: 0, hasta: 0, pegado: 'x'.repeat(10), unaLinea: true, tope: 10 })).toBe(false)
    expect(pegadoSeRecorta({ largo: 0, desde: 0, hasta: 0, pegado: 'x'.repeat(11), unaLinea: true, tope: 10 })).toBe(true)
    expect(pegadoSeRecorta({ largo: 5, desde: 5, hasta: 5, pegado: 'x'.repeat(6), unaLinea: true, tope: 10 })).toBe(true)
    // Con 4 caracteres seleccionados, pegar 9 en un campo de 5 deja 1 + 9 = 10: cabe justo.
    expect(pegadoSeRecorta({ largo: 5, desde: 0, hasta: 4, pegado: 'x'.repeat(9), unaLinea: true, tope: 10 })).toBe(false)
    // Sin selección conocida (un input numérico), cuenta como el cursor al final.
    expect(pegadoSeRecorta({ largo: 5, desde: null, hasta: null, pegado: 'x'.repeat(6), unaLinea: true, tope: 10 })).toBe(true)
  })
  it('en un campo de una línea los saltos no cuentan (el navegador los quita); en un área de texto, sí (fix round 1)', () => {
    expect(pegadoSeRecorta({ largo: 0, desde: 0, hasta: 0, pegado: 'abcde' + String.fromCharCode(13, 10) + 'fghij' + String.fromCharCode(10), unaLinea: true, tope: 10 })).toBe(false)
    expect(pegadoSeRecorta({ largo: 0, desde: 0, hasta: 0, pegado: 'abcde' + String.fromCharCode(10) + 'fghij' + String.fromCharCode(10), unaLinea: false, tope: 10 })).toBe(true)
  })
  it('el aviso nombra el campo y el tope con separador de miles', () => {
    expect(avisoPegadoRecortado('Alcance', 50_000)).toBe('«Alcance» admite hasta 50.000 caracteres: se pegó solo el principio.')
    expect(avisoPegadoRecortado('', 4)).toBe('Este campo admite hasta 4 caracteres: se pegó solo el principio.')
  })
})
