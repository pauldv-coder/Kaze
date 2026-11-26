import { describe, expect, it } from 'vitest'
import {
  aplicarNombre, campoFueraDeTope, leerCambioPrefijo, listaDeTexto, normalizarPrefijo, topesResumen, TEXTO_MOTIVO,
} from '@/lib/captura/editor'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { nuevoDocumento, nuevoContacto } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import type { EntradaMapa } from '@/lib/captura/bpmn/generar'
import type { ProcesoDoc } from '@/lib/captura/tipos'
import { semillaPrototipo } from './_fixtures'

const semilla = (): ProcesoDoc => documentoDesdePrototipo(semillaPrototipo(), {})
const largo = 'x'.repeat(TOPES.texto + 1)

describe('campoFueraDeTope', () => {
  it('un documento dentro de los topes no tiene campo que señalar', () => {
    expect(campoFueraDeTope(semilla())).toBeNull()
  })
  it('un campo de la ficha: su rótulo de la interfaz y el tope', () => {
    const d = semilla(); d.alcance = largo
    expect(campoFueraDeTope(d)).toEqual({ campo: '«Alcance»', detalle: '«Alcance» pasa del tope (50.000 caracteres)' })
    const e = semilla(); e.inicio = { tipo: 'tiempo', detalle: largo }
    expect(campoFueraDeTope(e)?.campo).toBe('«Cómo inicia»')
  })
  it('el campo de un contacto, una referencia, una sesión o una pregunta dice cuál', () => {
    const d = semilla(); d.participantes[2].rol = largo
    expect(campoFueraDeTope(d)?.campo).toBe('«Cargo» del contacto 3')
    const s = semilla(); s.sesiones = [{ id: 's1', fecha: '2026-11-25', participantes: [], notas: largo }]
    expect(campoFueraDeTope(s)?.campo).toBe('«Notas de la sesión» de la sesión 1')
    const r = semilla(); r.referencias = [{ id: 'r1', codigo: null, nombre: largo, tipo: 'interna', enlace: null }]
    expect(campoFueraDeTope(r)?.campo).toBe('«Referencia» de la referencia 1')
    const q = semilla(); q.preguntas[0].texto = largo
    expect(campoFueraDeTope(q)?.campo).toBe('la pregunta 1')
  })
  it('un elemento de una lista de texto es la lista; una lista con demasiados, también', () => {
    const d = semilla(); d.proveedores = ['Banco', largo]
    expect(campoFueraDeTope(d)?.campo).toBe('«Proveedores»')
    const e = semilla(); e.resultados = Array.from({ length: TOPES.lista + 1 }, (_, i) => 'r' + i)
    expect(campoFueraDeTope(e)).toEqual({ campo: '«Resultados posibles»', detalle: '«Resultados posibles» pasa del tope (1.000)' })
  })
  it('lo de una versión se nombra por la versión', () => {
    const d = semilla(); const a = Object.values(d.versiones.asis.actividades)[0]; a.nombre = largo
    expect(campoFueraDeTope(d)?.campo).toBe('un campo del As-Is')
  })
  it('un descarte que no es de tope (otro tipo) no se toma por tope', () => {
    const d = semilla() as unknown as Record<string, unknown>; d.objetivo = 5
    expect(campoFueraDeTope(d as unknown as ProcesoDoc)).toBeNull()
  })
})

describe('topesResumen', () => {
  it('nada lleno en la semilla', () => {
    expect(topesResumen(semilla())).toEqual({ contacto: false, referencia: false, sesion: false, pregunta: false })
  })
  it('«+ Contacto» se apaga con 1000 contactos o con el número siguiente al tope', () => {
    const d = nuevoDocumento('x')
    for (let i = 0; i < TOPES.lista - 1; i++) { d.participantes.push(nuevoContacto(d)); d.numSiguiente++ }
    expect(topesResumen(d).contacto).toBe(false)
    d.participantes.push(nuevoContacto(d)); d.numSiguiente++
    expect(topesResumen(d).contacto).toBe(true)
    const e = semilla(); e.numSiguiente = TOPES.numContacto - 1
    expect(topesResumen(e).contacto).toBe(false)
    e.numSiguiente = TOPES.numContacto
    expect(topesResumen(e).contacto).toBe(true)
  })
  it('referencias, sesiones y preguntas, a las 1000', () => {
    const d = nuevoDocumento('x')
    d.referencias = Array.from({ length: TOPES.lista }, (_, i) => ({ id: 'r' + i, codigo: null, nombre: '', tipo: 'interna' as const, enlace: null }))
    d.sesiones = Array.from({ length: TOPES.lista - 1 }, (_, i) => ({ id: 's' + i, fecha: '', participantes: [], notas: '' }))
    d.preguntas = Array.from({ length: TOPES.lista }, (_, i) => ({ id: 'q' + i, texto: 't', origen: 'manual', resuelta: true, fecha: '' }))
    expect(topesResumen(d)).toEqual({ contacto: false, referencia: true, sesion: false, pregunta: true })
  })
  it('lo que deja agregar topesResumen se puede guardar: el contacto 999 999 aún cabe', () => {
    const d = semilla(); d.numSiguiente = TOPES.numContacto - 1
    expect(topesResumen(d).contacto).toBe(false)
    d.participantes.push(nuevoContacto(d)); d.numSiguiente++
    expect(campoFueraDeTope(d)).toBeNull()
  })
})

