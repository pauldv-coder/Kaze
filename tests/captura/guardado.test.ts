import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ColaGuardado, type EstadoCola, type OpcionesCola } from '@/lib/captura/guardado'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms) }

type Enviar = (d: string, rev: number, id: string) => Promise<unknown>
const okMasUno: Enviar = async (_d, rev) => ({ ok: true, rev: rev + 1 })
/** El corte de red que lanza fetch dentro de una server action. */
const sinRed = () => new TypeError('fetch failed')
/** Stand-in del NEXT_REDIRECT: lo que la 4.6 dirá que NO es reintentable. */
class Redireccion extends Error {}

function armar(enviar: Enviar, extra: Partial<OpcionesCola<string>> = {}) {
  /** Cada estado, con cuántas llamadas a enviar se habían hecho cuando se emitió. */
  const estados: (EstadoCola & { llamadas: number })[] = []
  const conflictos: [string, number][] = []
  const excepciones: unknown[] = []
  const fn = vi.fn(enviar)
  const esReintentable = vi.fn((e: unknown) => e instanceof TypeError)
  let n = 0
  const c = new ColaGuardado<string>(0, {
    enviar: fn, esReintentable, demora: 800, nuevoId: () => 'g' + ++n, ahora: () => 'T',
    alCambiarEstado: e => estados.push({ ...e, llamadas: fn.mock.calls.length }),
    alConflicto: (d, r) => conflictos.push([d, r]),
    alExcepcion: e => excepciones.push(e),
    ...extra,
  })
  return { c, enviar: fn, esReintentable, estados, conflictos, excepciones }
}

/** Un guardarProceso de juguete con la regla de §5.3: escribe si el rev coincide; si no, es propio
 *  cuando ultimo_guardado es su id. `perder` decide qué se pierde en la llamada i (0-based):
 *  'peticion' (no llegó: no escribe) o 'respuesta' (escribió, pero el cliente ve un corte de red). */
function servidorFalso(perder: Record<number, 'peticion' | 'respuesta'>) {
  const s = { doc: 'inicial', rev: 0, ultimo: null as string | null, llamadas: 0 }
  const enviar: Enviar = async (doc, revEsperada, id) => {
    const i = s.llamadas++
    if (perder[i] === 'peticion') throw sinRed()
    let r: unknown
    if (s.rev === revEsperada) { s.doc = doc; s.rev++; s.ultimo = id; r = { ok: true, rev: s.rev } }
    else if (s.ultimo === id) r = { ok: true, rev: s.rev }
    else r = { ok: false, motivo: 'conflicto', rev: s.rev, documento: s.doc }
    if (perder[i] === 'respuesta') throw sinRed()
    return r
  }
  return { s, enviar }
}

describe('ColaGuardado · espera y un solo guardado en vuelo', () => {
  it('espera la demora y agrupa cambios seguidos en un solo guardado', async () => {
    const { c, enviar, estados } = armar(okMasUno)
    c.programar('a'); await tick(300); c.programar('b'); await tick(799)
    expect(enviar).not.toHaveBeenCalled()
    expect(estados.at(-1)!.estado).toBe('guardando')
    await tick(1)
    expect(enviar).toHaveBeenCalledTimes(1); expect(enviar).toHaveBeenCalledWith('b', 0, 'g1')
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', en: 'T', pendientes: 0 })
    expect(c.rev).toBe(1); expect(c.hayPendientes()).toBe(false)
  })

  it('un solo guardado en vuelo: lo que llega mientras viaja sale después con el rev nuevo', async () => {
    const soltar: (() => void)[] = []
    const { c, enviar } = armar((_d, rev) => new Promise(r => { soltar.push(() => r({ ok: true, rev: rev + 1 })) }))
    c.programar('a'); await tick(800)
    c.programar('b'); await tick(800)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(c.hayPendientes()).toBe(true)
    soltar[0](); await tick(0)
    expect(enviar).toHaveBeenCalledTimes(2); expect(enviar).toHaveBeenLastCalledWith('b', 1, 'g2')
    soltar[1](); await tick(0)
    expect(c.rev).toBe(2); expect(c.hayPendientes()).toBe(false)
  })

  it('si al volver el guardado el usuario sigue escribiendo, espera su demora', async () => {
    const soltar: (() => void)[] = []
    const { enviar, c } = armar((_d, rev) => new Promise(r => { soltar.push(() => r({ ok: true, rev: rev + 1 })) }))
    c.programar('a'); await tick(800)
    c.programar('b'); await tick(100)
    soltar[0](); await tick(0)
    expect(enviar).toHaveBeenCalledTimes(1)          // 'b' todavía en su demora
    await tick(700)
    expect(enviar).toHaveBeenLastCalledWith('b', 1, 'g2')
  })
})

