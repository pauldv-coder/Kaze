import { describe, it, expect } from 'vitest'
import * as S from '@/lib/captura/seguimiento'
import type { PersonaVista, SolicitudVista } from '@/lib/data/aprobaciones'

/* Task 7.3 · Seguimiento (spec §6.1 paso 5, §6.6): lo que se dice de cada resultado del registro a mano y del retiro,
   los mensajes de avance del prototipo (aprobar.jsx:128-142) y la ventana de fechas del registro (días de Bogotá, la
   misma regla que aprobacion_registrar). Lógica pura. */

const persona = (id: string, etapa: 'vobo' | 'final', nombre: string, extra: Partial<PersonaVista> = {}): PersonaVista => ({
  id, etapa, orden: 1, contacto_num: 1, nombre, cargo: null, area: null, correo: null, codigo: 'CBM-01-P3GM',
  decision: 'pendiente', comentario: null, respondida_at: null, via: null, ...extra,
})
const solicitud = (personas: PersonaVista[], extra: Partial<SolicitudVista> = {}): SolicitudVista => ({
  id: 's1', version: 'asis', numero: 1, ronda: 1, enlace_token: 't', estado: 'revision', con_vobo: personas.some(p => p.etapa === 'vobo'),
  remitente_nombre: 'Carmen Vidal', enviada_at: '2026-12-01T15:00:00Z', cerrada_at: null, personas, ...extra,
})
const marta = (x: Partial<PersonaVista> = {}) => persona('m', 'vobo', 'Marta Ríos', x)
const carlos = (x: Partial<PersonaVista> = {}) => persona('c', 'vobo', 'Carlos Méndez', x)
const rosa = (x: Partial<PersonaVista> = {}) => persona('r', 'final', 'Rosa Álvarez', x)
const laura = (x: Partial<PersonaVista> = {}) => persona('l', 'final', 'Laura Gómez', x)
const aprobada = { decision: 'aprobado' as const, respondida_at: '2026-12-02T17:00:00Z' }

describe('avisoRegistro: los mensajes de avance del prototipo, con lo que trajo la recarga', () => {
  const base = { personaId: 'm', decision: 'aprobado' as const, nombre: 'Marta Ríos', etiqueta: 'As-Is v1' }

  it('faltan respuestas en la etapa: «Registrado. Faltan N respuesta(s) en «Etapa».»', () => {
    const antes = solicitud([marta(), carlos(), rosa()])
    const despues = solicitud([marta(aprobada), carlos(), rosa()])
    expect(S.avisoRegistro({ ...base, antes, despues })).toBe('Registrado. Faltan 1 respuesta en «Visto bueno de las áreas».')
    const tres = solicitud([marta(aprobada), carlos(), persona('x', 'vobo', 'Ximena'), rosa()])
    expect(S.avisoRegistro({ ...base, antes, despues: tres })).toBe('Registrado. Faltan 2 respuestas en «Visto bueno de las áreas».')
    const finales = solicitud([rosa(aprobada), laura()])
    expect(S.avisoRegistro({ ...base, personaId: 'r', antes: finales, despues: finales })).toBe('Registrado. Faltan 1 respuesta en «Aprobación final».')
  })

  it('el último visto bueno: «Ya están todos los vistos buenos: envía la aprobación final.»', () => {
    const despues = solicitud([marta(aprobada), carlos(aprobada), rosa()])
    expect(S.avisoRegistro({ ...base, antes: despues, despues })).toBe('Ya están todos los vistos buenos: envía la aprobación final.')
  })

  it('la última aprobación: «As-Is v1 quedó aprobada.»', () => {
    const despues = solicitud([marta(aprobada), rosa(aprobada)], { estado: 'aprobada' })
    expect(S.avisoRegistro({ ...base, personaId: 'r', antes: despues, despues })).toBe('As-Is v1 quedó aprobada.')
  })

  it('pidió cambios: lo dice con su nombre y dónde verlo (la sección del Resumen, no una pregunta: §6.9)', () => {
    const despues = solicitud([marta({ decision: 'cambios', comentario: 'Falta un paso' }), rosa()], { estado: 'cambios' })
    expect(S.avisoRegistro({ ...base, decision: 'cambios', antes: despues, despues }))
      .toBe('Marta Ríos pide cambios: está en el Resumen, en «Cambios pedidos en la aprobación». Corrige y vuelve a enviar.')
  })

  it('lo de la recarga manda: si otra persona pidió cambios entretanto, lo dice y no cuenta respuestas', () => {
    const antes = solicitud([marta(), carlos(), rosa()])
    const despues = solicitud([marta(aprobada), carlos({ decision: 'cambios', comentario: 'No' }), rosa()], { estado: 'cambios' })
    expect(S.avisoRegistro({ ...base, antes, despues })).toBe('Registrado. Carlos Méndez pidió cambios: corrige y vuelve a enviar.')
    // Y si otra respuesta llegó entretanto, cuenta la que de verdad falta: aquí ninguna.
    const completa = solicitud([marta(aprobada), carlos(aprobada), rosa()])
    expect(S.avisoRegistro({ ...base, antes, despues: completa })).toBe('Ya están todos los vistos buenos: envía la aprobación final.')
  })

  it('sin recarga (falló), con lo que había antes y esta respuesta, como el prototipo', () => {
    const antes = solicitud([marta(), carlos(aprobada), rosa()])
    expect(S.avisoRegistro({ ...base, antes, despues: null })).toBe('Ya están todos los vistos buenos: envía la aprobación final.')
    const final = solicitud([rosa(), laura(aprobada)])
    expect(S.avisoRegistro({ ...base, personaId: 'r', antes: final, despues: null })).toBe('As-Is v1 quedó aprobada.')
    expect(S.avisoRegistro({ ...base, antes: solicitud([marta(), carlos()]), despues: null })).toBe('Registrado. Faltan 1 respuesta en «Visto bueno de las áreas».')
  })
})

