import { describe, expect, it } from 'vitest'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { conInfoDeVersiones } from '@/lib/captura/modelo'
import { etapasDeSolicitud, MAX_PERSONAS, seleccionInicial, type Seleccion } from '@/lib/captura/aprobacion'
import { TEXTO_MOTIVO } from '@/lib/captura/editor'
import {
  enviarCopia, estadoEnvio, excepcionEnvio, falloDeEnvio, leerEnvio, SIN_CONTACTOS, type DiagramaCopia, type PasosEnvio, type RespuestaEnvio,
} from '@/lib/captura/envio'
import type { ResultadoExclusivo } from '@/lib/captura/guardado'
import { MAX_SVG } from '@/lib/captura/svg'
import { bytesUtf8 } from '@/lib/captura/svg-dibujo'
import type { ProcesoVista } from '@/lib/captura/tipos'
import { semillaPrototipo } from './_fixtures'

/* Task 7.1 (spec §6.1): enviar a revisión desde la pestaña Aprobación. La puerta del botón (las reglas del
   prototipo con sus mismos mensajes), lo que ve el usuario con cada respuesta del servidor, y el envío
   en sí: la revisión y el SVG salen de la copia EXACTA que se envía (la lección de la 6.3), y si la copia
   cambia antes de la acción, la acción no corre. */

const VERIF = { u_marta: 'P3GM', u_diego: 'D7KX', u_rosa: 'R4TN', u_carlos: 'C8WQ', u_laura: 'L5HZ' }
const INFO = { asis: { numero: 1, estado: 'borrador' as const }, tobe: { numero: 1, estado: 'borrador' as const } }
const semilla = (): ProcesoVista => conInfoDeVersiones(documentoDesdePrototipo(semillaPrototipo(), VERIF), INFO)
/** Vobo Marta y Carlos; final Rosa y Laura (la RACI de la semilla). */
const prellenada = (p: ProcesoVista): Seleccion => seleccionInicial(p.participantes, null)
const LISTA0 = { tipo: 'lista', errores: 0 } as const

