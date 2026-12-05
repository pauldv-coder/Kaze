import { describe, expect, it } from 'vitest'
import {
  esCorteDeRed, esNavegacionDeNext, propsIndicador, TEXTO_MOTIVO, avisarAlSalir, entraEnBloqueo,
  historiaInicial, conCambio, deshacerUno, rehacerUno, volverA, MAX_PILA,
  infoDe, infoDeCargado, infoParaConflicto, leerEnlace, buscarDeEnlace, avisoBloqueada,
  debeConciliar, fusionarTrasBloqueo, prepararCambio,
} from '@/lib/captura/editor'
import { conInfoDeVersiones } from '@/lib/captura/modelo'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { semillaPrototipo } from './_fixtures'
import type { EstadoCola } from '@/lib/captura/guardado'
import type { ProcesoDoc, ProcesoVista } from '@/lib/captura/tipos'

describe('esCorteDeRed', () => {
  it('reconoce el error de fetch de cada navegador y de Node', () => {
    for (const m of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'fetch failed', 'Network request failed']) {
      expect(esCorteDeRed(new TypeError(m)), m).toBe(true)
    }
  })
  it('un TypeError de un bug del cliente NO es un corte (reintentaría para siempre)', () => {
    expect(esCorteDeRed(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false)
    expect(esCorteDeRed(new TypeError('x is not a function'))).toBe(false)
  })
  it('el mensaje de red en otra clase de error no cuenta, ni la navegación de Next', () => {
    expect(esCorteDeRed(new Error('Failed to fetch'))).toBe(false)
    const redirect = Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' })
    expect(esCorteDeRed(redirect)).toBe(false)
    expect(esCorteDeRed({ name: 'TypeError', message: 'Failed to fetch' })).toBe(false)
    expect(esCorteDeRed(undefined)).toBe(false)
  })
})

/* Fix round 1 de la 7.2–7.4 (A-M2): lo que no es un corte de red se separa en la navegación de Next (se relanza: la
   sesión caducada navega a /login) y lo demás (un 5xx, una acción que el servidor ya no reconoce), que se dice. */
describe('esNavegacionDeNext', () => {
  it('redirect() y notFound() de Next (por su digest)', () => {
    expect(esNavegacionDeNext(Object.assign(new Error('NEXT_REDIRECT'), { digest: 'NEXT_REDIRECT;replace;/login;307;' }))).toBe(true)
    expect(esNavegacionDeNext(Object.assign(new Error('x'), { digest: 'NEXT_HTTP_ERROR_FALLBACK;404' }))).toBe(true)
  })
  it('lo demás no: un error de red, un 5xx, un error sin digest o con otro, y lo que no es un objeto', () => {
    expect(esNavegacionDeNext(new TypeError('Failed to fetch'))).toBe(false)
    expect(esNavegacionDeNext(new Error('An unexpected response was received from the server.'))).toBe(false)
    expect(esNavegacionDeNext(Object.assign(new Error('x'), { digest: '3428291' }))).toBe(false)
    expect(esNavegacionDeNext(Object.assign(new Error('x'), { digest: 42 }))).toBe(false)
    expect(esNavegacionDeNext({ digest: 'NEXT_REDIRECT;x' })).toBe(true)
    expect(esNavegacionDeNext('NEXT_REDIRECT')).toBe(false)
    expect(esNavegacionDeNext(null)).toBe(false)
  })
})

describe('propsIndicador', () => {
  const ahora = new Date('2026-11-22T15:00:00Z')
  it('guardado: «hace N» desde la última confirmación', () => {
    expect(propsIndicador({ estado: 'guardado', en: '2026-11-22T14:58:00Z', pendientes: 0 }, ahora))
      .toEqual({ estado: 'guardado', hace: 'hace 2 min', pendientes: 0 })
    expect(propsIndicador({ estado: 'guardado', en: '2026-11-22T14:59:58Z', pendientes: 0 }, ahora).hace).toBe('ahora')
    expect(propsIndicador({ estado: 'guardado', en: null, pendientes: 0 }, ahora).hace).toBeUndefined()
  })
  it('cola: los cambios pendientes, sin «hace»', () => {
    expect(propsIndicador({ estado: 'cola', en: '2026-11-22T14:58:00Z', pendientes: 3 }, ahora))
      .toEqual({ estado: 'cola', pendientes: 3 })
  })
  it('error: el motivo real, nunca «reintentando» (el error no reintenta)', () => {
    for (const motivo of Object.keys(TEXTO_MOTIVO) as (keyof typeof TEXTO_MOTIVO)[]) {
      const e: EstadoCola = { estado: 'error', en: null, pendientes: 1, motivo }
      const p = propsIndicador(e, ahora)
      expect(p).toEqual({ estado: 'error', pendientes: 1, motivo: TEXTO_MOTIVO[motivo] })
      expect(p.motivo).not.toMatch(/reintent/i)
    }
    // Un texto por motivo: si dos dijeran lo mismo, el indicador no diría el motivo real.
    expect(new Set(Object.values(TEXTO_MOTIVO)).size).toBe(6)
  })
})

