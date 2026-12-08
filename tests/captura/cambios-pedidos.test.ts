import { describe, it, expect } from 'vitest'
import * as C from '@/lib/captura/cambios-pedidos'
import { TOPES } from '@/lib/captura/documento'
import type { PersonaVista, SolicitudVista } from '@/lib/data/aprobaciones'

/* Task 7.4 · «Cambios pedidos en la aprobación» (spec §6.9): de qué solicitudes salen los comentarios que el Resumen
   enseña, el texto de la pregunta que deja «Copiar a preguntas» (el de `registrarRespuesta` del prototipo,
   aprobacion.js:85) y por qué el botón no se puede pulsar. Lógica pura. */

const persona = (id: string, etapa: 'vobo' | 'final', nombre: string, extra: Partial<PersonaVista> = {}): PersonaVista => ({
  id, etapa, orden: 1, contacto_num: 1, nombre, cargo: null, area: null, correo: null, codigo: 'CBM-01-P3GM',
  decision: 'pendiente', comentario: null, respondida_at: null, via: null, registrada_at: null, ...extra,
})
const solicitud = (id: string, personas: PersonaVista[], extra: Partial<SolicitudVista> = {}): SolicitudVista => ({
  id, version: 'asis', numero: 1, ronda: 1, enlace_token: 't', estado: 'cambios', con_vobo: personas.some(p => p.etapa === 'vobo'),
  remitente_nombre: 'Carmen Vidal', remitente_correo: 'carmen@cota.test', enviada_at: '2026-12-01T15:00:00Z', cerrada_at: null, personas, correos: [], ...extra,
})
const pide = (comentario: string | null, respondida_at = '2026-12-02T17:00:00Z') => ({ decision: 'cambios' as const, comentario, respondida_at, via: 'enlace' as const })
const marta = (x: Partial<PersonaVista> = {}) => persona('m', 'vobo', 'Marta Ríos', { cargo: 'Analista contable', ...x })
const carlos = (x: Partial<PersonaVista> = {}) => persona('c', 'vobo', 'Carlos Méndez', { cargo: 'Jefe de tesorería', ...x })
const rosa = (x: Partial<PersonaVista> = {}) => persona('r', 'final', 'Rosa Álvarez', { cargo: 'Jefe de contabilidad', ...x })

/* Task 7.4b (spec §6.9 enmendado, decisión del usuario 2026-12-06): la sección guarda el historial. Todas las rondas de
   la versión (su número vigente) que terminaron en cambios, la más reciente primero, cada una con su número y su fecha (el
   día de Bogotá en que se cerró), y, de cada una, quién pidió qué y cuándo. Es la traza de los ajustes: se ve en cualquier
   estado de la versión, también después de reenviarla o de aprobarla. */
describe('rondasConCambios: el historial de las rondas de la versión que terminaron en cambios', () => {
  it('cada ronda con su número, su fecha y quién pidió qué (en el orden de la solicitud), la más reciente primero', () => {
    const r1 = solicitud('s1', [marta(pide('Falta el paso de conciliación', '2026-12-03T03:00:00Z')), carlos({ decision: 'aprobado' }), rosa(pide('Revisar el plazo'))],
      { cerrada_at: '2026-12-03T03:00:00Z' })
    const r2 = solicitud('s2', [marta({ decision: 'aprobado' }), rosa(pide('Ahora falta el anexo', '2026-12-05T14:00:00Z'))],
      { ronda: 2, enviada_at: '2026-12-04T15:00:00Z', cerrada_at: '2026-12-05T14:00:00Z' })
    const esperado = [
      { id: 's2', ronda: 2, dia: '2026-12-05', cambios: [{ id: 'r', nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', dia: '2026-12-05', comentario: 'Ahora falta el anexo' }] },
      { id: 's1', ronda: 1, dia: '2026-12-02', cambios: [
        { id: 'm', nombre: 'Marta Ríos', cargo: 'Analista contable', dia: '2026-12-02', comentario: 'Falta el paso de conciliación' },
        { id: 'r', nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', dia: '2026-12-02', comentario: 'Revisar el plazo' },
      ] },
    ]
    expect(C.rondasConCambios([r1, r2], 'asis', 1)).toEqual(esperado)
    // El orden de la lista no importa.
    expect(C.rondasConCambios([r2, r1], 'asis', 1)).toEqual(esperado)
  })

  it('se ve en cualquier estado de la versión: reenviada (la última en revisión), aprobada o con la última retirada', () => {
    const r1 = solicitud('s1', [marta(pide('De la ronda 1'))], { cerrada_at: '2026-12-02T17:00:00Z' })
    for (const estado of ['revision', 'aprobada', 'retirada'] as const) {
      const r2 = solicitud('s2', [marta(), rosa()], { ronda: 2, estado })
      expect(C.rondasConCambios([r1, r2], 'asis', 1).map(r => [r.ronda, r.cambios.map(c => c.comentario)]), estado).toEqual([[1, ['De la ronda 1']]])
    }
  })

  it('las rondas que no terminaron en cambios no salen; sin ninguna, la lista vacía', () => {
    const enRevision = solicitud('s1', [marta(), rosa()], { estado: 'revision' })
    const aprobada = solicitud('s2', [marta({ decision: 'aprobado' }), rosa({ decision: 'aprobado' })], { ronda: 2, estado: 'aprobada' })
    expect(C.rondasConCambios([enRevision, aprobada], 'asis', 1)).toEqual([])
    expect(C.rondasConCambios([], 'asis', 1)).toEqual([])
  })

  it('solo de esta versión y este número', () => {
    const otraVersion = solicitud('s1', [marta(pide('Del To-Be'))], { version: 'tobe' })
    const otroNumero = solicitud('s2', [marta(pide('De la v1'))], { ronda: 5 })
    expect(C.rondasConCambios([otraVersion, otroNumero], 'asis', 2)).toEqual([])
    expect(C.rondasConCambios([otraVersion, otroNumero], 'tobe', 1).map(r => r.cambios.map(c => c.comentario))).toEqual([['Del To-Be']])
  })

  it('sin fecha de cierre, la ronda sin día; sin fecha de respuesta, la persona sin día', () => {
    const s = solicitud('s1', [marta({ ...pide('Falta un paso'), respondida_at: null })], { cerrada_at: null })
    const [r] = C.rondasConCambios([s], 'asis', 1)
    expect(r.dia).toBeNull()
    expect(r.cambios[0].dia).toBeNull()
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