describe('ColaGuardado · sin conexión', () => {
  it('cola con N cambios, reintenta con el MISMO id y espera creciente', async () => {
    let falla = 2
    const { c, enviar, estados } = armar(async (_d, rev) => { if (falla-- > 0) throw sinRed(); return { ok: true, rev: rev + 1 } })
    c.programar('a'); c.programar('b'); await tick(800)
    expect(estados.at(-1)).toMatchObject({ estado: 'cola', pendientes: 2 })
    await tick(999); expect(enviar).toHaveBeenCalledTimes(1)
    await tick(1); expect(enviar).toHaveBeenCalledTimes(2)
    expect(estados.at(-1)!.estado).toBe('cola')        // sin parpadeo a «Guardando…» en cada reintento
    await tick(1999); expect(enviar).toHaveBeenCalledTimes(2)
    await tick(1)
    expect(enviar.mock.calls).toEqual([['b', 0, 'g1'], ['b', 0, 'g1'], ['b', 0, 'g1']])
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(3)            // con el mismo documento, el ok es definitivo
  })

  it('cambiar durante la espera sube el contador de la cola sin pasar a «Guardando…»', async () => {
    const { c, estados } = armar(async () => { throw sinRed() })
    c.programar('a'); await tick(800)
    c.programar('b')
    expect(estados.at(-1)).toMatchObject({ estado: 'cola', pendientes: 2 })
  })

  // Nota de la Task 4.4, punto 2: el caso que pierde datos si se hace mal.
  it('respuesta perdida + cambio durante la espera: el ok del reintento NO da por guardado lo nuevo', async () => {
    const { s, enviar: servidor } = servidorFalso({ 0: 'respuesta' })
    const { c, enviar, estados } = armar(servidor)
    c.programar('a'); await tick(800)                  // g1 entra con 'a', pero la respuesta se pierde
    expect(s.doc).toBe('a')
    await tick(100); c.programar('b')                  // durante la espera de 1 s
    await tick(900)                                    // reintento: 'b' con el MISMO g1 → ok sin escribir
    await tick(0)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1'], ['b', 1, 'g2']])
    expect(s.doc).toBe('b')
    expect(c.rev).toBe(2); expect(c.hayPendientes()).toBe(false)
    // Ningún «Guardado» antes de que saliera el g2: entre medias, lo nuevo no estaba guardado.
    const primerGuardado = estados.findIndex(e => e.estado === 'guardado')
    expect(estados[primerGuardado].llamadas).toBe(3)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
  })

  it('petición perdida + cambio durante la espera: también reenvía (la cola no puede distinguirlo)', async () => {
    const { s, enviar: servidor } = servidorFalso({ 0: 'peticion' })
    const { c, enviar } = armar(servidor)
    c.programar('a'); await tick(800)
    await tick(100); c.programar('b'); await tick(900); await tick(0)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1'], ['b', 1, 'g2']])
    expect(s.doc).toBe('b'); expect(c.rev).toBe(2)
  })

  it('varios cambios en varios reintentos: el ok final sale de nuevo con lo último', async () => {
    const { s, enviar: servidor } = servidorFalso({ 0: 'respuesta', 1: 'peticion' })
    const { c, enviar } = armar(servidor)
    c.programar('a'); await tick(800)
    c.programar('b'); await tick(1000)                 // reintento 1 con 'b' (falla)
    c.programar('c'); await tick(2000); await tick(0)  // reintento 2 con 'c' (ok propio), luego g2
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1'], ['c', 0, 'g1'], ['c', 1, 'g2']])
    expect(s.doc).toBe('c'); expect(c.hayPendientes()).toBe(false)
  })
})