describe('ventanaRegistro: del día del envío (o del último visto bueno, en la final) a hoy, en días de Bogotá', () => {
  // 2026-12-05T03:00Z es todavía el 4 de diciembre en Bogotá (UTC−5).
  const ahora = new Date('2026-12-05T03:00:00Z')

  it('el mínimo es el día del envío en Bogotá y el máximo, hoy en Bogotá', () => {
    const s = solicitud([marta(), rosa()], { enviada_at: '2026-12-02T02:00:00Z' })     // 1 dic en Bogotá
    expect(S.ventanaRegistro(s, 'vobo', ahora)).toEqual({ min: '2026-12-01', max: '2026-12-04' })
  })

  it('en la final, no antes del día del último visto bueno', () => {
    const s = solicitud([marta({ decision: 'aprobado', respondida_at: '2026-12-03T04:00:00Z' }),    // 2 dic en Bogotá
      carlos({ decision: 'aprobado', respondida_at: '2026-12-01T20:00:00Z' }), rosa()], { enviada_at: '2026-12-01T15:00:00Z' })
    expect(S.ventanaRegistro(s, 'final', ahora)).toEqual({ min: '2026-12-02', max: '2026-12-04' })
    // El visto bueno no limita a su propia etapa.
    expect(S.ventanaRegistro(s, 'vobo', ahora)).toEqual({ min: '2026-12-01', max: '2026-12-04' })
  })

  it('con el reloj del navegador atrasado (hoy antes del envío), la ventana no queda vacía: el servidor decide', () => {
    const s = solicitud([marta()], { enviada_at: '2026-12-06T15:00:00Z' })
    expect(S.ventanaRegistro(s, 'vobo', ahora)).toEqual({ min: '2026-12-06', max: '2026-12-06' })
  })
})

describe('motivoRegistro: por qué «Registrar» no se puede pulsar', () => {
  const ventana = { min: '2026-12-01', max: '2026-12-04' }
  const ok = { decision: 'aprobado' as const, comentario: '', fecha: '2026-12-03', ventana }

  it('pidió cambios sin decir cuáles (también solo con blancos o saltos de línea)', () => {
    for (const comentario of ['', '   ', '\n\t ']) expect(S.motivoRegistro({ ...ok, decision: 'cambios', comentario })).toBe('Escribe qué pidió cambiar.')
    expect(S.motivoRegistro({ ...ok, decision: 'cambios', comentario: 'Falta un paso' })).toBeNull()
    expect(S.motivoRegistro(ok)).toBeNull()
  })

  it('una fecha vacía, mal formada o fuera de la ventana; los bordes entran', () => {
    const fuera = 'Elige una fecha entre el 1 dic 2026 y hoy.'
    // Las dos últimas caen entre los bordes al compararlas como texto: solo la forma del día las para.
    for (const fecha of ['', '2026-11-30', '2026-12-05', '3/12/2026', '2026-12-3', '2026-12-02T10:00', '2026-12-02 ']) expect(S.motivoRegistro({ ...ok, fecha }), fecha).toBe(fuera)
    for (const fecha of ['2026-12-01', '2026-12-04']) expect(S.motivoRegistro({ ...ok, fecha })).toBeNull()
  })
})

