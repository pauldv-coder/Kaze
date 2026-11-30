import { describe, expect, it } from 'vitest'
import {
  AVISO_CONFLICTO, conCambio, deshacerEnEditor, historiaInicial, leerCambioVersion, rehacerEnEditor, respetarBloqueo, TEXTO_MOTIVO,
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

describe('leerCambioVersion', () => {
  const que = 'el As-Is v2'
  it('la acción entró', () => {
    expect(leerCambioVersion({ ok: true, rev: 5 }, { ok: true, numero: 2, rev: 5 }, que)).toEqual({ ok: true })
  })
  it('rev: otra escritura llegó antes; el aviso de conflicto de siempre, y se recarga', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'rev' }, que)).toEqual({ ok: false, recargar: true, error: AVISO_CONFLICTO })
  })
  it('estado y ya_existe: el servidor cambió (un retiro, otra persona); se recarga', () => {
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'estado' }, que)).toEqual({ ok: false, recargar: true,
      error: 'No se creó el As-Is v2: la versión ya no está en revisión ni aprobada. Ves su estado actual.' })
    expect(leerCambioVersion({ ok: true, rev: 4 }, { ok: false, error: 'ya_existe' }, 'el To-Be')).toEqual({ ok: false, recargar: true,
      error: 'Alguien más ya creó el To-Be: ves el más reciente.' })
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