describe('ColaGuardado · conflicto', () => {
  it('descarta lo pendiente y entrega el documento del servidor', async () => {
    const { c, conflictos, estados } = armar(async () => ({ ok: false, motivo: 'conflicto', rev: 9, documento: 'servidor' }))
    c.programar('a'); await tick(800)
    expect(conflictos).toEqual([['servidor', 9]])
    expect(c.hayPendientes()).toBe(false); expect(c.rev).toBe(9)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
  })

  it('lo que se programó mientras viajaba el guardado en conflicto se descarta (venía de la copia vieja)', async () => {
    let soltar!: () => void
    const { c, enviar, conflictos } = armar(() => new Promise(r => { soltar = () => r({ ok: false, motivo: 'conflicto', rev: 4, documento: 'servidor' }) }))
    c.programar('a'); await tick(800)
    c.programar('b'); await tick(300)
    soltar(); await tick(0)
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(conflictos).toEqual([['servidor', 4]])
    expect(c.hayPendientes()).toBe(false)
  })

  it('lo que se programa DESDE alConflicto (ya sobre la copia del servidor) se guarda con el rev nuevo', async () => {
    let primera = true
    const enviar: Enviar = async (_d, rev) => {
      if (primera) { primera = false; return { ok: false, motivo: 'conflicto', rev: 4, documento: 'servidor' } }
      return { ok: true, rev: rev + 1 }
    }
    const ref: { cola?: ColaGuardado<string> } = {}
    const h = armar(enviar, { alConflicto: d => ref.cola!.programar(d + '+x') })
    const cola = ref.cola = h.c
    cola.programar('a'); await tick(800)
    expect(h.estados.at(-1)!.estado).toBe('guardando')
    await tick(800)
    expect(h.enviar.mock.calls).toEqual([['a', 0, 'g1'], ['servidor+x', 4, 'g2']])
    expect(cola.rev).toBe(5)
  })

  it('un conflicto tras reintentos de red también descarta y entrega', async () => {
    let falla = 1
    const { c, enviar, conflictos } = armar(async () => { if (falla-- > 0) throw sinRed(); return { ok: false, motivo: 'conflicto', rev: 7, documento: 'srv' } })
    c.programar('a'); await tick(800); await tick(1000)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(conflictos).toEqual([['srv', 7]]); expect(c.hayPendientes()).toBe(false)
  })
})

// Nota de la Task 4.4, punto 1: lista cerrada de motivos.
describe('ColaGuardado · errores sin reintento', () => {
  it.each([
    [{ ok: false, motivo: 'bloqueada', version: 'asis' }, { motivo: 'bloqueada', version: 'asis' }],
    [{ ok: false, motivo: 'bloqueada', version: 'tobe' }, { motivo: 'bloqueada', version: 'tobe' }],
    [{ ok: false, motivo: 'estructura' }, { motivo: 'estructura' }],
    [{ ok: false, motivo: 'caracteres' }, { motivo: 'caracteres' }],
    [{ ok: false, motivo: 'no_existe' }, { motivo: 'no_existe' }],
  ])('%o → error con su motivo, sin reintentar', async (respuesta, esperado) => {
    const { c, enviar, estados, conflictos } = armar(async () => respuesta)
    c.programar('a'); await tick(800)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', pendientes: 1, ...esperado })
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(conflictos).toEqual([])
    expect(c.rev).toBe(0)
    expect(c.hayPendientes()).toBe(true)               // lo que no se guardó sigue sin guardar
  })

  it.each([
    ['motivo desconocido', { ok: false, motivo: 'otro' }],
    ['error de la acción', { ok: false, error: 'Datos inválidos' }],
    ['ok sin rev', { ok: true }],
    ['ok con rev no entero', { ok: true, rev: '3' }],
    ['ok con rev negativo', { ok: true, rev: -1 }],
    ['ok que no es booleano', { ok: 'si', rev: 1 }],
    ['conflicto sin documento', { ok: false, motivo: 'conflicto', rev: 2 }],
    ['conflicto sin rev', { ok: false, motivo: 'conflicto', documento: 'x' }],
    ['bloqueada sin versión válida', { ok: false, motivo: 'bloqueada', version: 'v9' }],
    ['undefined', undefined],
    ['null', null],
    ['texto', 'ok'],
  ])('respuesta con otra forma (%s) → error «respuesta», nunca éxito', async (_n, respuesta) => {
    const { c, enviar, estados, conflictos } = armar(async () => respuesta)
    c.programar('a'); await tick(800); await tick(60_000)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'respuesta' })
    expect(estados.some(e => e.estado === 'guardado')).toBe(false)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(conflictos).toEqual([]); expect(c.rev).toBe(0)
  })

  it('un error deja la cola parada hasta el siguiente cambio, que sale con id nuevo', async () => {
    let primera = true
    const { c, enviar, estados } = armar(async (_d, rev) => {
      if (primera) { primera = false; return { ok: false, motivo: 'caracteres' } }
      return { ok: true, rev: rev + 1 }
    })
    c.programar('a\u0000'); await tick(800)
    expect(estados.at(-1)!.estado).toBe('error')
    c.programar('a'); await tick(800)
    expect(enviar.mock.calls).toEqual([['a\u0000', 0, 'g1'], ['a', 0, 'g2']])
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.hayPendientes()).toBe(false)
  })
})

