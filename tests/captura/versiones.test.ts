import { describe, expect, it } from 'vitest'
import {
  conCambio, curarTobe, deshacerEnEditor, historiaInicial, leerCambioVersion, rehacerEnEditor, respetarBloqueo, TEXTO_MOTIVO,
  volverAEnEditor, type Historia,
} from '@/lib/captura/editor'
import type { EstadoVersion, ProcesoVista } from '@/lib/captura/tipos'

/* Task 4.12. Deshacer, rehacer y «Volver a antes» no cruzan lo que decide el servidor: número y estado de
   cada versión, si existe el To-Be, y el contenido de una versión bloqueada. Y lo que ve el usuario tras
   crear el To-Be o la versión siguiente. */

const ver = (nombre: string, numero: number, estado: EstadoVersion) => ({ fases: [{ id: 'f', nombre }], sinFase: [], actividades: {}, decisiones: [], diagrama: {}, numero, estado })
const proc = (objetivo: string, asis: ReturnType<typeof ver>, tobe: ReturnType<typeof ver> | null = null): ProcesoVista =>
  ({ nombre: 'P', objetivo, versiones: { asis, tobe } }) as unknown as ProcesoVista
const nombreAsis = (p: ProcesoVista) => p.versiones.asis.fases[0].nombre

describe('respetarBloqueo', () => {
  it('una versión bloqueada en lo vigente se queda como está, con su número y estado', () => {
    const r = respetarBloqueo(proc('viejo', ver('antes', 1, 'borrador')), proc('nuevo', ver('enviada', 1, 'revision')))
    expect(r.objetivo).toBe('viejo')                         // la ficha sí vuelve
    expect(r.versiones.asis).toMatchObject({ fases: [{ nombre: 'enviada' }], numero: 1, estado: 'revision' })
  })
  it('una versión libre vuelve, pero con el número y el estado del servidor', () => {
    const r = respetarBloqueo(proc('o', ver('antes', 1, 'revision')), proc('o', ver('ahora', 2, 'borrador')))
    expect(r.versiones.asis).toMatchObject({ fases: [{ nombre: 'antes' }], numero: 2, estado: 'borrador' })
  })
  it('la existencia del To-Be la decide lo vigente', () => {
    const conTobe = proc('o', ver('a', 1, 'aprobado'), ver('t', 1, 'borrador'))
    expect(respetarBloqueo(proc('o', ver('a', 1, 'borrador')), conTobe).versiones.tobe).toMatchObject({ fases: [{ nombre: 't' }], numero: 1, estado: 'borrador' })
    expect(respetarBloqueo(conTobe, proc('o', ver('a', 1, 'aprobado'))).versiones.tobe).toBeNull()
    const tobeEnRevision = proc('o', ver('a', 1, 'aprobado'), ver('t enviada', 1, 'revision'))
    expect(respetarBloqueo(proc('o', ver('a', 1, 'aprobado'), ver('t antes', 1, 'borrador')), tobeEnRevision).versiones.tobe)
      .toMatchObject({ fases: [{ nombre: 't enviada' }], estado: 'revision' })
  })
})

/** Historia con dos pasos hechos en borrador: la ficha ('A' → 'B') y después el As-Is ('a1' → 'a2'). Luego
 *  el As-Is pasa a `estado` SIN reiniciar la historia (así lo deja enviar a revisión, que va por exclusivo). */
function historiaBloqueada(estado: EstadoVersion = 'revision', soloAsis = false): Historia<ProcesoVista> {
  let h = historiaInicial(proc('A', ver('a1', 1, 'borrador')))
  if (!soloAsis) h = conCambio(h, 'Editó el objetivo', proc('B', ver('a1', 1, 'borrador')), 't1')
  h = conCambio(h, 'Editó la fase', proc(soloAsis ? 'A' : 'B', ver('a2', 1, 'borrador')), 't2')
  return { ...h, local: proc(h.local.objetivo, ver('a2', 1, estado)) }
}