describe('avisarAlSalir y entraEnBloqueo', () => {
  const err = (motivo: 'bloqueada' | 'estructura'): EstadoCola => ({ estado: 'error', en: null, pendientes: 1, motivo })
  it('avisa si queda algo sin guardar', () => {
    expect(avisarAlSalir({ estado: 'guardando', en: null, pendientes: 1 }, true)).toBe(true)
    expect(avisarAlSalir(err('estructura'), true)).toBe(true)
    expect(avisarAlSalir({ estado: 'guardado', en: null, pendientes: 0 }, false)).toBe(false)
  })
  it('no avisa por la copia que rechazó un bloqueo: el editor ya la cambió por la del servidor', () => {
    expect(avisarAlSalir(err('bloqueada'), true)).toBe(false)
  })
  it('entraEnBloqueo solo en la transición (la cola repite estados)', () => {
    const g: EstadoCola = { estado: 'guardando', en: null, pendientes: 1 }
    expect(entraEnBloqueo(g, err('bloqueada'))).toBe(true)
    expect(entraEnBloqueo(null, err('bloqueada'))).toBe(true)
    expect(entraEnBloqueo(err('bloqueada'), err('bloqueada'))).toBe(false)
    expect(entraEnBloqueo(g, err('estructura'))).toBe(false)
  })
})

describe('avisoBloqueada', () => {
  it('copy del prototipo según el estado', () => {
    expect(avisoBloqueada('aprobado')).toBe('Esta versión está aprobada: crea una versión nueva para editarla.')
    expect(avisoBloqueada('revision')).toBe('Esta versión está en revisión: crea una versión nueva para editarla.')
  })
})

describe('historia: cambiar, deshacer, rehacer y volver (app.jsx:78-130)', () => {
  it('cambiar apila lo de antes y vacía rehacer', () => {
    let h = historiaInicial('a')
    h = conCambio(h, 'Uno', 'b', 't1')
    h = conCambio(h, 'Dos', 'c', 't2')
    expect(h).toEqual({ local: 'c', pila: [{ etiqueta: 'Uno', estado: 'a', en: 't1' }, { etiqueta: 'Dos', estado: 'b', en: 't2' }], rehacer: [] })
    const d = deshacerUno(h, 't3')!
    expect(conCambio(d.historia, 'Tres', 'x', 't4').rehacer).toEqual([])
  })
  it('la pila guarda los últimos 60', () => {
    let h = historiaInicial(0)
    for (let i = 1; i <= MAX_PILA + 5; i++) h = conCambio(h, 'c' + i, i, 't')
    expect(MAX_PILA).toBe(60)
    expect(h.pila).toHaveLength(60)
    expect(h.pila[0].estado).toBe(5)
    expect(h.pila[59].estado).toBe(MAX_PILA + 4)
  })
  it('deshacer vuelve al estado anterior y lo pasa a rehacer, con su etiqueta', () => {
    const h = conCambio(conCambio(historiaInicial('a'), 'Uno', 'b', 't1'), 'Dos', 'c', 't2')
    const d = deshacerUno(h, 't3')!
    expect(d.etiqueta).toBe('Dos')
    expect(d.historia).toEqual({ local: 'b', pila: [{ etiqueta: 'Uno', estado: 'a', en: 't1' }], rehacer: [{ etiqueta: 'Dos', estado: 'c', en: 't3' }] })
    const r = rehacerUno(d.historia, 't4')!
    expect(r.etiqueta).toBe('Dos')
    expect(r.historia).toEqual({ local: 'c', pila: [{ etiqueta: 'Uno', estado: 'a', en: 't1' }, { etiqueta: 'Dos', estado: 'b', en: 't4' }], rehacer: [] })
  })
  it('rehacer en el borde de 60 no pierde ni duplica pasos', () => {
    let h = historiaInicial(0)
    for (let i = 1; i <= MAX_PILA; i++) h = conCambio(h, 'c' + i, i, 't')
    expect(h.pila).toHaveLength(60)
    const r = rehacerUno(deshacerUno(h, 't')!.historia, 't')!.historia
    expect(r.local).toBe(60)
    expect(r.pila).toHaveLength(60)
    expect(r.pila[0].estado).toBe(0)
    expect(r.pila[59].estado).toBe(59)
    expect(r.rehacer).toEqual([])
  })
  it('deshacer y rehacer en vacío no hacen nada', () => {
    expect(deshacerUno(historiaInicial('a'), 't')).toBeNull()
    expect(rehacerUno(historiaInicial('a'), 't')).toBeNull()
  })
  it('deshacer dos veces y rehacer dos veces deja todo como estaba', () => {
    const h = conCambio(conCambio(historiaInicial('a'), 'Uno', 'b', 't1'), 'Dos', 'c', 't2')
    const d2 = deshacerUno(deshacerUno(h, 't')!.historia, 't')!.historia
    expect(d2.local).toBe('a')
    expect(d2.rehacer.map(p => p.etiqueta)).toEqual(['Dos', 'Uno'])
    const r2 = rehacerUno(rehacerUno(d2, 't')!.historia, 't')!.historia
    expect(r2.local).toBe('c')
    expect(r2.pila.map(p => [p.etiqueta, p.estado])).toEqual([['Uno', 'a'], ['Dos', 'b']])
  })
  it('volver a antes de un cambio: recorta la pila, apila el regreso y vacía rehacer', () => {
    let h = historiaInicial('a')
    h = conCambio(h, 'Uno', 'b', 't1'); h = conCambio(h, 'Dos', 'c', 't2'); h = conCambio(h, 'Tres', 'd', 't3')
    h = { ...h, rehacer: [{ etiqueta: 'X', estado: 'z', en: 't' }] }
    const v = volverA(h, 1, 't4')!
    expect(v).toEqual({ local: 'b', pila: [{ etiqueta: 'Uno', estado: 'a', en: 't1' }, { etiqueta: 'Volvió a antes de «Dos»', estado: 'd', en: 't4' }], rehacer: [] })
    // Y lo de volver también se deshace.
    expect(deshacerUno(v, 't5')!.historia.local).toBe('d')
    expect(volverA(h, 7, 't')).toBeNull()
  })
})