// Nota de la Task 4.4, punto 3: solo se reintenta lo que es de red.
describe('ColaGuardado · excepciones que no son de red', () => {
  it('desde el temporizador: no reintenta, pasa a error y la entrega a alExcepcion (no queda suelta)', async () => {
    const redireccion = new Redireccion('NEXT_REDIRECT')
    const { c, enviar, estados, excepciones, esReintentable } = armar(async () => { throw redireccion })
    c.programar('a'); await tick(800)
    expect(esReintentable).toHaveBeenCalledWith(redireccion)
    expect(excepciones).toEqual([redireccion])
    expect(excepciones[0]).toBe(redireccion)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'excepcion' })
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(excepciones).toHaveLength(1)
  })

  it('desde ahoraMismo: la promesa de quien espera rechaza con ella, y no se entrega dos veces', async () => {
    const redireccion = new Redireccion('NEXT_REDIRECT')
    const { c, enviar, excepciones } = armar(async () => { throw redireccion })
    c.programar('a')
    await expect(c.ahoraMismo()).rejects.toBe(redireccion)
    expect(excepciones).toEqual([])
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('si ahoraMismo espera un guardado que salió por el temporizador, la excepción le llega a él', async () => {
    const redireccion = new Redireccion('NEXT_REDIRECT')
    let soltar!: () => void
    const { c, excepciones } = armar(() => new Promise((_r, rej) => { soltar = () => rej(redireccion) }))
    c.programar('a'); await tick(800)
    const espera = c.ahoraMismo()
    soltar()
    await expect(espera).rejects.toBe(redireccion)
    expect(excepciones).toEqual([])
  })

  it('una excepción que ya se entregó no se vuelve a lanzar: ahoraMismo después informa el error', async () => {
    const { c, excepciones } = armar(async () => { throw new Redireccion('NEXT_REDIRECT') })
    c.programar('a'); await tick(800)
    expect(excepciones).toHaveLength(1)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'excepcion' })
  })
})