describe('estadoEnvio: la puerta del botón, con los mensajes del prototipo', () => {
  it('la semilla con la RACI prellenada y el diagrama revisado sin errores se puede enviar', () => {
    const p = semilla()
    const e = estadoEnvio(p, p.versiones.asis, prellenada(p), LISTA0)
    expect(e).toMatchObject({ bloqueos: [], repetidos: [], sinCorreo: [], motivo: null })
    expect(e.seleccion).toEqual({ conVobo: true, vobo: ['u_marta', 'u_carlos'], final: ['u_rosa', 'u_laura'] })
  })

  it('sin contactos: primero hay que agregarlos en el Resumen', () => {
    const p = semilla(); p.participantes = []
    expect(estadoEnvio(p, p.versiones.asis, { conVobo: false, vobo: [], final: [] }, LISTA0).motivo).toBe(SIN_CONTACTOS)
    expect(SIN_CONTACTOS).toBe('Primero agrega los contactos con su correo en el Resumen (Contactos y RACI).')
  })

  it('cada bloqueo de reglasEnvio con su mensaje, en el orden de las reglas', () => {
    const p = semilla()
    const m = p.versiones.asis
    const sinActs = { ...m, actividades: {} }
    expect(estadoEnvio(p, sinActs, prellenada(p), LISTA0)).toMatchObject({ bloqueos: ['sin_actividades'],
      motivo: 'Aún no hay actividades. Empieza por listarlas, cada una en su fase.' })
    expect(estadoEnvio(p, m, { conVobo: false, vobo: [], final: [] }, LISTA0))
      .toMatchObject({ bloqueos: ['sin_final'], motivo: 'Elige quién aprueba al final.' })
    expect(estadoEnvio(p, m, { conVobo: true, vobo: [], final: ['u_rosa'] }, LISTA0))
      .toMatchObject({ bloqueos: ['vobo_vacio'], motivo: 'Elige quién da el visto bueno de las áreas.' })
    expect(estadoEnvio(p, m, { conVobo: true, vobo: ['u_marta', 'u_rosa'], final: ['u_rosa', 'u_marta'] }, LISTA0)).toMatchObject({
      bloqueos: ['repetidos'], repetidos: ['Marta Ríos', 'Rosa Álvarez'],
      motivo: 'Una persona no puede estar en las dos etapas: Marta Ríos, Rosa Álvarez.' })
    // Sin aprobador final y sin actividades: manda la primera regla.
    expect(estadoEnvio(p, sinActs, { conVobo: false, vobo: [], final: [] }, LISTA0).motivo).toBe('Aún no hay actividades. Empieza por listarlas, cada una en su fase.')
  })

  it('el visto bueno que no se pide no cuenta: ni vacío ni repetido', () => {
    const p = semilla()
    expect(estadoEnvio(p, p.versiones.asis, { conVobo: false, vobo: ['u_rosa'], final: ['u_rosa'] }, LISTA0)).toMatchObject({ bloqueos: [], motivo: null })
  })

  it(`más de MAX_PERSONAS elegidas bloquea (el tope de aprobacion_enviar), con su mensaje`, () => {
    const p = semilla()
    for (let i = 0; i < MAX_PERSONAS; i++) p.participantes.push({ id: 'u_x' + i, num: 10 + i, nombre: 'P' + i, rol: '', departamento: '', correo: 'p' + i + '@ejemplo.co', papel: 'aprueba', verif: 'ZZZZ' })
    const todos = p.participantes.map(c => c.id)
    const sel = { conVobo: false, vobo: [], final: todos.slice(0, MAX_PERSONAS) }
    expect(estadoEnvio(p, p.versiones.asis, sel, LISTA0).motivo).toBeNull()
    expect(estadoEnvio(p, p.versiones.asis, { ...sel, final: todos.slice(0, MAX_PERSONAS + 1) }, LISTA0))
      .toMatchObject({ bloqueos: ['demasiadas_personas'], motivo: 'Hasta 100 personas por envío.' })
    expect(MAX_PERSONAS).toBe(100)
  })

  it('el diagrama: calculándose o con el cálculo fallido bloquea (revisionBloquea); con errores, el texto del prototipo', () => {
    const p = semilla()
    const m = p.versiones.asis
    const sel = prellenada(p)
    expect(estadoEnvio(p, m, sel, { tipo: 'calculando' }).motivo).toBe('Revisando el diagrama…')
    expect(estadoEnvio(p, m, sel, { tipo: 'fallo' }).motivo).toBe('No se pudo revisar el diagrama: mientras tanto no se puede enviar a revisión.')
    expect(estadoEnvio(p, m, sel, { tipo: 'lista', errores: 1 })).toMatchObject({ bloqueos: ['errores_diagrama'],
      motivo: 'El diagrama tiene un error: corrígelos antes de enviarlo.' })
    expect(estadoEnvio(p, m, sel, { tipo: 'lista', errores: 3 }).motivo).toBe('El diagrama tiene 3 errores: corrígelos antes de enviarlo.')
    // Las reglas de la selección van antes que el diagrama.
    expect(estadoEnvio(p, m, { ...sel, final: [] }, { tipo: 'calculando' }).motivo).toBe('Elige quién aprueba al final.')
  })

  it('personas sin correo válido: solo avisan (no bloquean)', () => {
    const p = semilla()
    p.participantes.find(c => c.id === 'u_rosa')!.correo = ''
    p.participantes.find(c => c.id === 'u_carlos')!.correo = 'carlos@'
    const e = estadoEnvio(p, p.versiones.asis, prellenada(p), LISTA0)
    expect(e).toMatchObject({ bloqueos: [], motivo: null })
    expect(e.sinCorreo.sort()).toEqual(['Carlos Méndez', 'Rosa Álvarez'])
  })

  it('la selección que viaja deja fuera a quien ya no está en los contactos (un conflicto lo borró)', () => {
    const p = semilla()
    const sel = prellenada(p)
    p.participantes = p.participantes.filter(c => c.id !== 'u_laura' && c.id !== 'u_marta')
    const e = estadoEnvio(p, p.versiones.asis, sel, LISTA0)
    expect(e.seleccion).toEqual({ conVobo: true, vobo: ['u_carlos'], final: ['u_rosa'] })
    expect(e.motivo).toBeNull()
    // Sin nadie en la final tras podar, bloquea.
    p.participantes = p.participantes.filter(c => c.id !== 'u_rosa')
    expect(estadoEnvio(p, p.versiones.asis, sel, LISTA0).motivo).toBe('Elige quién aprueba al final.')
  })
})