describe('leerRegistro: lo que se dice de cada resultado de registrarManualAction', () => {
  it('ok', () => { expect(S.leerRegistro({ ok: true }, 'Marta Ríos')).toEqual({ ok: true }) })

  it('cada código de la capa tiene su texto; los que dicen que el servidor cambió recargan', () => {
    const r = (error: string) => S.leerRegistro({ ok: false, error }, 'Marta Ríos')
    expect(r('ya_respondio')).toEqual({ ok: false, recargar: true, error: 'Marta Ríos ya había respondido: ves su respuesta.' })
    expect(r('cerrada')).toEqual({ ok: false, recargar: true, error: 'No se registró la respuesta de Marta Ríos: esta ronda ya se cerró. Ves el estado actual.' })
    expect(r('no_existe')).toEqual({ ok: false, recargar: true, error: 'No se registró la respuesta de Marta Ríos: la solicitud ya no existe. Ves el estado actual.' })
    expect(r('persona')).toEqual({ ok: false, recargar: true, error: 'No se registró la respuesta de Marta Ríos: ya no está en esta solicitud. Ves el estado actual.' })
    expect(r('etapa')).toEqual({ ok: false, recargar: true, error: 'No se registró la respuesta de Marta Ríos: la aprobación final se abre cuando lleguen todos los vistos buenos. Ves el estado actual.' })
    expect(r('fecha')).toEqual({ ok: false, recargar: false, error: 'No se registró la respuesta de Marta Ríos: la fecha no puede ser anterior al envío (ni, en la aprobación final, al último visto bueno) ni posterior a hoy.' })
    expect(r('comentario')).toEqual({ ok: false, recargar: false, error: 'Escribe qué pidió cambiar.' })
    expect(r('comentario_largo')).toEqual({ ok: false, recargar: false, error: 'El comentario pasa de 4000 caracteres: acórtalo.' })
    expect(r('invalido')).toEqual({ ok: false, recargar: false, error: 'No se registró la respuesta de Marta Ríos: el servidor no la aceptó.' })
  })

  it('un mensaje de la acción (entrada inválida, el genérico) sale tal cual, con punto final', () => {
    expect(S.leerRegistro({ ok: false, error: 'No se pudo registrar la respuesta' }, 'Marta Ríos')).toEqual({ ok: false, recargar: false, error: 'No se pudo registrar la respuesta.' })
    expect(S.leerRegistro({ ok: false, error: 'Datos inválidos' }, 'Marta Ríos')).toEqual({ ok: false, recargar: false, error: 'Datos inválidos.' })
  })

  it('un corte de red: no se sabe si llegó (dudoso), recarga y pide «Actualizar»', () => {
    expect(S.leerRegistro('sin_red', 'Marta Ríos')).toEqual({ ok: false, recargar: true, dudoso: true,
      error: 'Sin conexión: no sabemos si se registró la respuesta de Marta Ríos. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' })
  })

  it('un nombre que coincide con un código o con una clave de Object no lo confunde', () => {
    expect(S.leerRegistro({ ok: false, error: 'toString' }, 'x')).toEqual({ ok: false, recargar: false, error: 'toString.' })
    expect(S.leerRegistro({ ok: false, error: '__proto__' }, 'x')).toEqual({ ok: false, recargar: false, error: '__proto__.' })
  })
})

describe('leerRetiro: lo que se dice de cada resultado de retirarAction', () => {
  it('ok, no_abierta, no_existe, el genérico y el corte de red', () => {
    expect(S.leerRetiro({ ok: true }, 'As-Is v1')).toEqual({ ok: true })
    expect(S.leerRetiro({ ok: false, error: 'no_abierta' }, 'As-Is v1')).toEqual({ ok: false, recargar: true, error: 'As-Is v1 ya no estaba en revisión: ves su estado actual.' })
    expect(S.leerRetiro({ ok: false, error: 'no_existe' }, 'As-Is v1')).toEqual({ ok: false, recargar: true, error: 'No se retiró As-Is v1 de revisión: la solicitud ya no existe. Ves el estado actual.' })
    expect(S.leerRetiro({ ok: false, error: 'No se pudo retirar de revisión' }, 'As-Is v1')).toEqual({ ok: false, recargar: false, error: 'No se pudo retirar de revisión.' })
    expect(S.leerRetiro('sin_red', 'As-Is v1')).toEqual({ ok: false, recargar: true, dudoso: true,
      error: 'Sin conexión: no sabemos si As-Is v1 se retiró de revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' })
  })

  it('el aviso del retiro que entró', () => {
    expect(S.avisoRetiro('As-Is v1')).toBe('As-Is v1 se retiró de revisión: vuelve a estar en borrador.')
  })
})
