import { describe, it, expect } from 'vitest'
import * as C from '@/lib/captura/cambios-pedidos'
import { TOPES } from '@/lib/captura/documento'
import type { PersonaVista, SolicitudVista } from '@/lib/data/aprobaciones'

/* Task 7.4 · «Cambios pedidos en la aprobación» (spec §6.9): de qué solicitud salen los comentarios que el Resumen
   enseña, el texto de la pregunta que deja «Copiar a preguntas» (el de `registrarRespuesta` del prototipo,
   aprobacion.js:85) y por qué el botón no se puede pulsar. Lógica pura. */

const persona = (id: string, etapa: 'vobo' | 'final', nombre: string, extra: Partial<PersonaVista> = {}): PersonaVista => ({
  id, etapa, orden: 1, contacto_num: 1, nombre, cargo: null, area: null, correo: null, codigo: 'CBM-01-P3GM',
  decision: 'pendiente', comentario: null, respondida_at: null, via: null, ...extra,
})
const solicitud = (id: string, personas: PersonaVista[], extra: Partial<SolicitudVista> = {}): SolicitudVista => ({
  id, version: 'asis', numero: 1, ronda: 1, enlace_token: 't', estado: 'cambios', con_vobo: personas.some(p => p.etapa === 'vobo'),
  remitente_nombre: 'Carmen Vidal', enviada_at: '2026-12-01T15:00:00Z', cerrada_at: null, personas, ...extra,
})
const pide = (comentario: string | null, respondida_at = '2026-12-02T17:00:00Z') => ({ decision: 'cambios' as const, comentario, respondida_at, via: 'enlace' as const })
const marta = (x: Partial<PersonaVista> = {}) => persona('m', 'vobo', 'Marta Ríos', { cargo: 'Analista contable', ...x })
const carlos = (x: Partial<PersonaVista> = {}) => persona('c', 'vobo', 'Carlos Méndez', { cargo: 'Jefe de tesorería', ...x })
const rosa = (x: Partial<PersonaVista> = {}) => persona('r', 'final', 'Rosa Álvarez', { cargo: 'Jefe de contabilidad', ...x })