// Fix round 1 de la 7.2–7.4 (A-M2): una excepción que no es un corte ni la navegación de Next (un 5xx, una acción que
// el servidor ya no reconoce tras un despliegue): como la cola de guardado, «recarga la página».
describe('excepcionEnvio', () => {
  it('no sabemos si llegó; pide recargar la página', () => {
    expect(excepcionEnvio('As-Is v1')).toBe('No pudimos confirmar si As-Is v1 se envió a revisión: recarga la página para ver su estado.')
  })
})

describe('leerEnvio: lo que ve el usuario tras `cola.exclusivo(rev => enviarARevisionAction(…))`', () => {
  const e = 'As-Is v1'
  const okCola: ResultadoExclusivo = { ok: true, rev: 4 }
  const leer = (r: RespuestaEnvio) => leerEnvio(okCola, { r }, e)

  it('la acción entró', () => {
    expect(leer({ ok: true, solicitudId: 's', rev: 5 })).toEqual({ ok: true })
  })
  it('rev: otra escritura llegó antes; no se envió y se recarga', () => {
    expect(leer({ ok: false, error: 'rev' })).toEqual({ ok: false, recargar: true,
      error: 'Alguien más actualizó este proceso: no se envió As-Is v1 a revisión. Vuelve a intentarlo.' })
  })
  it('abierta, aprobada y sin_version: el servidor ya cambió; se ve su estado actual', () => {
    // «Ves el estado actual» ya no se dice aquí: lo completa el editor con `textoTrasRecarga`, según la recarga lo haya traído (8.2).
    expect(leer({ ok: false, error: 'abierta' })).toEqual({ ok: false, recargar: true, conEstado: true, error: 'As-Is v1 ya está en revisión.' })
    expect(leer({ ok: false, error: 'aprobada' })).toEqual({ ok: false, recargar: true, conEstado: true, error: 'As-Is v1 ya está aprobada.' })
    expect(leer({ ok: false, error: 'sin_version' })).toEqual({ ok: false, recargar: true, conEstado: true,
      error: 'No se envió As-Is v1 a revisión: la versión ya no existe.' })
  })
  it('no_existe no recarga; invalido sí (la copia de la pantalla puede ser vieja)', () => {
    expect(leer({ ok: false, error: 'no_existe' })).toEqual({ ok: false, recargar: false, error: 'No se envió As-Is v1 a revisión: ' + TEXTO_MOTIVO.no_existe + '.' })
    expect(leer({ ok: false, error: 'invalido' })).toEqual({ ok: false, recargar: true, error: 'No se envió As-Is v1 a revisión: ' + TEXTO_MOTIVO.respuesta + '.' })
  })
  it('diagrama y documento_grande: dicen qué pasó y no recargan; el del diagrama no promete que reintentar sirva', () => {
    expect(leer({ ok: false, error: 'diagrama' })).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: el servidor no aceptó el dibujo de su diagrama.' })
    expect(leer({ ok: false, error: 'documento_grande' })).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: el proceso es demasiado grande para enviarlo. Acorta los textos más largos.' })
  })
  it('ocupado: otra persona tiene el proceso; dice que se reintente y no recarga', () => {
    expect(leer({ ok: false, error: 'ocupado' })).toEqual({ ok: false, recargar: false,
      error: 'Otra persona está actualizando este proceso en este momento. Vuelve a intentarlo en unos segundos.' })
  })
  it('los bloqueos que el servidor volvió a encontrar (y sus códigos de la función): con sus mensajes, y se recarga', () => {
    expect(leer({ ok: false, bloqueos: ['sin_final', 'errores_diagrama'] })).toEqual({ ok: false, recargar: true,
      error: 'No se envió As-Is v1 a revisión. Elige quién aprueba al final. El diagrama tiene errores: corrígelos antes de enviarlo.' })
    expect(leer({ ok: false, bloqueos: ['demasiadas_personas'] })).toEqual({ ok: false, recargar: true,
      error: 'No se envió As-Is v1 a revisión. Hasta 100 personas por envío.' })
    expect(leer({ ok: false, error: 'repetidos' })).toEqual({ ok: false, recargar: true,
      error: 'No se envió As-Is v1 a revisión. Una persona no puede estar en las dos etapas.' })
    expect(leer({ ok: false, error: 'vobo_vacio' })).toEqual({ ok: false, recargar: true,
      error: 'No se envió As-Is v1 a revisión. Elige quién da el visto bueno de las áreas.' })
    expect(leer({ ok: false, error: 'sin_final' })).toEqual({ ok: false, recargar: true,
      error: 'No se envió As-Is v1 a revisión. Elige quién aprueba al final.' })
  })
  it('datos_persona: qué dato de quién pasa del tope, y dónde se corrige', () => {
    expect(leer({ ok: false, error: 'datos_persona', contacto: 'Rosa Álvarez', campo: 'cargo', maximo: 200 })).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: el cargo de «Rosa Álvarez» pasa de 200 caracteres. Corrígelo en el Resumen.' })
    expect(leer({ ok: false, error: 'datos_persona', contacto: 'X', campo: 'area', maximo: 200 })).toMatchObject({ error: expect.stringContaining('el área de «X»') })
  })
  it('el mensaje de la acción (lo que no es un código): con punto, y se recarga', () => {
    expect(leer({ ok: false, error: 'No se pudo enviar a revisión' })).toEqual({ ok: false, recargar: true, error: 'No se pudo enviar a revisión.' })
    expect(leer({ ok: false, error: 'constructor' })).toEqual({ ok: false, recargar: true, error: 'constructor.' })
  })
  it('el vaciado previo no dejó una base cierta: la acción no corrió', () => {
    expect(leerEnvio({ ok: false, motivo: 'conflicto' }, {}, e)).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.' })
    expect(leerEnvio({ ok: false, motivo: 'estructura' }, {}, e)).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: tus cambios pendientes no se pudieron guardar (' + TEXTO_MOTIVO.estructura + ').' })
  })
  it('sin conexión al vaciar: la acción no corrió, así que no se envió', () => {
    expect(leerEnvio({ ok: false, motivo: 'sin_conexion' }, {}, e)).toEqual({ ok: false, recargar: true,
      error: 'Sin conexión: no se envió As-Is v1 a revisión. Vuelve a intentarlo cuando vuelva la conexión.' })
  })
  it('sin conexión en la acción: no se sabe si llegó (pudo correr); se recarga y el aviso pide «Actualizar» (A-M3)', () => {
    expect(leerEnvio('sin_red', {}, e)).toEqual({ ok: false, recargar: true, dudoso: true,
      error: 'Sin conexión: no sabemos si As-Is v1 llegó a enviarse a revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' })
  })
  it('la copia cambió antes de la acción: no se envió, sin recargar', () => {
    expect(leerEnvio(okCola, { cambio: true }, e)).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: el proceso cambió mientras se preparaba el envío. Vuelve a intentarlo.' })
  })
  it('la cola dio ok pero no hay respuesta de la acción: error, nunca éxito', () => {
    expect(leerEnvio(okCola, {}, e)).toEqual({ ok: false, recargar: true, error: 'No se envió As-Is v1 a revisión: ' + TEXTO_MOTIVO.respuesta + '.' })
  })
})

