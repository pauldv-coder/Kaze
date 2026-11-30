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
    ['ok con rev de texto', { ok: true, rev: '3' }],
    ['ok con rev no entero', { ok: true, rev: 1.5 }],
    ['ok con el mismo rev que se envió', { ok: true, rev: 0 }],
    ['conflicto con el mismo rev que se envió', { ok: false, motivo: 'conflicto', rev: 0, documento: 'x' }],
    ['conflicto con rev no entero', { ok: false, motivo: 'conflicto', rev: 2.5, documento: 'x' }],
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

  it('sin conexión: sigue reintentando en silencio con lo último hasta guardar, y no deja temporizadores', async () => {
    let falla = 3
    const { s, enviar: servidor } = servidorFalso({})
    const { c, enviar, estados, conflictos } = armar(async (d, r, id) => { if (falla-- > 0) throw sinRed(); return servidor(d, r, id) })
    c.programar('a'); await tick(800)
    c.programar('b')
    const emitidos = estados.length
    c.destruir(); await tick(0)                         // corta la espera: intento en el acto con 'b'
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1']])
    await tick(2000); await tick(4000)                 // reintentos 2 s y 4 s → el de los 4 s entra
    // y como la cadena empezó con 'a', ese ok es ambiguo: 'b' sale otra vez con id nuevo.
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1'], ['b', 0, 'g1'], ['b', 0, 'g1'], ['b', 1, 'g2']])
    expect(s.doc).toBe('b')
    expect(estados).toHaveLength(emitidos); expect(conflictos).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
    await tick(300_000); expect(enviar).toHaveBeenCalledTimes(5)
  })

  it('sin conexión: se rinde a los 2 minutos de destruir, sin temporizadores vivos', async () => {
    const { c, enviar } = armar(async () => { throw sinRed() })
    c.programar('a'); await tick(800)
    c.destruir(); await tick(0)
    await tick(119_999)
    const antes = enviar.mock.calls.length
    expect(antes).toBeGreaterThan(5)
    await tick(1)                                       // el intento justo en el tope
    expect(enviar.mock.calls.length).toBe(antes + 1)
    expect(vi.getTimerCount()).toBe(0)
    await tick(600_000)
    expect(enviar.mock.calls.length).toBe(antes + 1)
  })

  it('N12: la última espera se recorta al tope: el último intento cae en los 2 minutos, no después', async () => {
    const { c, enviar } = armar(async () => { throw sinRed() }, { esperaReintento: () => 50_000 })
    c.programar('a'); await tick(800)
    c.destruir(); await tick(0)                         // intento en t=0; luego a los 50 s y a los 100 s
    await tick(119_999)
    expect(enviar).toHaveBeenCalledTimes(4)             // 'a' + 0 s + 50 s + 100 s
    await tick(1)                                       // 100 s + min(50 s, 20 s) = 120 s
    expect(enviar).toHaveBeenCalledTimes(5)
    expect(vi.getTimerCount()).toBe(0)
    await tick(600_000); expect(enviar).toHaveBeenCalledTimes(5)
  })

  it('lo que estaba en vuelo al destruir y falla por red también se reintenta', async () => {
    let soltar!: () => void
    let primera = true
    const { c, enviar } = armar((_d, rev) => {
      if (primera) { primera = false; return new Promise((_r, rej) => { soltar = () => rej(sinRed()) }) }
      return Promise.resolve({ ok: true, rev: rev + 1 })
    })
    c.programar('a'); await tick(800)
    c.destruir(); soltar(); await tick(0)
    await tick(1000)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['a', 0, 'g1']])
    expect(c.rev).toBe(1); expect(c.hayPendientes()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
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

describe('ColaGuardado · el rev tiene que avanzar y nunca baja', () => {
  it('un ok con un rev menor que el enviado es una respuesta rara', async () => {
    const { c, estados } = armar(async () => ({ ok: true, rev: 3 }))
    c.fijarRev(5); c.programar('a'); await tick(800)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'respuesta' })
    expect(c.rev).toBe(5)
  })

  it('un ok que vuelve después de un fijarRev mayor no baja el rev', async () => {
    let soltar!: () => void
    const { c } = armar((_d, rev) => new Promise(r => { soltar = () => r({ ok: true, rev: rev + 1 }) }))
    c.programar('a'); await tick(800)
    c.fijarRev(5); soltar(); await tick(0)
    expect(c.rev).toBe(5)
  })

  it('un conflicto que vuelve después de un fijarRev mayor no baja el rev', async () => {
    let soltar!: () => void
    const { c } = armar(() => new Promise(r => { soltar = () => r({ ok: false, motivo: 'conflicto', rev: 3, documento: 's' }) }))
    c.programar('a'); await tick(800)
    c.fijarRev(9); soltar(); await tick(0)
    expect(c.rev).toBe(9)
  })

  it('el reintento sale con el rev de su cadena aunque haya un fijarRev entre medias, y da conflicto (A11)', async () => {
    const { s, enviar: servidor } = servidorFalso({ 0: 'peticion' })
    const { c, enviar, conflictos } = armar(servidor)
    c.programar('a'); await tick(800)                  // no llegó
    s.rev = 5; s.ultimo = null; s.doc = 'otro'; c.fijarRev(5)   // una acción subió el rev mientras tanto
    await tick(1000)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['a', 0, 'g1']])
    expect(conflictos).toEqual([['otro', 5]])
    expect(s.doc).toBe('otro')
  })
})