const vista = (tobe: boolean): ProcesoVista => ({
  versiones: {
    asis: { numero: 2, estado: 'aprobado' },
    tobe: tobe ? { numero: 1, estado: 'revision' } : null,
  },
} as unknown as ProcesoVista)
const doc = (tobe: boolean): ProcesoDoc => ({ versiones: { asis: {}, tobe: tobe ? {} : null } } as unknown as ProcesoDoc)

describe('info de versiones', () => {
  it('infoDe saca número y estado de la vista', () => {
    expect(infoDe(vista(true))).toEqual({ asis: { numero: 2, estado: 'aprobado' }, tobe: { numero: 1, estado: 'revision' } })
    expect(infoDe(vista(false)).tobe).toBeNull()
  })
  it('infoDeCargado: de lo que devuelve obtenerProceso', () => {
    const base = { numeros: { asis: 3, tobe: 2 }, estados: { asis: 'borrador' as const, tobe: 'cambios' as const } }
    expect(infoDeCargado(base)).toEqual({ asis: { numero: 3, estado: 'borrador' }, tobe: { numero: 2, estado: 'cambios' } })
    expect(infoDeCargado({ numeros: { asis: 1, tobe: null }, estados: { asis: 'borrador', tobe: null } }).tobe).toBeNull()
  })
  it('infoParaConflicto conserva lo conocido y no deja caer un To-Be que llegó con el conflicto', () => {
    const conocida = infoDe(vista(false))
    // Sin esto, conInfoDeVersiones tiraba el To-Be (necesita las dos cosas) y el guardado siguiente
    // mandaba tobe: null contra un numero_tobe que ya no es null: «estructura».
    expect(infoParaConflicto(doc(true), conocida)).toEqual({ asis: conocida.asis, tobe: { numero: 1, estado: 'borrador' } })
    expect(infoParaConflicto(doc(true), infoDe(vista(true))).tobe).toEqual({ numero: 1, estado: 'revision' })
    expect(infoParaConflicto(doc(false), infoDe(vista(true))).tobe).toBeNull()
  })
})