describe('deshacerEnEditor', () => {
  it('sin nada bloqueado deshace como siempre (y el número sigue siendo el vigente)', () => {
    let h = historiaInicial(proc('A', ver('a1', 1, 'borrador')))
    h = conCambio(h, 'Editó la fase', proc('A', ver('a2', 1, 'borrador')), 't1')
    h = { ...h, local: proc('A', ver('a2', 2, 'borrador')) }   // otra versión, creada en el servidor
    const r = deshacerEnEditor(h, 't9')
    if (!r || !('etiqueta' in r)) throw new Error(JSON.stringify(r))
    expect(r.etiqueta).toBe('Editó la fase')
    expect(nombreAsis(r.historia.local)).toBe('a1')
    expect(r.historia.local.versiones.asis.numero).toBe(2)   // no vuelve el v1
    expect(r.historia.rehacer).toHaveLength(1)
  })
  it('con el As-Is en revisión salta (y quita) el paso que solo lo tocaba y deshace la ficha, sin tocar el As-Is', () => {
    const r = deshacerEnEditor(historiaBloqueada(), 't9')
    if (!r || !('etiqueta' in r)) throw new Error(JSON.stringify(r))
    expect(r.etiqueta).toBe('Editó el objetivo')
    expect(r.historia.local.objetivo).toBe('A')
    expect(r.historia.local.versiones.asis).toMatchObject({ fases: [{ nombre: 'a2' }], estado: 'revision' })
    expect(r.historia.pila).toHaveLength(0)
    expect(r.historia.rehacer.map(x => x.etiqueta)).toEqual(['Editó el objetivo'])
  })
  it('si lo que queda solo tocaba la versión bloqueada, no aplica nada: bloqueo, y esos pasos salen', () => {
    for (const estado of ['revision', 'aprobado'] as const) {
      const h = historiaBloqueada(estado, true)
      const r = deshacerEnEditor(h, 't9')
      expect(r).toEqual({ bloqueo: estado, historia: { ...h, pila: [] } })
    }
  })
  it('sin pasos no hay nada', () => {
    expect(deshacerEnEditor(historiaInicial(proc('A', ver('a', 1, 'revision'))), 't')).toBeNull()
  })
})

describe('rehacerEnEditor', () => {
  it('rehace lo que cambia algo y salta lo que solo tocaba la versión bloqueada', () => {
    // En borrador se deshacen los dos pasos; luego el As-Is pasa a revisión.
    let h = historiaInicial(proc('A', ver('a1', 1, 'borrador')))
    h = conCambio(h, 'Editó el objetivo', proc('B', ver('a1', 1, 'borrador')), 't1')
    h = conCambio(h, 'Editó la fase', proc('B', ver('a2', 1, 'borrador')), 't2')
    h = { local: proc('A', ver('a1', 1, 'revision')), pila: [],
      rehacer: [{ etiqueta: 'Editó la fase', estado: h.local, en: 't3' }, { etiqueta: 'Editó el objetivo', estado: h.pila[1].estado, en: 't3' }] }
    const r = rehacerEnEditor(h, 't9')
    if (!r || !('etiqueta' in r)) throw new Error(JSON.stringify(r))
    expect(r.etiqueta).toBe('Editó el objetivo')
    expect(r.historia.local.objetivo).toBe('B')
    expect(r.historia.local.versiones.asis).toMatchObject({ fases: [{ nombre: 'a1' }], estado: 'revision' })
    const r2 = rehacerEnEditor(r.historia, 't10')
    expect(r2).toEqual({ bloqueo: 'revision', historia: { ...r.historia, rehacer: [] } })
  })
})

describe('volverAEnEditor', () => {
  it('vuelve a antes de un paso sin tocar la versión bloqueada', () => {
    const r = volverAEnEditor(historiaBloqueada(), 0, 't9')
    if (!r || !('etiqueta' in r)) throw new Error(JSON.stringify(r))
    expect(r.historia.local.objetivo).toBe('A')
    expect(r.historia.local.versiones.asis).toMatchObject({ fases: [{ nombre: 'a2' }], estado: 'revision' })
    expect(r.historia.pila.at(-1)!.etiqueta).toBe('Volvió a antes de «Editó el objetivo»')
  })
  it('si volver solo cambiaría la versión bloqueada, no apila un regreso vacío', () => {
    const h = historiaBloqueada('aprobado')
    expect(volverAEnEditor(h, 1, 't9')).toEqual({ bloqueo: 'aprobado', historia: h })
  })
  it('un índice que no existe no hace nada', () => {
    expect(volverAEnEditor(historiaBloqueada(), 7, 't')).toBeNull()
  })
})

/* Revisión de la 4.12. Con el To-Be bloqueado y el As-Is libre, y con un paso que mezcla ficha y versión
   bloqueada. */