describe('ColaGuardado · más casos del reintento propio', () => {
  it('un cambio durante el vuelo del reintento propio no lo pisa el ok (A10)', async () => {
    const { s, enviar: servidor } = servidorFalso({ 0: 'respuesta' })
    let soltar!: () => void
    let i = 0
    const { c, enviar } = armar((d, r, id) => {
      if (i++ === 1) return new Promise(res => { soltar = () => res(servidor(d, r, id)) })
      return servidor(d, r, id)
    })
    c.programar('a'); await tick(800)                  // g1 con 'a' entra; la respuesta se pierde
    c.programar('b'); await tick(1000)                 // reintento con 'b' y g1, en vuelo
    expect(enviar).toHaveBeenCalledTimes(2)
    c.programar('c')
    soltar(); await tick(0)                            // ok propio: 'b' no consta, pero 'c' es más nuevo
    await tick(800)
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1'], ['b', 0, 'g1'], ['c', 1, 'g2']])
    expect(s.doc).toBe('c'); expect(c.hayPendientes()).toBe(false)
  })
})

describe('ColaGuardado · contadores de pendientes', () => {
  it('tras un conflicto, lo descartado no cuenta', async () => {
    let primera = true
    const { c, estados } = armar(async (_d, rev) => {
      if (primera) { primera = false; return { ok: false, motivo: 'conflicto', rev: 3, documento: 's' } }
      return { ok: true, rev: rev + 1 }
    })
    c.programar('a'); c.programar('b'); await tick(800)
    c.programar('c')
    expect(estados.at(-1)).toMatchObject({ estado: 'guardando', pendientes: 1 })
  })

  it('tras el ok propio con una copia nueva, la nueva sigue contando hasta su guardado', async () => {
    const { enviar: servidor } = servidorFalso({ 0: 'respuesta' })
    const { c, estados } = armar(servidor)
    c.programar('a'); await tick(800)
    await tick(100); c.programar('b'); await tick(900); await tick(0)
    expect(estados.find(e => e.llamadas === 3)).toMatchObject({ estado: 'guardando', pendientes: 1 })
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.hayPendientes()).toBe(false)
  })

  it('una excepción tras un corte deja de decir «sin conexión»', async () => {
    let i = 0
    const { c, estados } = armar(async () => { if (i++ === 0) throw sinRed(); throw new Redireccion('NEXT_REDIRECT') })
    c.programar('a'); await tick(800); await tick(1000)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'excepcion' })
    c.programar('b')
    expect(estados.at(-1)!.estado).toBe('guardando')
  })
})