describe('cambiosPedidos: los de la última solicitud de la versión, si está en cambios', () => {
  it('quién (nombre y cargo), cuándo (el día de Bogotá) y qué, en el orden de la solicitud; solo quien pidió cambios', () => {
    const s = solicitud('s1', [marta(pide('Falta el paso de conciliación', '2026-12-03T03:00:00Z')), carlos({ decision: 'aprobado' }), rosa(pide('Revisar el plazo'))])
    expect(C.cambiosPedidos([s], 'asis', 1, 'cambios')).toEqual([
      { id: 'm', nombre: 'Marta Ríos', cargo: 'Analista contable', dia: '2026-12-02', comentario: 'Falta el paso de conciliación' },
      { id: 'r', nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', dia: '2026-12-02', comentario: 'Revisar el plazo' },
    ])
  })

  it('con la versión en otro estado, nada (también si la lista trae una solicitud en cambios)', () => {
    const s = solicitud('s1', [marta(pide('Falta un paso'))])
    for (const estado of ['borrador', 'revision', 'aprobado'] as const) expect(C.cambiosPedidos([s], 'asis', 1, estado), estado).toEqual([])
  })

  it('la última ronda manda: si ya no está en cambios (se reenvió, se retiró), nada; los de rondas viejas no salen', () => {
    const vieja = solicitud('s1', [marta(pide('De la ronda 1'))])
    const nueva = solicitud('s2', [marta(), rosa(pide('De la ronda 2'))], { ronda: 2 })
    expect(C.cambiosPedidos([vieja, nueva], 'asis', 1, 'cambios').map(c => c.comentario)).toEqual(['De la ronda 2'])
    // El orden de la lista no importa: la de ronda más alta.
    expect(C.cambiosPedidos([nueva, vieja], 'asis', 1, 'cambios').map(c => c.comentario)).toEqual(['De la ronda 2'])
    for (const estado of ['revision', 'retirada', 'aprobada'] as const) {
      expect(C.cambiosPedidos([vieja, { ...nueva, estado }], 'asis', 1, 'cambios'), estado).toEqual([])
    }
  })

  it('solo de esta versión y este número', () => {
    const otraVersion = solicitud('s1', [marta(pide('Del To-Be'))], { version: 'tobe' })
    const otroNumero = solicitud('s2', [marta(pide('De la v1'))], { ronda: 5 })
    expect(C.cambiosPedidos([otraVersion, otroNumero], 'asis', 2, 'cambios')).toEqual([])
    expect(C.cambiosPedidos([otraVersion, otroNumero], 'tobe', 1, 'cambios').map(c => c.comentario)).toEqual(['Del To-Be'])
  })

  it('sin fecha de respuesta, sin día', () => {
    const s = solicitud('s1', [marta({ ...pide('Falta un paso'), respondida_at: null })])
    expect(C.cambiosPedidos([s], 'asis', 1, 'cambios')[0].dia).toBeNull()
  })
})

describe('preguntaDeCambio: el texto de registrarRespuesta del prototipo', () => {
  const c = { id: 'm', nombre: 'Marta Ríos', cargo: 'Analista contable', dia: '2026-12-02', comentario: 'Falta un paso' }
  it('«Nombre (cargo) pide: comentario»; sin cargo, sin paréntesis; sin comentario, «cambios sin detallar»', () => {
    expect(C.preguntaDeCambio(c)).toBe('Marta Ríos (Analista contable) pide: Falta un paso')
    expect(C.preguntaDeCambio({ ...c, cargo: null })).toBe('Marta Ríos pide: Falta un paso')
    expect(C.preguntaDeCambio({ ...c, cargo: '' })).toBe('Marta Ríos pide: Falta un paso')
    expect(C.preguntaDeCambio({ ...c, comentario: null })).toBe('Marta Ríos (Analista contable) pide: cambios sin detallar')
    expect(C.preguntaDeCambio({ ...c, comentario: '  ' })).toBe('Marta Ríos (Analista contable) pide: cambios sin detallar')
  })
})

describe('porCopiar y motivoCopiar: lo que falta pasar a preguntas y por qué no se puede', () => {
  const cambios = [
    { id: 'm', nombre: 'Marta Ríos', cargo: 'Analista contable', dia: '2026-12-02', comentario: 'Falta un paso' },
    { id: 'r', nombre: 'Rosa Álvarez', cargo: null, dia: '2026-12-02', comentario: 'Revisar el plazo' },
  ]
  const q = (texto: string, resuelta = false) => ({ texto, resuelta })

  it('las que no están ya entre las preguntas, abiertas o resueltas', () => {
    expect(C.porCopiar(cambios, [])).toEqual(['Marta Ríos (Analista contable) pide: Falta un paso', 'Rosa Álvarez pide: Revisar el plazo'])
    expect(C.porCopiar(cambios, [q('Marta Ríos (Analista contable) pide: Falta un paso', true), q('Otra')])).toEqual(['Rosa Álvarez pide: Revisar el plazo'])
    expect(C.porCopiar(cambios, [q('Rosa Álvarez pide: Revisar el plazo'), q('Marta Ríos (Analista contable) pide: Falta un paso')])).toEqual([])
    // Dos personas que piden lo mismo con el mismo nombre (sin cargo): una sola pregunta.
    const iguales = [cambios[1], { ...cambios[1], id: 'r2' }]
    expect(C.porCopiar(iguales, [])).toEqual(['Rosa Álvarez pide: Revisar el plazo'])
  })

  it('nada que copiar: «Ya están en las preguntas.»; sin sitio para todas: el tope de preguntas; si no, null', () => {
    expect(C.motivoCopiar([], 3)).toBe('Ya están en las preguntas.')
    expect(C.motivoCopiar(['a'], 3)).toBeNull()
    expect(C.motivoCopiar(['a', 'b'], TOPES.lista - 2)).toBeNull()
    expect(C.motivoCopiar(['a', 'b'], TOPES.lista - 1)).toBe('Hasta ' + TOPES.lista + ' preguntas')
    expect(C.motivoCopiar(['a'], TOPES.lista)).toBe('Hasta ' + TOPES.lista + ' preguntas')
  })
})

/* Fix round 1 (C-m3): lo que hace «Copiar a preguntas» DENTRO de `cambiar`, contra el documento del momento (no el del
   render): todas o ninguna, como dice `motivoCopiar`. Si no copia, devuelve el motivo (el `rechazar` del cambio: ni paso
   en el deshacer, ni guardado, ni el aviso de que pasaron). */
describe('copiarAPreguntas: todas o ninguna, contra las preguntas que recibe', () => {
  const cambios = [
    { id: 'm', nombre: 'Marta Ríos', cargo: 'Analista contable', dia: '2026-12-02', comentario: 'Falta un paso' },
    { id: 'r', nombre: 'Rosa Álvarez', cargo: null, dia: '2026-12-02', comentario: 'Revisar el plazo' },
  ]
  const nueva = (texto: string) => ({ texto, n: 0 })

  it('agrega las que faltan, en orden, con `nueva`; devuelve null', () => {
    const preguntas = [{ texto: 'Otra', n: 1 }]
    expect(C.copiarAPreguntas(preguntas, cambios, nueva)).toBeNull()
    expect(preguntas.map(q => q.texto)).toEqual(['Otra', 'Marta Ríos (Analista contable) pide: Falta un paso', 'Rosa Álvarez pide: Revisar el plazo'])
  })

  it('las que ya están (en ESTA lista) no se repiten', () => {
    const preguntas = [{ texto: 'Rosa Álvarez pide: Revisar el plazo', n: 1 }]
    expect(C.copiarAPreguntas(preguntas, cambios, nueva)).toBeNull()
    expect(preguntas.map(q => q.texto)).toEqual(['Rosa Álvarez pide: Revisar el plazo', 'Marta Ríos (Analista contable) pide: Falta un paso'])
  })

  it('nada que copiar: el motivo y la lista intacta', () => {
    const preguntas = cambios.map(c => ({ texto: C.preguntaDeCambio(c), n: 1 }))
    expect(C.copiarAPreguntas(preguntas, cambios, nueva)).toBe('Ya están en las preguntas.')
    expect(preguntas).toHaveLength(2)
  })

  it('sin sitio para todas: el motivo y NINGUNA (no copia una parte)', () => {
    const preguntas = Array.from({ length: TOPES.lista - 1 }, (_, i) => ({ texto: 'q' + i, n: 1 }))
    expect(C.copiarAPreguntas(preguntas, cambios, nueva)).toBe('Hasta ' + TOPES.lista + ' preguntas')
    expect(preguntas).toHaveLength(TOPES.lista - 1)
  })
})