describe('deshacer con el To-Be bloqueado', () => {
  const nombreTobe = (p: ProcesoVista) => p.versiones.tobe!.fases[0].nombre
  /** Tres pasos: el As-Is ('a1' → 'a2'), el To-Be ('t1' → 't2') y otra vez el As-Is ('a2' → 'a3'); después el
   *  To-Be pasa a `estadoTobe` (y el As-Is a `estadoAsis`) sin reiniciar la historia. */
  function historia(estadoAsis: EstadoVersion, estadoTobe: EstadoVersion): Historia<ProcesoVista> {
    let h = historiaInicial(proc('O', ver('a1', 1, 'borrador'), ver('t1', 1, 'borrador')))
    h = conCambio(h, 'Editó el As-Is', proc('O', ver('a2', 1, 'borrador'), ver('t1', 1, 'borrador')), 't1')
    h = conCambio(h, 'Editó el To-Be', proc('O', ver('a2', 1, 'borrador'), ver('t2', 1, 'borrador')), 't2')
    return { ...h, local: proc('O', ver('a2', 1, estadoAsis), ver('t2', 1, estadoTobe)) }
  }
  it('salta el paso del To-Be en revisión y deshace el del As-Is, que es libre', () => {
    const r = deshacerEnEditor(historia('borrador', 'revision'), 't9')
    if (!r || !('etiqueta' in r)) throw new Error(JSON.stringify(r))
    expect(r.etiqueta).toBe('Editó el As-Is')
    expect(nombreAsis(r.historia.local)).toBe('a1')
    expect(r.historia.local.versiones.tobe).toMatchObject({ fases: [{ nombre: 't2' }], estado: 'revision' })
    expect(nombreTobe(r.historia.local)).toBe('t2')
  })
  it('el aviso es el de la versión que tocaban los pasos saltados, no siempre el del As-Is', () => {
    // As-Is aprobado y To-Be en revisión: el paso de arriba solo tocaba el To-Be.
    const h = historia('aprobado', 'revision')
    const sinAsis = { ...h, pila: h.pila.slice(1) }                // solo queda el paso del To-Be
    expect(deshacerEnEditor(sinAsis, 't9')).toEqual({ bloqueo: 'revision', historia: { ...sinAsis, pila: [] } })
    expect(volverAEnEditor(sinAsis, 0, 't9')).toEqual({ bloqueo: 'revision', historia: sinAsis })
  })
  it('un solo paso que mezcla la ficha y la versión bloqueada: vuelve la ficha y la versión se queda', () => {
    let h = historiaInicial(proc('A', ver('a1', 1, 'borrador')))
    h = conCambio(h, 'Pegó la lista', proc('B', ver('a2', 1, 'borrador')), 't1')
    h = { ...h, local: proc('B', ver('a2', 1, 'revision')) }
    const r = deshacerEnEditor(h, 't9')
    if (!r || !('etiqueta' in r)) throw new Error(JSON.stringify(r))
    expect(r.etiqueta).toBe('Pegó la lista')
    expect(r.historia.local.objetivo).toBe('A')
    expect(r.historia.local.versiones.asis).toMatchObject({ fases: [{ nombre: 'a2' }], estado: 'revision' })
  })
})

/* Revisión de la 4.12 (Important 1, red de seguridad). Un guardado rechazado con `estructura` porque el To-Be
   existe en el servidor y no aquí (se creó y la recarga falló): se toma el To-Be del servidor y se conservan
   el As-Is y la ficha locales. Nunca se arma un To-Be local: `crearTobe` saca ids nuevos del As-Is GUARDADO. */
describe('curarTobe', () => {
  const doc = (objetivo: string, asis: string, tobe: string | null) =>
    ({ nombre: 'P', objetivo, versiones: { asis: ver(asis, 1, 'borrador'), tobe: tobe === null ? null : ver(tobe, 1, 'borrador') } }) as unknown as Parameters<typeof curarTobe>[1]
  const info = (asis: EstadoVersion, tobe: EstadoVersion | null) => ({ asis: { numero: 1, estado: asis }, tobe: tobe === null ? null : { numero: 1, estado: tobe } })

  it('el To-Be del servidor entra; el As-Is y la ficha locales se quedan, y hay que volver a guardar', () => {
    const local = proc('Objetivo local', ver('as-is local', 1, 'borrador'))
    const r = curarTobe(local, doc('Objetivo viejo', 'as-is viejo', 'to-be servidor'), info('borrador', 'borrador'))
    expect(r).not.toBeNull()
    expect(r!.proceso.objetivo).toBe('Objetivo local')
    expect(nombreAsis(r!.proceso)).toBe('as-is local')
    expect(r!.proceso.versiones.tobe).toMatchObject({ fases: [{ nombre: 'to-be servidor' }], numero: 1, estado: 'borrador' })
    expect(r!.difiere).toBe(true)
  })
  it('sin desacuerdo sobre el To-Be no hay nada que curar', () => {
    expect(curarTobe(proc('O', ver('a', 1, 'borrador')), doc('O', 'a', null), info('borrador', null))).toBeNull()
    expect(curarTobe(proc('O', ver('a', 1, 'borrador'), ver('t', 1, 'borrador')), doc('O', 'a', 't'), info('borrador', 'borrador'))).toBeNull()
  })
  it('un As-Is que el servidor tiene aprobado sale del servidor', () => {
    const r = curarTobe(proc('O', ver('as-is local', 1, 'borrador')), doc('O', 'as-is aprobado', 'to-be'), info('aprobado', 'borrador'))
    expect(r!.proceso.versiones.asis).toMatchObject({ fases: [{ nombre: 'as-is aprobado' }], estado: 'aprobado' })
  })
})