describe('ColaGuardado · ahoraMismo', () => {
  it('no espera la demora y devuelve cuando terminó', async () => {
    const { c, enviar } = armar(okMasUno)
    c.programar('a')
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: true })
    expect(enviar).toHaveBeenCalledTimes(1); expect(c.rev).toBe(1)
  })

  it('espera lo que está en vuelo Y lo pendiente, y lo pendiente sale sin esperar la demora', async () => {
    const soltar: (() => void)[] = []
    const { c, enviar } = armar((_d, rev) => new Promise(r => { soltar.push(() => r({ ok: true, rev: rev + 1 })) }))
    c.programar('a'); await tick(800)
    c.programar('b')
    let listo = false
    const espera = c.ahoraMismo().then(r => { listo = true; return r })
    await tick(0); expect(listo).toBe(false)
    soltar[0](); await tick(0)
    expect(enviar).toHaveBeenLastCalledWith('b', 1, 'g2')   // sin los 800 ms
    expect(listo).toBe(false)
    soltar[1]()
    await expect(espera).resolves.toEqual({ ok: true })
    expect(c.rev).toBe(2); expect(c.hayPendientes()).toBe(false)
  })

  it('sin nada que guardar devuelve ok enseguida', async () => {
    const { c, enviar } = armar(okMasUno)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: true })
    expect(enviar).not.toHaveBeenCalled()
  })

  it('si la cola está en error devuelve el motivo sin reenviar', async () => {
    const { c, enviar } = armar(async () => ({ ok: false, motivo: 'bloqueada', version: 'asis' }))
    c.programar('a'); await tick(800)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'bloqueada' })
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('si el guardado que vacía termina en error, lo devuelve', async () => {
    const { c } = armar(async () => ({ ok: false, motivo: 'estructura' }))
    c.programar('a')
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'estructura' })
  })

  it('si hay conflicto lo dice (lo pendiente se descartó)', async () => {
    const { c } = armar(async () => ({ ok: false, motivo: 'conflicto', rev: 3, documento: 's' }))
    c.programar('a')
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'conflicto' })
    expect(c.rev).toBe(3)
  })

  it('sin conexión: reintenta ya (no espera la espera), y si vuelve a fallar no se cuelga', async () => {
    let falla = 2
    const { c, enviar } = armar(async (_d, rev) => { if (falla-- > 0) throw sinRed(); return { ok: true, rev: rev + 1 } })
    c.programar('a'); await tick(800)                 // 1.er fallo; la espera de 1 s empieza
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'sin_conexion' })
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['a', 0, 'g1']])   // reintentó sin esperar
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: true })            // y esta vez entra
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['a', 0, 'g1'], ['a', 0, 'g1']])
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(3)
  })
})

describe('ColaGuardado · destruir (desmontaje del editor)', () => {
  it('lo que esperaba la demora sale ya, y no se emite nada más', async () => {
    const { c, enviar, estados } = armar(okMasUno)
    c.programar('a')
    const emitidos = estados.length
    c.destruir(); await tick(0)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1']])
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(estados).toHaveLength(emitidos)
  })

  it('durante la espera sin conexión: un último intento con lo último y ningún reintento más', async () => {
    const { c, enviar, conflictos } = armar(async () => { throw sinRed() })
    c.programar('a'); await tick(800)
    c.programar('b')
    c.destruir(); await tick(0)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1']])
    await tick(120_000)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(conflictos).toEqual([])
  })

  it('un conflicto que vuelve después de destruir no llama a alConflicto', async () => {
    let soltar!: () => void
    const { c, conflictos } = armar(() => new Promise(r => { soltar = () => r({ ok: false, motivo: 'conflicto', rev: 2, documento: 's' }) }))
    c.programar('a'); await tick(800)
    c.destruir(); soltar(); await tick(0)
    expect(conflictos).toEqual([])
  })

  it('programar después de destruir es un error de programación', () => {
    const { c } = armar(okMasUno)
    c.destruir()
    expect(() => c.programar('a')).toThrow()
  })
})

describe('ColaGuardado · rev', () => {
  it('fijarRev (tras cambiar el prefijo o enviar a revisión) es lo que lleva el siguiente guardado', async () => {
    const { c, enviar } = armar(okMasUno)
    c.fijarRev(5)
    c.programar('a'); await tick(800)
    expect(enviar).toHaveBeenCalledWith('a', 5, 'g1')
    expect(c.rev).toBe(6)
  })

  it('el rev nunca baja: un fijarRev viejo que llega tarde no pisa uno más nuevo', () => {
    const { c } = armar(okMasUno)
    c.fijarRev(5); c.fijarRev(3)
    expect(c.rev).toBe(5)
  })

  it('el estado inicial se puede leer antes de cualquier cambio', () => {
    const { c } = armar(okMasUno)
    expect(c.estado).toEqual({ estado: 'guardado', en: null, pendientes: 0 })
  })
})