describe('ColaGuardado · un error de una copia vieja no retiene una nueva (A4)', () => {
  function conRechazoEnVuelo() {
    let soltar!: () => void
    let primera = true
    const h = armar((_d, rev) => {
      if (primera) { primera = false; return new Promise(r => { soltar = () => r({ ok: false, motivo: 'caracteres' }) }) }
      return Promise.resolve({ ok: true, rev: rev + 1 })
    })
    return { ...h, soltar: () => soltar() }
  }

  it('la corrección hecha mientras viajaba la copia rechazada sale (su demora venció en el vuelo)', async () => {
    const { c, enviar, estados, soltar } = conRechazoEnVuelo()
    c.programar('a\u0000'); await tick(800)
    c.programar('a'); await tick(800)
    soltar(); await tick(0)
    expect(enviar.mock.calls).toEqual([['a\u0000', 0, 'g1'], ['a', 0, 'g2']])
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
  })

  it('la corrección sale al vencer su demora si todavía corría', async () => {
    const { c, enviar, estados, soltar } = conRechazoEnVuelo()
    c.programar('a\u0000'); await tick(800)
    c.programar('a'); await tick(100)
    soltar(); await tick(0)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'caracteres' })
    await tick(700)
    expect(enviar.mock.calls).toEqual([['a\u0000', 0, 'g1'], ['a', 0, 'g2']])
    expect(estados.at(-1)!.estado).toBe('guardado')
  })

  it('y no se pierde si se destruye la cola antes de que vuelva el rechazo', async () => {
    const { c, enviar, soltar } = conRechazoEnVuelo()
    c.programar('a\u0000'); await tick(800)
    c.programar('a'); c.destruir()
    soltar(); await tick(0)
    expect(enviar.mock.calls).toEqual([['a\u0000', 0, 'g1'], ['a', 0, 'g2']])
    expect(c.hayPendientes()).toBe(false)
  })

  it('una excepción sí es parada dura: lo programado durante el vuelo no sale hasta otro cambio', async () => {
    let soltar!: () => void
    const { c, enviar } = armar(() => new Promise((_r, rej) => { soltar = () => rej(new Redireccion('NEXT_REDIRECT')) }))
    c.programar('a'); await tick(800)
    c.programar('b'); await tick(800)
    soltar(); await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(c.hayPendientes()).toBe(true)
  })
})