describe('leerCambioVersion', () => {
  const que = 'el As-Is v2'
  it('la acción entró', () => {
    expect(leerCambioVersion({ ok: true, rev: 5 }, { ok: true, numero: 2, rev: 5 }, que)).toEqual({ ok: true })
  })
  it('rev: otra escritura llegó antes; dice que no se creó, como el prefijo, y se recarga', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'rev' }, que)).toEqual({ ok: false, recargar: true,
      error: 'Alguien más actualizó este proceso: no se creó el As-Is v2. Vuelve a intentarlo.' })
  })
  it('estado y ya_existe: el servidor cambió (un retiro, otra persona); se recarga', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'estado' }, que)).toEqual({ ok: false, recargar: true,
      error: 'No se creó el As-Is v2: la versión ya no está en revisión ni aprobada. Ves su estado actual.' })
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'ya_existe' }, 'el To-Be')).toEqual({ ok: false, recargar: true,
      error: 'El To-Be ya existe: ves el más reciente.' })
  })
  it('ocupado: otra persona tiene el proceso; se reintenta sin recargar', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'ocupado' }, que)).toEqual({ ok: false, recargar: false,
      error: 'Otra persona está actualizando este proceso en este momento. Vuelve a intentarlo en unos segundos.' })
  })
  it('no_existe, documento e invalido: dicen qué pasó y no recargan', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'no_existe' }, que))
      .toEqual({ ok: false, recargar: false, error: 'No se creó el As-Is v2: ' + TEXTO_MOTIVO.no_existe + '.' })
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'documento' }, 'el To-Be'))
      .toEqual({ ok: false, recargar: false, error: 'No se creó el To-Be: ' + TEXTO_MOTIVO.estructura + '.' })
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'invalido' }, que))
      .toEqual({ ok: false, recargar: false, error: 'No se creó el As-Is v2: ' + TEXTO_MOTIVO.respuesta + '.' })
  })
  it('el mensaje de la acción (lo que no es un código): con punto, y se recarga', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'No se pudo crear la versión' }, que))
      .toEqual({ ok: false, recargar: true, error: 'No se pudo crear la versión.' })
    // Un nombre de propiedad heredada no es un código.
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'constructor' }, que)).toEqual({ ok: false, recargar: true, error: 'constructor.' })
  })
  it('el vaciado previo no dejó una base cierta: la acción no corrió', () => {
    expect(leerCambioVersion({ ok: false, motivo: 'conflicto' }, undefined, que)).toEqual({ ok: false, recargar: false,
      error: 'No se creó el As-Is v2: alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.' })
    expect(leerCambioVersion({ ok: false, motivo: 'bloqueada' }, undefined, que)).toEqual({ ok: false, recargar: false,
      error: 'No se creó el As-Is v2: tus cambios pendientes no se pudieron guardar (' + TEXTO_MOTIVO.bloqueada + ').' })
  })
  it('sin conexión (al vaciar o en la acción): no se creó; se recarga por si la acción llegó', () => {
    const r = { ok: false, recargar: true, error: 'Sin conexión: no se creó el As-Is v2. Vuelve a intentarlo cuando vuelva la conexión.' }
    expect(leerCambioVersion({ ok: false, motivo: 'sin_conexion' }, undefined, que)).toEqual(r)
    expect(leerCambioVersion('sin_red', undefined, que)).toEqual(r)
  })
  it('la cola dio ok pero no hay respuesta de la acción: error, nunca éxito', () => {
    expect(leerCambioVersion({ ok: true, rev: 3 }, undefined, que))
      .toEqual({ ok: false, recargar: true, error: 'No se creó el As-Is v2: ' + TEXTO_MOTIVO.respuesta + '.' })
  })
})