describe('enlace (pestaña, subvista y versión en la URL)', () => {
  it('lee lo válido y descarta lo demás', () => {
    expect(leerEnlace({}, true)).toEqual({ v: 'asis', tab: 'resumen', sub: null })
    expect(leerEnlace({ v: 'tobe', tab: 'fases', sub: 'tabla' }, true)).toEqual({ v: 'tobe', tab: 'fases', sub: 'tabla' })
    expect(leerEnlace({ v: 'tobe', tab: 'inventada', sub: 'x' }, false)).toEqual({ v: 'asis', tab: 'resumen', sub: null })
    expect(leerEnlace({ tab: ['fases', 'diagrama'] }, false).tab).toBe('resumen')
    expect(leerEnlace({ tab: 'constructor' }, false).tab).toBe('resumen')
  })
  it('escribe solo lo que no es por defecto, así abrir el editor no reescribe la URL', () => {
    expect(buscarDeEnlace({ v: 'asis', tab: 'resumen', sub: null })).toBe('')
    expect(buscarDeEnlace({ v: 'asis', tab: 'fases', sub: null })).toBe('?tab=fases')
    expect(buscarDeEnlace({ v: 'tobe', tab: 'actividades', sub: 'caracterizar' })).toBe('?v=tobe&tab=actividades&sub=caracterizar')
    expect(buscarDeEnlace({ v: 'tobe', tab: 'resumen', sub: null })).toBe('?v=tobe')
  })
  it('ida y vuelta', () => {
    for (const e of [{ v: 'tobe', tab: 'diagrama', sub: null }, { v: 'asis', tab: 'resumen', sub: 'tabla' }] as const) {
      const sp = Object.fromEntries(new URLSearchParams(buscarDeEnlace(e)))
      expect(leerEnlace(sp, true)).toEqual(e)
    }
  })
})

describe('debeConciliar (volver con Atrás: Next restaura la página con datos viejos)', () => {
  const base = { revServidor: 7, revCola: 5, hayHistoria: false, hayPendientes: false }
  it('adopta el servidor si su rev es mayor y no hay nada propio en juego', () => {
    expect(debeConciliar(base)).toBe(true)
  })
  it('no, con el mismo rev o uno menor', () => {
    expect(debeConciliar({ ...base, revServidor: 5 })).toBe(false)
    expect(debeConciliar({ ...base, revServidor: 4 })).toBe(false)
  })
  it('no, si el usuario ya editó o hay algo pendiente: lo resolverá el conflicto', () => {
    expect(debeConciliar({ ...base, hayHistoria: true })).toBe(false)
    expect(debeConciliar({ ...base, hayPendientes: true })).toBe(false)
  })
})

describe('fusionarTrasBloqueo (spec §5.4: el bloqueo no se lleva la ficha)', () => {
  const ver = (n: string) => ({ fases: [{ id: 'f', nombre: n }], sinFase: [], actividades: {}, decisiones: [], diagrama: {} })
  const local = { nombre: 'P', objetivo: 'Objetivo nuevo', versiones: {
    asis: { ...ver('editada'), numero: 1, estado: 'borrador' }, tobe: { ...ver('tobe local'), numero: 1, estado: 'borrador' },
  } } as unknown as ProcesoVista
  const servidor = { nombre: 'P', objetivo: 'Objetivo viejo', versiones: { asis: ver('original'), tobe: ver('tobe servidor') } } as unknown as ProcesoDoc
  const info = { asis: { numero: 1, estado: 'revision' as const }, tobe: { numero: 1, estado: 'borrador' as const } }
  it('la versión bloqueada sale del servidor; la ficha y la versión libre, de la copia local', () => {
    const r = fusionarTrasBloqueo(local, servidor, info)
    expect(r.proceso.objetivo).toBe('Objetivo nuevo')
    expect(r.proceso.versiones.asis.fases[0].nombre).toBe('original')
    expect(r.proceso.versiones.asis.estado).toBe('revision')
    expect(r.proceso.versiones.tobe!.fases[0].nombre).toBe('tobe local')
    expect(r.difiere).toBe(true)
  })
  it('las dos bloqueadas: las dos del servidor', () => {
    const r = fusionarTrasBloqueo(local, servidor, { ...info, tobe: { numero: 1, estado: 'aprobado' } })
    expect(r.proceso.versiones.tobe!.fases[0].nombre).toBe('tobe servidor')
    expect(r.proceso.versiones.tobe!.estado).toBe('aprobado')
  })
  it('sin nada propio que conservar, no hay que volver a guardar', () => {
    const igual = { ...local, objetivo: 'Objetivo viejo', versiones: { ...local.versiones, tobe: { ...local.versiones.tobe!, ...ver('tobe servidor') } } } as unknown as ProcesoVista
    expect(fusionarTrasBloqueo(igual, servidor, info).difiere).toBe(false)
  })
  it('si lo único distinto es la ficha, hay que volver a guardar (si no, se perdería sin aviso)', () => {
    const soloFicha = { ...local, objetivo: 'Solo cambió esto', versiones: { asis: { ...local.versiones.asis, ...ver('editada') },
      tobe: { ...local.versiones.tobe!, ...ver('tobe servidor') } } } as unknown as ProcesoVista
    const servidorIgual = { ...servidor, versiones: { asis: ver('editada'), tobe: ver('tobe servidor') } } as unknown as ProcesoDoc
    const r = fusionarTrasBloqueo(soloFicha, servidorIgual, info)
    expect(r.proceso.objetivo).toBe('Solo cambió esto')
    expect(r.difiere).toBe(true)
  })
  it('un As-Is aprobado sale del servidor igual que uno en revisión', () => {
    const r = fusionarTrasBloqueo(local, servidor, { ...info, asis: { numero: 1, estado: 'aprobado' } })
    expect(r.proceso.versiones.asis.fases[0].nombre).toBe('original')
    expect(r.proceso.versiones.asis.estado).toBe('aprobado')
  })
  it('un To-Be en revisión tampoco es libre', () => {
    const r = fusionarTrasBloqueo(local, servidor, { asis: { numero: 1, estado: 'borrador' }, tobe: { numero: 1, estado: 'revision' } })
    expect(r.proceso.versiones.tobe!.fases[0].nombre).toBe('tobe servidor')
    expect(r.proceso.versiones.asis.fases[0].nombre).toBe('editada')
  })
  it('la estructura del To-Be manda la del servidor', () => {
    const sinTobe = { ...servidor, versiones: { ...servidor.versiones, tobe: null } } as ProcesoDoc
    expect(fusionarTrasBloqueo(local, sinTobe, { ...info, tobe: null }).proceso.versiones.tobe).toBeNull()
    const localSinTobe = { ...local, versiones: { ...local.versiones, tobe: null } } as ProcesoVista
    expect(fusionarTrasBloqueo(localSinTobe, servidor, info).proceso.versiones.tobe!.fases[0].nombre).toBe('tobe servidor')
  })
})