/* ---------- el envío ---------- */

const REVISION_OK = { errores: [], avisos: [] }
const diagramaCon = (xml: string | null) => ({ xml, mapa: {}, geo: null, marcas: {}, avisos: [], resumen: null, siguientes: {} }) as unknown as DiagramaCopia['diagrama']
const calculoOk = (xml: string | null = '<bpmn/>'): DiagramaCopia => ({ revision: REVISION_OK, diagrama: diagramaCon(xml) })

/** Un juego de pasos con dobles que anotan lo que se llamó. `rev` es el de la cola; `respuesta`, la de la acción. */
function pasos(over: Partial<PasosEnvio> = {}, a: { respuesta?: RespuestaEnvio; rev?: number } = {}) {
  const copia = semilla()
  const log = {
    calculado: [] as ProcesoVista[], dibujado: [] as string[], enviado: [] as { rev: number; seleccion: Seleccion; svg: string }[],
    fijado: [] as number[], exclusivo: 0,
  }
  const p: PasosEnvio = {
    copia, version: 'asis', seleccion: prellenada(copia), previo: null,
    vigente: () => copia,
    calcular: async c => { log.calculado.push(c); return calculoOk() },
    dibujar: async xml => { log.dibujado.push(xml); return '<svg>' + xml + '</svg>' },
    exclusivo: async fn => {
      log.exclusivo++
      const rev = a.rev ?? 7
      const nuevo = await fn(rev)
      log.fijado.push(nuevo)
      return { ok: true, rev: nuevo }
    },
    enviar: async (rev, seleccion, svg) => { log.enviado.push({ rev, seleccion, svg }); return a.respuesta ?? { ok: true, solicitudId: 's', rev: rev + 1 } },
    esCorteDeRed: e => e instanceof TypeError && e.message === 'Failed to fetch',
    ...over,
  }
  return { p, log, copia: p.copia }
}