describe('listaDeTexto', () => {
  it('parte por línea o coma, recorta y quita vacíos (tabs.jsx:26)', () => {
    expect(listaDeTexto(' Banco, Tesorería\n\nCliente ,')).toEqual({ items: ['Banco', 'Tesorería', 'Cliente'], recortada: false })
    expect(listaDeTexto(null)).toEqual({ items: [], recortada: false })
  })
  it('más de 1000 elementos se quedan en 1000 y lo dice', () => {
    const r = listaDeTexto(Array.from({ length: TOPES.lista + 5 }, (_, i) => 'p' + i).join(','))
    expect(r.items).toHaveLength(TOPES.lista)
    expect(r.recortada).toBe(true)
    expect(r.items.at(-1)).toBe('p' + (TOPES.lista - 1))
  })
})

describe('normalizarPrefijo', () => {
  it('como el servidor: recorta y pasa a mayúsculas; 2 a 4 letras o números', () => {
    expect(normalizarPrefijo(' cbx ')).toBe('CBX')
    expect(normalizarPrefijo('a1')).toBe('A1')
    expect(normalizarPrefijo('x')).toBeNull()
    expect(normalizarPrefijo('ABCDE')).toBeNull()
    expect(normalizarPrefijo('C-B')).toBeNull()
    expect(normalizarPrefijo('ÑAN')).toBeNull()
  })
})

describe('leerCambioPrefijo', () => {
  it('la acción entró', () => {
    expect(leerCambioPrefijo({ ok: true, rev: 4 }, { ok: true, rev: 4 })).toEqual({ ok: true })
  })
  it('la acción respondió conflicto: no cambió y hay que traer lo vigente', () => {
    expect(leerCambioPrefijo({ ok: true, rev: 3 }, { ok: false, motivo: 'conflicto', rev: 5 }))
      .toEqual({ ok: false, recargar: true, error: 'Alguien más actualizó este proceso: el prefijo no se cambió. Vuelve a intentarlo.' })
  })
  it('la acción devolvió un error: su mensaje, con punto, y se recarga (pudo ser un envío ajeno)', () => {
    expect(leerCambioPrefijo({ ok: true, rev: 3 }, { ok: false, error: 'El prefijo ya no se puede cambiar: los códigos salieron en un envío' }))
      .toEqual({ ok: false, recargar: true, error: 'El prefijo ya no se puede cambiar: los códigos salieron en un envío.' })
  })
  it('el vaciado previo chocó con otra persona: la acción no corrió', () => {
    expect(leerCambioPrefijo({ ok: false, motivo: 'conflicto' }, undefined)).toEqual({ ok: false, recargar: false,
      error: 'El prefijo no se cambió: alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.' })
  })
  it('sin conexión (al vaciar o en la acción): no cambió; se recarga por si la acción llegó', () => {
    const r = { ok: false, recargar: true, error: 'Sin conexión: el prefijo no se cambió. Vuelve a intentarlo cuando vuelva la conexión.' }
    expect(leerCambioPrefijo({ ok: false, motivo: 'sin_conexion' }, undefined)).toEqual(r)
    expect(leerCambioPrefijo('sin_red', undefined)).toEqual(r)
  })
  it('el vaciado previo paró por un error de guardado: lo dice con el motivo de la cola', () => {
    expect(leerCambioPrefijo({ ok: false, motivo: 'estructura' }, undefined)).toEqual({ ok: false, recargar: false,
      error: 'El prefijo no se cambió: tus cambios pendientes no se pudieron guardar (' + TEXTO_MOTIVO.estructura + ').' })
  })
  it('la cola dio ok pero no hay respuesta de la acción: error, nunca éxito', () => {
    expect(leerCambioPrefijo({ ok: true, rev: 3 }, undefined).ok).toBe(false)
  })
})

