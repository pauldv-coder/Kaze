import { describe, it, expect } from 'vitest'
import * as S from '@/lib/captura/seguimiento'
import { MAX_COMENTARIO } from '@/lib/captura/aprobacion'
import type { PersonaVista, SolicitudVista } from '@/lib/data/aprobaciones'

/* Task 7.3 · Seguimiento (spec §6.1 paso 5, §6.6): lo que se dice de cada resultado del registro a mano y del retiro,
   los mensajes de avance del prototipo (aprobar.jsx:128-142) y la ventana de fechas del registro (días de Bogotá, la
   misma regla que aprobacion_registrar). Lógica pura. */

const persona = (id: string, etapa: 'vobo' | 'final', nombre: string, extra: Partial<PersonaVista> = {}): PersonaVista => ({
  id, etapa, orden: 1, contacto_num: 1, nombre, cargo: null, area: null, correo: null, codigo: 'CBM-01-P3GM',
  decision: 'pendiente', comentario: null, respondida_at: null, via: null, registrada_at: null, ...extra,
})
const solicitud = (personas: PersonaVista[], extra: Partial<SolicitudVista> = {}): SolicitudVista => ({
  id: 's1', version: 'asis', numero: 1, ronda: 1, enlace_token: 't', estado: 'revision', con_vobo: personas.some(p => p.etapa === 'vobo'),
  remitente_nombre: 'Carmen Vidal', remitente_correo: 'carmen@cota.test', enviada_at: '2026-12-01T15:00:00Z', cerrada_at: null, personas, correos: [], ...extra,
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

  // A-M5c: la ronda se retiró entre el registro y la recarga: no hay avance que contar.
  it('la ronda se retiró entretanto: lo dice, sin «Registrado. Faltan…»', () => {
    const despues = solicitud([marta(aprobada), carlos(), rosa()], { estado: 'retirada' })
    expect(S.avisoRegistro({ ...base, antes: despues, despues })).toBe('Se registró la respuesta de Marta Ríos, pero entretanto As-Is v1 se retiró de revisión.')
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

  // Fix round 1 (A-M5a): los que dicen que el servidor cambió recargan, y «Ves el estado actual» solo se dice si la
  // recarga trajo y aplicó lo vigente (`textoTrasRecarga`); aquí, sin el remate (`conEstado`).
  it('cada código de la capa tiene su texto; los que dicen que el servidor cambió recargan y rematan con la recarga', () => {
    const r = (error: string) => S.leerRegistro({ ok: false, error }, 'Marta Ríos')
    expect(r('ya_respondio')).toEqual({ ok: false, recargar: true, conEstado: true, error: 'Marta Ríos ya había respondido.' })
    expect(r('cerrada')).toEqual({ ok: false, recargar: true, conEstado: true, error: 'No se registró la respuesta de Marta Ríos: esta ronda ya se cerró.' })
    expect(r('no_existe')).toEqual({ ok: false, recargar: true, conEstado: true, error: 'No se registró la respuesta de Marta Ríos: la solicitud ya no existe.' })
    expect(r('persona')).toEqual({ ok: false, recargar: true, conEstado: true, error: 'No se registró la respuesta de Marta Ríos: ya no está en esta solicitud.' })
    expect(r('etapa')).toEqual({ ok: false, recargar: true, conEstado: true, error: 'No se registró la respuesta de Marta Ríos: la aprobación final se abre cuando lleguen todos los vistos buenos.' })
    expect(r('fecha')).toEqual({ ok: false, recargar: false, error: 'No se registró la respuesta de Marta Ríos: la fecha no puede ser anterior al envío (ni, en la aprobación final, al último visto bueno) ni posterior a hoy.' })
    expect(r('comentario')).toEqual({ ok: false, recargar: false, error: 'Escribe qué pidió cambiar.' })
    // C-m4: el tope sale de MAX_COMENTARIO, no de un 4000 escrito a mano.
    expect(r('comentario_largo')).toEqual({ ok: false, recargar: false, error: 'El comentario pasa de ' + MAX_COMENTARIO + ' caracteres: acórtalo.' })
    expect(r('invalido')).toEqual({ ok: false, recargar: false, error: 'No se registró la respuesta de Marta Ríos: el servidor no la aceptó.' })
  })

  it('un mensaje de la acción (entrada inválida) sale tal cual, con punto final', () => {
    expect(S.leerRegistro({ ok: false, error: 'Datos inválidos' }, 'Marta Ríos')).toEqual({ ok: false, recargar: false, error: 'Datos inválidos.' })
  })

  // A-M1: el genérico sale cuando la capa de datos lanzó, y pudo lanzar DESPUÉS de que el RPC entrara (fetch failed, 5xx).
  it('el genérico de la acción no es un «no»: no sabemos si entró (dudoso), recarga y remata con lo que trajo', () => {
    expect(S.NO_SE_PUDO_REGISTRAR).toBe('No se pudo registrar la respuesta')
    expect(S.leerRegistro({ ok: false, error: S.NO_SE_PUDO_REGISTRAR }, 'Marta Ríos')).toEqual({ ok: false, recargar: true, dudoso: true, conEstado: true,
      error: 'No pudimos confirmar si se registró la respuesta de Marta Ríos.' })
  })

  // A-M2: una excepción que no es un corte de red ni la navegación de Next (un 5xx, una acción que el servidor ya no
  // reconoce tras un despliegue): como la cola de guardado, «recarga la página».
  it('una excepción de la acción: no sabemos si entró; pide recargar la página', () => {
    expect(S.leerRegistro('excepcion', 'Marta Ríos')).toEqual({ ok: false, recargar: false, dudoso: true,
      error: 'No pudimos confirmar si se registró la respuesta de Marta Ríos: recarga la página para ver su estado.' })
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
  it('ok, no_abierta, no_existe, el genérico, una excepción y el corte de red', () => {
    expect(S.leerRetiro({ ok: true }, 'As-Is v1')).toEqual({ ok: true })
    // A-M5b: «ya no estaba en revisión» mentía si otra persona la había retirado y reenviado (sigue en revisión, en
    // otra ronda): lo que se sabe es que esa ronda se cerró.
    expect(S.leerRetiro({ ok: false, error: 'no_abierta' }, 'As-Is v1')).toEqual({ ok: false, recargar: true, conEstado: true,
      error: 'No se retiró As-Is v1 de revisión: esa ronda ya se había cerrado.' })
    expect(S.leerRetiro({ ok: false, error: 'no_existe' }, 'As-Is v1')).toEqual({ ok: false, recargar: true, conEstado: true,
      error: 'No se retiró As-Is v1 de revisión: la solicitud ya no existe.' })
    expect(S.NO_SE_PUDO_RETIRAR).toBe('No se pudo retirar de revisión')
    expect(S.leerRetiro({ ok: false, error: S.NO_SE_PUDO_RETIRAR }, 'As-Is v1')).toEqual({ ok: false, recargar: true, dudoso: true, conEstado: true,
      error: 'No pudimos confirmar si As-Is v1 se retiró de revisión.' })
    expect(S.leerRetiro({ ok: false, error: 'Datos inválidos' }, 'As-Is v1')).toEqual({ ok: false, recargar: false, error: 'Datos inválidos.' })
    expect(S.leerRetiro('excepcion', 'As-Is v1')).toEqual({ ok: false, recargar: false, dudoso: true,
      error: 'No pudimos confirmar si As-Is v1 se retiró de revisión: recarga la página para ver su estado.' })
    expect(S.leerRetiro('sin_red', 'As-Is v1')).toEqual({ ok: false, recargar: true, dudoso: true,
      error: 'Sin conexión: no sabemos si As-Is v1 se retiró de revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' })
  })

  it('el aviso del retiro que entró', () => {
    expect(S.avisoRetiro('As-Is v1')).toBe('As-Is v1 se retiró de revisión: vuelve a estar en borrador.')
  })
})

describe('textoTrasRecarga: «Ves el estado actual» solo si la recarga lo trajo y lo aplicó (A-M5a)', () => {
  it('con remate: según la recarga; sin remate, tal cual', () => {
    const l = { ok: false as const, recargar: true, conEstado: true as const, error: 'No se registró la respuesta de Marta Ríos: esta ronda ya se cerró.' }
    expect(S.textoTrasRecarga(l, true)).toBe('No se registró la respuesta de Marta Ríos: esta ronda ya se cerró. Ves el estado actual.')
    expect(S.textoTrasRecarga(l, false)).toBe('No se registró la respuesta de Marta Ríos: esta ronda ya se cerró. Pulsa «Actualizar» para ver el estado actual.')
    const sinRed = S.leerRegistro('sin_red', 'Marta Ríos')
    if (sinRed.ok) throw new Error('ok')
    expect(S.textoTrasRecarga(sinRed, true)).toBe(sinRed.error)
    expect(S.textoTrasRecarga(sinRed, false)).toBe(sinRed.error)
  })
})

/* A-M6 · `seguirAccion`: lo que el editor hacía en `seguir` (Task 7.3), en lógica pura para que sus guardias tengan
   prueba: no entra con otra acción en curso; si el editor se fue mientras viajaba, calla; la navegación de Next se
   relanza; un corte de red y cualquier otra excepción se vuelven valores (A-M2); tras un error que pide recargar, el
   texto dice si la recarga trajo lo vigente (A-M5a); tras el ok, la recarga, y si no trajo, `siNoTrae`. */
describe('seguirAccion', () => {
  const sol = solicitud([marta(), rosa()])
  const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' })
  function montaje(over: Partial<S.DepsSeguir> = {}) {
    const llamadas: string[] = []
    const estado = { vivo: true, ocupado: false }
    const deps: S.DepsSeguir = {
      ocupado: () => estado.ocupado,
      empezar: () => { llamadas.push('empezar') },
      terminar: () => { llamadas.push('terminar') },
      vivo: () => estado.vivo,
      accion: async () => { llamadas.push('accion'); return { ok: true } },
      leer: r => S.leerRegistro(r, 'Marta Ríos'),
      esCorteDeRed: e => e instanceof TypeError,
      esNavegacion: e => e === redirect,
      relanzar: () => { llamadas.push('relanzar') },
      registrarError: () => { llamadas.push('registrarError') },
      recargar: async () => { llamadas.push('recargar'); return [sol] },
      avisar: t => { llamadas.push('avisar: ' + t) },
      siNoTrae: () => { llamadas.push('siNoTrae') },
      ...over,
    }
    return { llamadas, estado, deps }
  }
  const CALLADO = { ok: false, error: null, dudoso: false }

  it('con otra acción en curso (o sin editor) no hace nada', async () => {
    const m = montaje(); m.estado.ocupado = true
    expect(await S.seguirAccion(m.deps)).toEqual(CALLADO)
    expect(m.llamadas).toEqual([])
  })

  it('el ok: la acción, la recarga, y devuelve lo que trajo', async () => {
    const m = montaje()
    expect(await S.seguirAccion(m.deps)).toEqual({ ok: true, solicitudes: [sol] })
    expect(m.llamadas).toEqual(['empezar', 'accion', 'recargar', 'terminar'])
  })

  it('el ok con la recarga sin traer (o sin aplicar): siNoTrae; si el editor ya no está, tampoco eso', async () => {
    const m = montaje({ recargar: async () => null })
    expect(await S.seguirAccion(m.deps)).toEqual({ ok: true, solicitudes: null })
    expect(m.llamadas).toEqual(['empezar', 'accion', 'siNoTrae', 'terminar'])
    const n = montaje(); n.deps.recargar = async () => { n.estado.vivo = false; return null }
    await S.seguirAccion(n.deps)
    expect(n.llamadas).toEqual(['empezar', 'accion', 'terminar'])
  })

  it('si el editor se fue mientras la acción viajaba: calla (ni lee, ni recarga, ni avisa)', async () => {
    const m = montaje(); m.deps.accion = async () => { m.estado.vivo = false; return { ok: false, error: 'cerrada' } }
    expect(await S.seguirAccion(m.deps)).toEqual(CALLADO)
    expect(m.llamadas).toEqual(['empezar', 'terminar'])
    const n = montaje(); n.deps.accion = async () => { n.estado.vivo = false; throw redirect }
    expect(await S.seguirAccion(n.deps)).toEqual(CALLADO)
    expect(n.llamadas).toEqual(['empezar', 'terminar'])
  })

  it('un código que pide recargar: recarga y el texto dice si trajo lo vigente; si el editor se fue en la recarga, calla', async () => {
    const m = montaje({ accion: async () => ({ ok: false, error: 'cerrada' }) })
    const texto = 'No se registró la respuesta de Marta Ríos: esta ronda ya se cerró. Ves el estado actual.'
    expect(await S.seguirAccion(m.deps)).toEqual({ ok: false, error: texto, dudoso: false })
    expect(m.llamadas).toEqual(['empezar', 'recargar', 'avisar: ' + texto, 'terminar'])
    const n = montaje({ accion: async () => ({ ok: false, error: 'cerrada' }), recargar: async () => null })
    expect(await S.seguirAccion(n.deps)).toEqual({ ok: false, dudoso: false,
      error: 'No se registró la respuesta de Marta Ríos: esta ronda ya se cerró. Pulsa «Actualizar» para ver el estado actual.' })
    const o = montaje({ accion: async () => ({ ok: false, error: 'cerrada' }) }); o.deps.recargar = async () => { o.estado.vivo = false; return [sol] }
    expect(await S.seguirAccion(o.deps)).toEqual(CALLADO)
    expect(o.llamadas).toEqual(['empezar', 'terminar'])
  })

  it('un código que no pide recargar: lo dice sin recargar', async () => {
    const m = montaje({ accion: async () => ({ ok: false, error: 'fecha' }) })
    const r = await S.seguirAccion(m.deps)
    expect(r.ok).toBe(false)
    expect(m.llamadas).toEqual(['empezar', 'avisar: ' + (r.ok ? '' : r.error), 'terminar'])
  })

  it('el genérico de la acción (A-M1): dudoso, recarga', async () => {
    const m = montaje({ accion: async () => ({ ok: false, error: S.NO_SE_PUDO_REGISTRAR }) })
    expect(await S.seguirAccion(m.deps)).toEqual({ ok: false, dudoso: true, error: 'No pudimos confirmar si se registró la respuesta de Marta Ríos. Ves el estado actual.' })
    expect(m.llamadas).toContain('recargar')
  })

  it('un corte de red: dudoso, recarga', async () => {
    const m = montaje({ accion: async () => { throw new TypeError('Failed to fetch') } })
    const r = await S.seguirAccion(m.deps)
    expect(r).toEqual({ ok: false, dudoso: true, error: 'Sin conexión: no sabemos si se registró la respuesta de Marta Ríos. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' })
    expect(m.llamadas).toEqual(['empezar', 'recargar', 'avisar: ' + (r.ok ? '' : r.error), 'terminar'])
  })

  it('la navegación de Next (sesión caducada) se relanza, sin aviso', async () => {
    const m = montaje({ accion: async () => { throw redirect } })
    expect(await S.seguirAccion(m.deps)).toEqual(CALLADO)
    expect(m.llamadas).toEqual(['empezar', 'relanzar', 'terminar'])
  })

  it('otra excepción (A-M2): se registra, se dice («recarga la página») y no se relanza', async () => {
    const m = montaje({ accion: async () => { throw new Error('An unexpected response was received from the server.') } })
    const texto = 'No pudimos confirmar si se registró la respuesta de Marta Ríos: recarga la página para ver su estado.'
    expect(await S.seguirAccion(m.deps)).toEqual({ ok: false, error: texto, dudoso: true })
    expect(m.llamadas).toEqual(['empezar', 'registrarError', 'avisar: ' + texto, 'terminar'])
  })
})