describe('enviarCopia: la revisión, el SVG y la acción son de la copia exacta que se envía', () => {
  it('envía con la selección, el rev de la cola y el SVG dibujado del diagrama de ESTA copia; fija el rev nuevo', async () => {
    const { p, log, copia } = pasos()
    expect(await enviarCopia(p)).toEqual({ ok: true })
    expect(log.calculado).toEqual([copia])
    expect(log.dibujado).toEqual(['<bpmn/>'])
    expect(log.enviado).toEqual([{ rev: 7, seleccion: prellenada(copia), svg: '<svg><bpmn/></svg>' }])
    expect(log.fijado).toEqual([8])
  })

  it('reutiliza la revisión que ya calculó la pestaña SOLO si es de esta copia y versión', async () => {
    const otra = semilla()
    const previo = { de: otra, version: 'asis' as const, ...calculoOk('<de-otra/>') }
    const a = pasos({ previo })
    await enviarCopia(a.p)
    expect(a.log.calculado).toEqual([a.copia])               // la de otra copia no vale: se calcula la de esta
    expect(a.log.dibujado).toEqual(['<bpmn/>'])
    const b = pasos()
    b.p.previo = { de: b.copia, version: 'tobe', ...calculoOk('<tobe/>') }
    await enviarCopia(b.p)
    expect(b.log.calculado).toEqual([b.copia])               // ni la de otra versión
    const c = pasos()
    c.p.previo = { de: c.copia, version: 'asis', ...calculoOk('<esta/>') }
    await enviarCopia(c.p)
    expect(c.log.calculado).toEqual([])                       // la de esta copia, sí
    expect(c.log.dibujado).toEqual(['<esta/>'])
  })

  it('con errores en el diagrama de esta copia no dibuja ni toca la cola', async () => {
    const { p, log } = pasos({ calcular: async () => ({ revision: { errores: [{ texto: 'x', ir: { tab: 'diagrama' }, ids: [] }], avisos: [] }, diagrama: diagramaCon('<x/>') }) as unknown as DiagramaCopia })
    expect(await enviarCopia(p)).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión. El diagrama tiene un error: corrígelos antes de enviarlo.' })
    expect(log.dibujado).toEqual([])
    expect(log.exclusivo).toBe(0)
  })

  it('un bloqueo de las reglas (sin aprobador final) no envía', async () => {
    const { p, log } = pasos({ seleccion: { conVobo: false, vobo: [], final: [] } })
    expect(await enviarCopia(p)).toEqual({ ok: false, recargar: false, error: 'No se envió As-Is v1 a revisión. Elige quién aprueba al final.' })
    expect(log.exclusivo).toBe(0)
  })

  it('si no se pudo revisar el diagrama, no envía', async () => {
    const { p, log } = pasos({ calcular: async () => { throw new Error('worker') } })
    expect(await enviarCopia(p)).toEqual({ ok: false, recargar: false,
      error: 'No se pudo revisar el diagrama: no se envió As-Is v1 a revisión. Vuelve a intentarlo.' })
    expect(log.exclusivo).toBe(0)
  })

  it('sin XML o si el dibujo falla, no envía sin diagrama (decisión 2026-09-25: error visible)', async () => {
    const texto = 'No se pudo dibujar el diagrama: no se envió As-Is v1 a revisión. Vuelve a intentarlo.'
    const a = pasos({ calcular: async () => calculoOk(null) })
    expect(await enviarCopia(a.p)).toEqual({ ok: false, recargar: false, error: texto })
    expect(a.log.exclusivo).toBe(0)
    const b = pasos({ dibujar: async () => { throw new Error('sin-visor') } })
    expect(await enviarCopia(b.p)).toEqual({ ok: false, recargar: false, error: texto })
    expect(b.log.exclusivo).toBe(0)
  })

  it('si la copia cambió antes de la acción (dentro de exclusivo), la acción no corre y el rev no se toca', async () => {
    const otra = semilla()
    // La copia en pantalla es la misma hasta que se toma la cola: ahí ya es otra (un conflicto adoptado al vaciar).
    const { p, log } = pasos()
    p.vigente = () => (log.exclusivo > 0 ? otra : p.copia)
    expect(await enviarCopia(p)).toEqual({ ok: false, recargar: false,
      error: 'No se envió As-Is v1 a revisión: el proceso cambió mientras se preparaba el envío. Vuelve a intentarlo.' })
    expect(log.enviado).toEqual([])
    expect(log.fijado).toEqual([7])
  })

  it('sin editor (se fue: `vigente()` da null) no envía, ni antes de tomar la cola ni al tenerla', async () => {
    const a = pasos()
    a.p.vigente = () => null
    expect(await enviarCopia(a.p)).toMatchObject({ ok: false })
    expect(a.log.exclusivo).toBe(0)
    const b = pasos()
    b.p.vigente = () => (b.log.exclusivo > 0 ? null : b.p.copia)
    expect(await enviarCopia(b.p)).toMatchObject({ ok: false })
    expect(b.log.enviado).toEqual([])
    expect(b.log.fijado).toEqual([7])
  })

  it('si la copia ya cambió antes de tomar la cola, ni siquiera la toma', async () => {
    const otra = semilla()
    const { p, log } = pasos()
    p.vigente = () => otra
    expect(await enviarCopia(p)).toMatchObject({ ok: false, error: expect.stringContaining('el proceso cambió mientras se preparaba el envío') })
    expect(log.exclusivo).toBe(0)
  })

  it('con `rev` la acción no entró: se devuelve el rev que había (el del conflicto es de OTRA escritura)', async () => {
    const { p, log } = pasos({}, { respuesta: { ok: false, error: 'rev' } })
    expect(await enviarCopia(p)).toMatchObject({ ok: false, recargar: true })
    expect(log.fijado).toEqual([7])
  })

  it('un corte de red se vuelve el aviso de sin conexión; cualquier otra excepción (la navegación) se propaga', async () => {
    const corte = pasos({ enviar: async () => { throw new TypeError('Failed to fetch') } })
    corte.p.exclusivo = async fn => { await fn(7); return { ok: true, rev: 7 } }
    expect(await enviarCopia(corte.p)).toEqual({ ok: false, recargar: true, dudoso: true,
      error: 'Sin conexión: no sabemos si As-Is v1 llegó a enviarse a revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' })
    const nav = new Error('NEXT_REDIRECT')
    const otra = pasos({ enviar: async () => { throw nav } })
    otra.p.exclusivo = async fn => { await fn(7); return { ok: true, rev: 7 } }
    await expect(enviarCopia(otra.p)).rejects.toBe(nav)
  })

  it('el SVG que viaja va sin las capas de interacción de bpmn-js (I1 de la revisión, spec §6.5)', async () => {
    const dibujo = '<svg><g class="djs-element djs-shape" data-element-id="Act_1" style="display: block;"><g class="djs-visual"><text>Hola</text></g>' +
      '<rect class="djs-hit djs-hit-all" width="9"/><rect class="djs-outline" width="9"/></g></svg>'
    const { p, log } = pasos({ dibujar: async () => dibujo })
    expect(await enviarCopia(p)).toEqual({ ok: true })
    expect(log.enviado.map(x => x.svg)).toEqual(['<svg><g class="djs-element djs-shape"><g class="djs-visual"><text>Hola</text></g></g></svg>'])
  })

  describe('el tope del SVG (MAX_SVG, en bytes UTF-8 y ya sin las capas) se mira en el cliente, antes de tomar la cola', () => {
    const grande = (relleno: string, n: number) => '<svg><text>' + relleno.repeat(n) + '</text></svg>'
    const MARCO = bytesUtf8(grande('', 0))
    const texto = (mb: string) => 'No se puede enviar As-Is v1 a revisión: su diagrama pesa ' + mb + ' MB y el máximo es 2 MB. Para enviarlo, divide el proceso en otros más pequeños.'

    it('por encima: no se envía, con su mensaje (sin «Vuelve a intentarlo») y el peso redondeado hacia arriba', async () => {
      const { p, log } = pasos({ dibujar: async () => grande('a', MAX_SVG - MARCO + 1) })
      expect(await enviarCopia(p)).toEqual({ ok: false, recargar: false, error: texto('2,1') })
      expect(log.exclusivo).toBe(0)
      expect(log.enviado).toEqual([])
      const b = pasos({ dibujar: async () => grande('a', Math.round(2.45 * 1024 * 1024)) })
      expect(await enviarCopia(b.p)).toEqual({ ok: false, recargar: false, error: texto('2,5') })
    })
    it('justo en el tope, se envía', async () => {
      const { p, log } = pasos({ dibujar: async () => grande('a', MAX_SVG - MARCO) })
      expect(await enviarCopia(p)).toEqual({ ok: true })
      expect(bytesUtf8(log.enviado[0].svg)).toBe(MAX_SVG)
    })
    it('cuenta bytes, no caracteres', async () => {
      const n = Math.ceil((MAX_SVG - MARCO) / 2) + 1                  // «ñ» son 2 bytes: menos caracteres que el tope
      expect(grande('ñ', n).length).toBeLessThan(MAX_SVG)
      const { p, log } = pasos({ dibujar: async () => grande('ñ', n) })
      expect(await enviarCopia(p)).toMatchObject({ ok: false, error: texto('2,1') })
      expect(log.exclusivo).toBe(0)
    })
    it('cuenta lo que viaja: un dibujo que solo pasa del tope por sus capas de interacción se envía', async () => {
      const capas = '<rect class="djs-hit djs-hit-all" x="0" y="0" width="100" height="80" style="fill: none; stroke-opacity: 0; stroke: white; stroke-width: 15px;"/>'
      const dibujo = '<svg><text>Hola</text>' + capas.repeat(Math.ceil(MAX_SVG / capas.length) + 1) + '</svg>'
      expect(bytesUtf8(dibujo)).toBeGreaterThan(MAX_SVG)
      const { p, log } = pasos({ dibujar: async () => dibujo })
      expect(await enviarCopia(p)).toEqual({ ok: true })
      expect(log.enviado[0].svg).toBe('<svg><text>Hola</text></svg>')
    })
  })

  it('la selección que viaja es la podada (sin quien ya no está en los contactos de esta copia)', async () => {
    const { p, log, copia } = pasos()
    copia.participantes = copia.participantes.filter(c => c.id !== 'u_laura')
    await enviarCopia(p)
    expect(log.enviado[0].seleccion).toEqual({ conVobo: true, vobo: ['u_marta', 'u_carlos'], final: ['u_rosa'] })
  })

  it('una versión que la copia no tiene (To-Be sin crear) no se envía: el cálculo caería en el As-Is', async () => {
    const { p, log } = pasos({ version: 'tobe' })
    p.copia.versiones.tobe = null
    expect(await enviarCopia(p)).toEqual({ ok: false, recargar: true, error: 'La versión ya no existe: no se envió a revisión.' })
    expect(log.calculado).toEqual([])
    expect(log.exclusivo).toBe(0)
  })
})