describe('aplicarNombre (tabs.jsx:177-195)', () => {
  const armar = () => {
    const p = semilla(); const m = p.versiones.asis
    const [k] = Object.keys(m.actividades)
    const d = m.decisiones[0]
    const mapa: Record<string, EntradaMapa> = {
      T: { tipo: 'actividad', clave: k }, D: { tipo: 'decision', clave: d.clave }, S: { tipo: 'salida', decision: d.clave, indice: 0 },
      I: { tipo: 'inicio' }, P: { tipo: 'proceso' }, F: { tipo: 'fase', id: m.fases[0].id }, E: { tipo: 'entregable', clave: k },
      C: { tipo: 'carril', rol: 'Auxiliar contable' },
    }
    return { p, m, k, d, mapa }
  }
  it('renombra la actividad, sin el número si el diagrama lo muestra', () => {
    const { p, m, k, mapa } = armar()
    expect(aplicarNombre(p, m, mapa, { id: 'T', texto: ' 3. Bajar el extracto ' }, { numeros: true })).toBe('la actividad')
    expect(m.actividades[k].nombre).toBe('Bajar el extracto')
    aplicarNombre(p, m, mapa, { id: 'T', texto: '3. Bajar' }, { numeros: false })
    expect(m.actividades[k].nombre).toBe('3. Bajar')
  })
  it('decisión, salida, inicio, proceso, fase y entregable', () => {
    const { p, m, d, k, mapa } = armar()
    expect(aplicarNombre(p, m, mapa, { id: 'D', texto: '¿Cuadra?' }, {})).toBe('la decisión')
    expect(d.pregunta).toBe('¿Cuadra?')
    expect(aplicarNombre(p, m, mapa, { id: 'S', texto: 'Sí' }, {})).toBe('la salida')
    expect(d.salidas[0].condicion).toBe('Sí')
    expect(aplicarNombre(p, m, mapa, { id: 'I', texto: 'Llega el extracto' }, {})).toBe('el inicio')
    expect(p.disparador).toBe('Llega el extracto')
    expect(aplicarNombre(p, m, mapa, { id: 'P', texto: 'Conciliar' }, {})).toBe('el proceso')
    expect(p.nombre).toBe('Conciliar')
    expect(aplicarNombre(p, m, mapa, { id: 'F', texto: 'Preparar' }, {})).toBe('la fase')
    expect(m.fases[0].nombre).toBe('Preparar')
    expect(aplicarNombre(p, m, mapa, { id: 'E', texto: '' }, {})).toBe('el entregable')
    expect(m.actividades[k].entregable).toBeNull()
  })
  it('el evento: su texto, y vacío queda en null (no se borra el evento)', () => {
    const { p, m, k, mapa } = armar()
    const evento = (id: string, texto: string | null) => ({ id, tipo: 'mensaje' as const, momento: 'antes' as const, texto, n: null,
      unidad: '', quien: null, externo: false, destino: null, interrumpe: false })
    m.actividades[k].eventos = [evento('ev1', 'Llega el correo'), evento('ev2', 'Otro')]
    const ev = { ...mapa, V: { tipo: 'evento', actividad: k, evento: 'ev1' } as EntradaMapa, X: { tipo: 'evento', actividad: k, evento: 'nada' } as EntradaMapa }
    expect(aplicarNombre(p, m, ev, { id: 'V', texto: '  Llega el extracto ' }, {})).toBe('el evento')
    expect(m.actividades[k].eventos.map(e => e.texto)).toEqual(['Llega el extracto', 'Otro'])
    expect(aplicarNombre(p, m, ev, { id: 'V', texto: ' ' }, {})).toBe('el evento')
    expect(m.actividades[k].eventos.map(e => e.texto)).toEqual([null, 'Otro'])
    expect(m.actividades[k].eventos).toHaveLength(2)
    expect(aplicarNombre(p, m, ev, { id: 'X', texto: 'x' }, {})).toBeNull()
    expect(m.actividades[k].eventos.map(e => e.texto)).toEqual([null, 'Otro'])
  })
  it('el carril renombra el responsable de todas sus actividades', () => {
    const { p, m, mapa } = armar()
    const antes = Object.values(m.actividades).filter(a => a.responsable === 'Auxiliar contable').length
    expect(antes).toBeGreaterThan(1)
    expect(aplicarNombre(p, m, mapa, { id: 'C', texto: 'Auxiliar' }, {})).toBe('el carril')
    expect(Object.values(m.actividades).filter(a => a.responsable === 'Auxiliar').length).toBe(antes)
  })
  it('sin texto, un id desconocido o una clave de Object.prototype: nada', () => {
    const { p, m, k, mapa } = armar()
    const nombre = m.actividades[k].nombre
    expect(aplicarNombre(p, m, mapa, { id: 'T', texto: '  ' }, {})).toBeNull()
    expect(m.actividades[k].nombre).toBe(nombre)
    expect(aplicarNombre(p, m, mapa, { id: 'nada', texto: 'x' }, {})).toBeNull()
    expect(aplicarNombre(p, m, mapa, { id: 'constructor', texto: 'x' }, {})).toBeNull()
    expect(aplicarNombre(p, m, mapa, { id: 'P', texto: '' }, {})).toBeNull()
  })
  it('un texto más largo que el tope se recorta al tope (no deja el documento sin poder guardarse)', () => {
    const { p, m, k, mapa } = armar()
    aplicarNombre(p, m, mapa, { id: 'T', texto: largo }, {})
    expect(m.actividades[k].nombre).toHaveLength(TOPES.texto)
    expect(campoFueraDeTope(p)).toBeNull()
  })
})