describe('ColaGuardado · callbacks que lanzan', () => {
  it('nuevoId lanza (A1): la copia sigue pendiente, error «excepcion», ahoraMismo no se cuelga', async () => {
    const roto = new TypeError('crypto.randomUUID is not a function')
    let falla = true
    const { c, enviar, estados, excepciones } = armar(okMasUno, { nuevoId: () => { if (falla) throw roto; return 'gx' } })
    c.programar('a'); await tick(800)
    expect(enviar).not.toHaveBeenCalled()
    expect(excepciones).toEqual([roto])
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'excepcion', pendientes: 1 })
    expect(c.hayPendientes()).toBe(true)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'excepcion' })
    falla = false
    c.programar('b'); await tick(800)
    expect(enviar.mock.calls).toEqual([['b', 0, 'gx']])
    expect(estados.at(-1)!.estado).toBe('guardado')
  })

  it('nuevoId lanza dentro de ahoraMismo: rechaza con su error en vez de colgarse', async () => {
    const roto = new TypeError('crypto.randomUUID is not a function')
    const { c, excepciones } = armar(okMasUno, { nuevoId: () => { throw roto } })
    c.programar('a')
    await expect(c.ahoraMismo()).rejects.toBe(roto)
    expect(excepciones).toEqual([])
    expect(c.hayPendientes()).toBe(true)
  })

  it('esReintentable lanza (A2): nunca «Guardado»; la copia sigue pendiente y la excepción original sale', async () => {
    const corte = sinRed()
    const { c, enviar, estados, excepciones } = armar(async () => { throw corte }, { esReintentable: () => { throw new Error('predicado roto') } })
    c.programar('a'); await tick(800)
    expect(excepciones).toEqual([corte])
    expect(estados.some(e => e.estado === 'guardado')).toBe(false)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'excepcion', pendientes: 1 })
    expect(c.hayPendientes()).toBe(true)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'excepcion' })
    await tick(60_000); expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('alCambiarEstado lanza al empezar el envío (A2): la copia no se pierde ni se envía a medias', async () => {
    const roto = new Error('render roto')
    let romper = false
    const { c, enviar, excepciones } = armar(okMasUno, { alCambiarEstado: () => { if (romper) throw roto } })
    c.programar('a'); romper = true
    await tick(800)
    expect(enviar).not.toHaveBeenCalled()
    expect(excepciones[0]).toBe(roto)
    expect(c.hayPendientes()).toBe(true)
    expect(c.estado).toMatchObject({ estado: 'error', motivo: 'excepcion', pendientes: 1 })
    romper = false
    c.programar('b'); await tick(800)
    expect(enviar.mock.calls.map(x => [x[0], x[1]])).toEqual([['b', 0]])
    expect(c.hayPendientes()).toBe(false)
  })

  it('alCambiarEstado lanza al terminar (A3): ahoraMismo no se cuelga', async () => {
    const roto = new Error('render roto')
    let soltar!: () => void
    let romper = false
    const { c, excepciones } = armar((_d, rev) => new Promise(r => { soltar = () => r({ ok: true, rev: rev + 1 }) }),
      { alCambiarEstado: () => { if (romper) throw roto } })
    c.programar('a'); await tick(800)
    const espera = c.ahoraMismo()
    romper = true; soltar()
    await expect(espera).rejects.toBe(roto)
    expect(excepciones).toEqual([])
    expect(c.rev).toBe(1); expect(c.hayPendientes()).toBe(false)
  })

  it('alCambiarEstado lanza al terminar sin nadie esperando: va a alExcepcion', async () => {
    const roto = new Error('render roto')
    let soltar!: () => void
    let romper = false
    const { c, excepciones } = armar((_d, rev) => new Promise(r => { soltar = () => r({ ok: true, rev: rev + 1 }) }),
      { alCambiarEstado: () => { if (romper) throw roto } })
    c.programar('a'); await tick(800)
    romper = true; soltar(); await tick(0)
    expect(excepciones[0]).toBe(roto)
    expect(c.rev).toBe(1)
  })

  it('alConflicto lanza (A8): va a alExcepcion y no se restaura la copia vieja', async () => {
    const roto = new Error('alConflicto roto')
    const { c, enviar, excepciones } = armar(async () => ({ ok: false, motivo: 'conflicto', rev: 4, documento: 's' }),
      { alConflicto: () => { throw roto } })
    c.programar('a'); await tick(800); await tick(60_000)
    expect(excepciones).toEqual([roto])
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(c.hayPendientes()).toBe(false)
    expect(c.rev).toBe(0)                              // el editor no reemplazó su copia: el rev no avanza
  })

  it('R1: alConflicto lanza y el usuario sigue editando su copia vieja: no pisa lo de la otra persona', async () => {
    const { s, enviar: servidor } = servidorFalso({})
    s.doc = 'de otra persona'; s.rev = 7; s.ultimo = 'otro'
    let romper = true
    const vistos: [string, number][] = []
    const { c, excepciones } = armar(servidor, {
      alConflicto: (d, r) => { vistos.push([d, r]); if (romper) throw new Error('alConflicto roto') },
    })
    c.programar('mio'); await tick(800)
    expect(excepciones).toHaveLength(1)
    romper = false
    c.programar('mio+1'); await tick(800)            // sobre la copia vieja: vuelve a dar conflicto
    expect(s.doc).toBe('de otra persona')
    expect(vistos).toEqual([['de otra persona', 7], ['de otra persona', 7]])
    expect(c.rev).toBe(7)                              // ahora sí: el editor ya tiene la copia del servidor
  })

  it('N19: la copia recogida en el reintento es la que se restaura si después lanza un callback', async () => {
    let romper = false
    const { c } = armar(async () => { throw sinRed() }, { alCambiarEstado: () => { if (romper) throw new Error('render roto') } })
    c.programar('a'); await tick(800)
    c.programar('b'); romper = true
    await tick(1000)                                   // el reintento recoge 'b' y el emitir lanza
    const interna = c as unknown as { pendiente: { doc: string } | null }
    expect(interna.pendiente?.doc).toBe('b')
  })

  it('N26: tras un alConflicto que lanza, ahoraMismo no dice ok y exclusivo no ejecuta la acción', async () => {
    const { c } = armar(async () => ({ ok: false, motivo: 'conflicto', rev: 4, documento: 's' }),
      { alConflicto: () => { throw new Error('alConflicto roto') } })
    c.programar('a'); await tick(800)
    expect(c.hayPendientes()).toBe(false)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: false, motivo: 'excepcion' })
    const fn = vi.fn(async (rev: number) => rev + 1)
    await expect(c.exclusivo(fn)).resolves.toEqual({ ok: false, motivo: 'excepcion' })
    expect(fn).not.toHaveBeenCalled()
  })

  it('ahora lanza al confirmar: la copia vuelve a la cola en vez de darse por guardada', async () => {
    const roto = new Error('reloj roto')
    const { c, excepciones, estados } = armar(okMasUno, { ahora: () => { throw roto } })
    c.programar('a'); await tick(800)
    expect(excepciones[0]).toBe(roto)
    expect(estados.some(e => e.estado === 'guardado')).toBe(false)
    expect(c.hayPendientes()).toBe(true)
  })

  it('alExcepcion que lanza: el estado queda bien y su error sale fuera de la cola', async () => {
    const espia = vi.spyOn(globalThis, 'queueMicrotask').mockImplementation(() => {})
    try {
      const roto = new Error('alExcepcion roto')
      const redireccion = new Redireccion('NEXT_REDIRECT')
      const { c, enviar } = armar(async () => { throw redireccion }, { alExcepcion: () => { throw roto } })
      c.programar('a'); await tick(800)
      expect(espia).toHaveBeenCalledTimes(1)
      expect(() => espia.mock.calls[0][0]()).toThrow(roto)
      expect(c.estado).toMatchObject({ estado: 'error', motivo: 'excepcion', pendientes: 1 })
      await tick(60_000); expect(enviar).toHaveBeenCalledTimes(1)
    } finally {
      espia.mockRestore()
    }
  })

  it('dos ahoraMismo esperando reciben los dos la misma excepción, y alExcepcion no', async () => {
    const redireccion = new Redireccion('NEXT_REDIRECT')
    let soltar!: () => void
    const { c, excepciones } = armar(() => new Promise((_r, rej) => { soltar = () => rej(redireccion) }))
    c.programar('a'); await tick(800)
    const uno = c.ahoraMismo(), dos = c.ahoraMismo()
    soltar()
    await expect(uno).rejects.toBe(redireccion)
    await expect(dos).rejects.toBe(redireccion)
    expect(excepciones).toEqual([])
  })
})