describe('etapasDeSolicitud (estadoEtapa del prototipo, aprobacion.js:60-71)', () => {
  type P = { etapa: 'vobo' | 'final'; decision: 'pendiente' | 'aprobado' | 'cambios' }
  const s = (con_vobo: boolean, personas: P[]) => etapasDeSolicitud({ con_vobo, personas })
  const estados = (con_vobo: boolean, personas: P[]) => s(con_vobo, personas).map(e => [e.tipo, e.estado])
  const v = (decision: P['decision']): P => ({ etapa: 'vobo', decision })
  const f = (decision: P['decision']): P => ({ etapa: 'final', decision })

  it('con visto bueno: la final espera hasta que lleguen todos los vistos buenos', () => {
    expect(estados(true, [v('pendiente'), v('aprobado'), f('pendiente')])).toEqual([['vobo', 'activa'], ['final', 'espera']])
    expect(estados(true, [v('aprobado'), v('aprobado'), f('pendiente')])).toEqual([['vobo', 'completa'], ['final', 'activa']])
    expect(estados(true, [v('aprobado'), f('aprobado')])).toEqual([['vobo', 'completa'], ['final', 'completa']])
  })
  it('quien pide cambios deja su etapa en cambios', () => {
    expect(estados(true, [v('cambios'), v('aprobado'), f('pendiente')])).toEqual([['vobo', 'cambios'], ['final', 'espera']])
    expect(estados(true, [v('aprobado'), f('cambios'), f('aprobado')])).toEqual([['vobo', 'completa'], ['final', 'cambios']])
  })
  it('sin visto bueno, una sola etapa, la final; cada etapa con sus personas en orden', () => {
    expect(estados(false, [f('pendiente')])).toEqual([['final', 'activa']])
    const r = s(true, [v('aprobado'), f('pendiente'), v('pendiente')])
    expect(r.map(e => e.personas.length)).toEqual([2, 1])
  })
})

describe('falloDeEnvio: lo que dice el editor tras la recarga del error (8.2)', () => {
  const abierta = { error: 'As-Is v1 ya está en revisión.', conEstado: true } as const
  it('conEstado y la recarga se aplicó: «Ves el estado actual.», sin «Actualizar»', () => {
    expect(falloDeEnvio(abierta, true)).toEqual({ error: 'As-Is v1 ya está en revisión. Ves el estado actual.', dudoso: false })
  })
  it('conEstado y la recarga NO se aplicó: pide «Actualizar» y la pestaña lo ofrece (dudoso)', () => {
    expect(falloDeEnvio(abierta, false)).toEqual({ error: 'As-Is v1 ya está en revisión. Pulsa «Actualizar» para ver el estado actual.', dudoso: true })
  })
  it('sin conEstado el texto queda tal cual, y dudoso solo si ya lo era', () => {
    expect(falloDeEnvio({ error: 'X.' }, false)).toEqual({ error: 'X.', dudoso: false })
    expect(falloDeEnvio({ error: 'X.', dudoso: true }, true)).toEqual({ error: 'X.', dudoso: true })
  })
})