/* Fix round 1 de F5: `cambiar` del editor, en lógica pura. El lienzo pasa la copia de la que salió su diagrama
   (`esperado`): si la copia de trabajo ya es otra (se adoptó una del servidor en ese mismo instante), el cambio no se
   aplica sobre ella con un mapa viejo. */
describe('prepararCambio', () => {
  const proc = (estado: 'borrador' | 'aprobado'): ProcesoVista => conInfoDeVersiones(documentoDesdePrototipo(semillaPrototipo(), {}), { asis: { numero: 1, estado }, tobe: null })
  it('aplica el cambio sobre una copia (el original no se toca)', () => {
    const p = proc('borrador')
    const r = prepararCambio(p, 'asis', (x, m) => { x.nombre = 'Otro'; m.actividades.a_cargar.nombre = 'X' }, {})
    expect(r.ok).toBe(true)
    if (r.ok) { expect(r.proceso.nombre).toBe('Otro'); expect(r.proceso.versiones.asis.actividades.a_cargar.nombre).toBe('X') }
    expect(p.nombre).not.toBe('Otro')
  })
  it('con la copia esperada, entra; con otra, no se aplica y no avisa', () => {
    const p = proc('borrador')
    expect(prepararCambio(p, 'asis', () => {}, { esperado: p }).ok).toBe(true)
    let llamado = false
    expect(prepararCambio(p, 'asis', () => { llamado = true }, { esperado: proc('borrador') })).toEqual({ ok: false, aviso: null })
    expect(llamado).toBe(false)
  })
  it('una versión bloqueada no cambia (salvo la ficha), con el aviso de siempre', () => {
    const p = proc('aprobado')
    expect(prepararCambio(p, 'asis', () => {}, {})).toEqual({ ok: false, aviso: avisoBloqueada('aprobado') })
    expect(prepararCambio(p, 'asis', x => { x.nombre = 'Y' }, { ficha: true }).ok).toBe(true)
    expect(prepararCambio(p, 'tobe', () => {}, {})).toEqual({ ok: false, aviso: null })
  })
  it('rechazar da el motivo como aviso, con punto final', () => {
    const p = proc('borrador')
    expect(prepararCambio(p, 'asis', () => {}, { rechazar: () => 'Hasta 500 actividades' })).toEqual({ ok: false, aviso: 'Hasta 500 actividades.' })
    expect(prepararCambio(p, 'asis', () => {}, { rechazar: () => null }).ok).toBe(true)
  })
})