describe('ColaGuardado · exclusivo', () => {
  /** Una acción que sube el rev en el servidor y limpia ultimo_guardado (como aprobacion_enviar). */
  const accion = (s: { rev: number; ultimo: string | null }) => (rev: number) => {
    if (s.rev !== rev) return Promise.resolve(s.rev)
    s.rev = rev + 1; s.ultimo = null
    return Promise.resolve(s.rev)
  }

  it('vacía lo pendiente sin la demora, ejecuta con el rev vigente y fija el que devuelve', async () => {
    const { s, enviar: servidor } = servidorFalso({})
    const { c, enviar } = armar(servidor)
    c.programar('a')
    const fn = vi.fn((rev: number) => { expect(s.doc).toBe('a'); return accion(s)(rev) })
    await expect(c.exclusivo(fn)).resolves.toEqual({ ok: true, rev: 2 })
    expect(enviar.mock.calls).toEqual([['a', 0, 'g1']])
    expect(fn).toHaveBeenCalledWith(1)
    expect(c.rev).toBe(2)
  })

  it('A6b: lo que se edita mientras viaja la acción sale después, con el rev nuevo y sin conflicto', async () => {
    const { s, enviar: servidor } = servidorFalso({})
    const { c, enviar, conflictos } = armar(servidor)
    let soltar!: () => void
    const hecho = c.exclusivo(rev => new Promise<number>(r => { soltar = () => { void accion(s)(rev).then(r) } }))
    await tick(0)
    c.programar('b'); await tick(5000)
    expect(enviar).not.toHaveBeenCalled()
    expect(c.hayPendientes()).toBe(true)
    soltar()
    await expect(hecho).resolves.toEqual({ ok: true, rev: 1 })
    await tick(0)
    expect(enviar.mock.calls).toEqual([['b', 1, 'g1']])
    expect(conflictos).toEqual([]); expect(s.doc).toBe('b'); expect(c.rev).toBe(2)
  })

  it('un ahoraMismo durante la acción no guarda con el rev viejo: espera a que termine', async () => {
    const { s, enviar: servidor } = servidorFalso({})
    const { c, enviar, conflictos } = armar(servidor)
    let soltar!: () => void
    const hecho = c.exclusivo(rev => new Promise<number>(r => { soltar = () => { void accion(s)(rev).then(r) } }))
    await tick(0)
    c.programar('b')
    let listo = false
    const vaciado = c.ahoraMismo().then(r => { listo = true; return r })
    await tick(0)
    expect(enviar).not.toHaveBeenCalled(); expect(listo).toBe(false)
    soltar(); await hecho
    await expect(vaciado).resolves.toEqual({ ok: true })
    expect(enviar.mock.calls).toEqual([['b', 1, 'g1']])
    expect(conflictos).toEqual([])
  })

  it.each([
    ['conflicto', async () => ({ ok: false, motivo: 'conflicto', rev: 3, documento: 's' })],
    ['estructura', async () => ({ ok: false, motivo: 'estructura' })],
    ['sin_conexion', async () => { throw sinRed() }],
  ] as [string, Enviar][])('si el vaciado da %s, la acción no se ejecuta y el resultado dice por qué', async (motivo, enviar) => {
    const { c } = armar(enviar)
    c.programar('a')
    const fn = vi.fn(async (rev: number) => rev + 1)
    await expect(c.exclusivo(fn)).resolves.toEqual({ ok: false, motivo })
    expect(fn).not.toHaveBeenCalled()
  })

  it('sin conexión: tras no ejecutar, la cola sigue reintentando sola', async () => {
    let falla = 1
    const { c, enviar } = armar(async (_d, rev) => { if (falla-- > 0) throw sinRed(); return { ok: true, rev: rev + 1 } })
    c.programar('a')
    await expect(c.exclusivo(async rev => rev + 1)).resolves.toEqual({ ok: false, motivo: 'sin_conexion' })
    await tick(1000)
    expect(enviar).toHaveBeenCalledTimes(2); expect(c.hayPendientes()).toBe(false)
  })

  it('una excepción no reintentable al vaciar llega al llamador y la acción no corre', async () => {
    const redireccion = new Redireccion('NEXT_REDIRECT')
    const { c, excepciones } = armar(async () => { throw redireccion })
    c.programar('a')
    const fn = vi.fn(async (rev: number) => rev + 1)
    await expect(c.exclusivo(fn)).rejects.toBe(redireccion)
    expect(fn).not.toHaveBeenCalled(); expect(excepciones).toEqual([])
  })

  it('si la acción lanza, la excepción llega al llamador y la cola se reanuda con el rev de antes', async () => {
    const roto = new Error('acción rota')
    const { c, enviar } = armar(okMasUno)
    let fallar!: () => void
    const hecho = c.exclusivo(() => new Promise<number>((_r, rej) => { fallar = () => rej(roto) }))
    await tick(0)
    c.programar('b'); await tick(1000)
    expect(enviar).not.toHaveBeenCalled()
    fallar()
    await expect(hecho).rejects.toBe(roto)
    await tick(0)
    expect(enviar.mock.calls).toEqual([['b', 0, 'g1']])
    expect(c.rev).toBe(1)
  })

  it('si la acción devuelve un rev inválido, rechaza y la cola se reanuda', async () => {
    const { c, enviar } = armar(okMasUno)
    const hecho = c.exclusivo(async () => Number.NaN)
    c.programar('b')
    await expect(hecho).rejects.toThrow()
    await tick(800)
    expect(enviar.mock.calls).toEqual([['b', 0, 'g1']])
  })

  it('dos exclusivo seguidos corren uno detrás de otro, el segundo con el rev del primero', async () => {
    const { c } = armar(okMasUno)
    const vistos: number[] = []
    const a = c.exclusivo(async rev => { vistos.push(rev); return rev + 1 })
    const b = c.exclusivo(async rev => { vistos.push(rev); return rev + 1 })
    await expect(a).resolves.toEqual({ ok: true, rev: 1 })
    await expect(b).resolves.toEqual({ ok: true, rev: 2 })
    expect(vistos).toEqual([0, 1])
  })

  it('después de destruir es un error de programación', async () => {
    const { c } = armar(okMasUno)
    c.destruir()
    await expect(c.exclusivo(async rev => rev)).rejects.toThrow()
  })

  it('R3: uno que esperaba turno cuando se destruyó la cola no ejecuta su acción', async () => {
    const { c } = armar(okMasUno)
    let soltar!: () => void
    const primero = c.exclusivo(rev => new Promise<number>(r => { soltar = () => r(rev + 1) }))
    const fn = vi.fn(async (rev: number) => rev + 1)
    const segundo = c.exclusivo(fn)
    await tick(0)
    c.destruir()
    soltar()
    await expect(primero).resolves.toEqual({ ok: true, rev: 1 })
    await expect(segundo).rejects.toThrow()
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('ColaGuardado · id por defecto', () => {
  it('sin crypto.randomUUID (contexto no seguro, p. ej. el dev por la IP de la LAN) usa getRandomValues', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: (b: Uint8Array) => real.getRandomValues(b) })
    try {
      const enviar = vi.fn(okMasUno)
      const c = new ColaGuardado<string>(0, { enviar, esReintentable: () => false,
        alCambiarEstado: () => {}, alConflicto: () => {}, alExcepcion: () => {} })
      c.programar('a'); await tick(800)
      expect(enviar.mock.calls[0][2]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

/* Task 4.12, «Antes de empezar». Tras un `bloqueada` la cola conserva la copia rechazada y `exclusivo` no
   corre; el editor, al aplicar la recarga del bloqueo, ya la reemplazó por la del servidor: `descartar()`
   la suelta. Las carreras: lo que esté en vuelo al descartar no puede volver a la cola ni dejar el
   indicador en rojo, y lo programado DESPUÉS de descartar sale con normalidad. */
describe('ColaGuardado · descartar()', () => {
  const bloqueada = { ok: false, motivo: 'bloqueada', version: 'asis' } as const

  it('tras un bloqueo suelta la copia rechazada: guardado, sin pendientes y exclusivo corre', async () => {
    const { c, enviar, estados } = armar(async () => bloqueada)
    c.programar('a'); await tick(800)
    expect(estados.at(-1)).toMatchObject({ estado: 'error', motivo: 'bloqueada' })
    expect(c.hayPendientes()).toBe(true)
    c.descartar()
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.estado).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.hayPendientes()).toBe(false)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: true })
    const fn = vi.fn(async (rev: number) => rev + 1)
    await expect(c.exclusivo(fn)).resolves.toEqual({ ok: true, rev: 1 })
    expect(fn).toHaveBeenCalledWith(0)
    expect(enviar).toHaveBeenCalledTimes(1)                  // la rechazada no se reenvía
  })

  it('lo programado después de descartar se guarda con el rev vigente', async () => {
    let bloquear = true
    const { c, enviar, estados } = armar(async (_d, rev) => (bloquear ? bloqueada : { ok: true, rev: rev + 1 }))
    c.programar('a'); await tick(800)
    c.descartar(); bloquear = false
    c.programar('b'); await tick(800)
    expect(enviar).toHaveBeenLastCalledWith('b', 0, 'g2')
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.rev).toBe(1)
  })

  it('despierta a quien esperaba en ahoraMismo() lo que retenía un exclusivo', async () => {
    const { c } = armar(okMasUno)
    let soltar!: () => void
    const ex = c.exclusivo(rev => new Promise<number>(r => { soltar = () => r(rev) }))
    await tick(0)
    c.programar('a')                                         // retenido: el exclusivo tiene la cola
    let resuelto = false
    const espera = c.ahoraMismo().then(r => { resuelto = true; return r })
    await tick(0)
    expect(resuelto).toBe(false)
    c.descartar()
    await tick(0)
    expect(resuelto).toBe(true)
    await expect(espera).resolves.toEqual({ ok: true })
    soltar(); await ex
  })

  it('carrera: la copia en vuelo al descartar que vuelve rechazada no regresa a la cola ni deja el rojo', async () => {
    let soltar!: (r: unknown) => void
    const { c, enviar, estados } = armar(() => new Promise(r => { soltar = r }))
    c.programar('a'); await tick(800)
    expect(enviar).toHaveBeenCalledTimes(1)
    c.descartar()
    soltar(bloqueada); await tick(0)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.hayPendientes()).toBe(false)
    await expect(c.ahoraMismo()).resolves.toEqual({ ok: true })
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('carrera: lo programado tras descartar sale aunque la copia descartada vuelva rechazada', async () => {
    const soltar: ((r: unknown) => void)[] = []
    const { c, enviar, estados } = armar((_d, rev) => new Promise(r => { soltar.push(x => r(x ?? { ok: true, rev: rev + 1 })) }))
    c.programar('a'); await tick(800)
    c.descartar()
    c.programar('b'); await tick(800)
    soltar[0](bloqueada); await tick(0)
    expect(enviar).toHaveBeenCalledTimes(2); expect(enviar).toHaveBeenLastCalledWith('b', 0, 'g2')
    soltar[1](undefined); await tick(0)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.rev).toBe(1)
  })

  it('carrera: una copia descartada que esperaba por un corte de red no se reintenta', async () => {
    const { c, enviar, estados } = armar(async () => { throw sinRed() })
    c.programar('a'); await tick(800)
    expect(estados.at(-1)).toMatchObject({ estado: 'cola' })
    c.descartar()
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.hayPendientes()).toBe(false)
  })

  it('carrera: tras un corte, el reintento lleva lo programado después de descartar (mismo id y rev)', async () => {
    let falla = 1
    const { c, enviar, estados } = armar(async (_d, rev) => { if (falla-- > 0) throw sinRed(); return { ok: true, rev: rev + 1 } })
    c.programar('a'); await tick(800)
    c.descartar()
    c.programar('b')
    await tick(1000)
    expect(enviar).toHaveBeenNthCalledWith(2, 'b', 0, 'g1')
    // El ok de un reintento con otra copia no garantiza que entrara 'b': sale otra vez, con id nuevo.
    await tick(0)
    expect(enviar).toHaveBeenCalledTimes(3); expect(enviar).toHaveBeenLastCalledWith('b', 1, 'g2')
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
  })

  it('carrera: el ok dudoso de un reintento con una copia descartada no la reenvía', async () => {
    // 'a' sale y se corta; en la espera llega 'b', que el reintento lleva con el id de 'a'; mientras
    // viaja se descarta. Su ok es dudoso (pudo entrar 'a'): sin descartar, 'b' saldría otra vez.
    let i = 0
    let soltar!: () => void
    const { c, enviar, estados } = armar((_d, rev) => (i++ === 0 ? Promise.reject(sinRed()) : new Promise(r => { soltar = () => r({ ok: true, rev: rev + 1 }) })))
    c.programar('a'); await tick(800)
    c.programar('b'); await tick(1000)
    expect(enviar).toHaveBeenLastCalledWith('b', 0, 'g1')
    c.descartar()
    soltar(); await tick(0)
    await tick(60_000)
    expect(enviar).toHaveBeenCalledTimes(2)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', pendientes: 0 })
    expect(c.rev).toBe(1)
  })

  it('carrera: la copia en vuelo que entra después de descartar cuenta como guardada', async () => {
    let soltar!: () => void
    const { c, estados } = armar((_d, rev) => new Promise(r => { soltar = () => r({ ok: true, rev: rev + 1 }) }))
    c.programar('a'); await tick(800)
    c.descartar()
    // Aún viaja: no se finge guardado, pero lo descartado ya no cuenta como cambio por guardar.
    expect(c.estado).toMatchObject({ estado: 'guardando', pendientes: 0 })
    soltar(); await tick(0)
    expect(estados.at(-1)).toMatchObject({ estado: 'guardado', en: 'T', pendientes: 0 })
    expect(c.rev).toBe(1)
  })

  it('carrera: un conflicto de la copia en vuelo se sigue entregando (el servidor cambió)', async () => {
    let soltar!: () => void
    const { c, conflictos } = armar(() => new Promise(r => { soltar = () => r({ ok: false, motivo: 'conflicto', rev: 4, documento: 's' }) }))
    c.programar('a'); await tick(800)
    c.descartar()
    soltar(); await tick(0)
    expect(conflictos).toEqual([['s', 4]])
    expect(c.rev).toBe(4)
  })

  it('carrera: una excepción de la copia en vuelo se sigue relanzando, pero la copia no vuelve', async () => {
    let soltar!: () => void
    const { c, excepciones } = armar(() => new Promise((_r, no) => { soltar = () => no(new Redireccion()) }))
    c.programar('a'); await tick(800)
    c.descartar()
    soltar(); await tick(0)
    expect(excepciones).toHaveLength(1); expect(excepciones[0]).toBeInstanceOf(Redireccion)
    expect(c.hayPendientes()).toBe(false)
  })

  it('sin nada que descartar no cambia nada; después de destruir no hace nada', async () => {
    let falla = 1
    const { c, enviar, estados } = armar(async (_d, rev) => { if (falla-- > 0) throw sinRed(); return { ok: true, rev: rev + 1 } })
    c.descartar()
    expect(c.estado).toMatchObject({ estado: 'guardado', pendientes: 0 })
    c.programar('a'); c.destruir()
    await tick(0)
    expect(enviar).toHaveBeenCalledTimes(1)                  // se cortó: destruir() sigue en silencio
    const n = estados.length
    expect(() => c.descartar()).not.toThrow()
    expect(estados.length).toBe(n)
    await tick(1000)
    expect(enviar).toHaveBeenCalledTimes(2)                  // el reintento de destruir() no se corta
    expect(enviar).toHaveBeenLastCalledWith('a', 0, 'g1')
  })
})
