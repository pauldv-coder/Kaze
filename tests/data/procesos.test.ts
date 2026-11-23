import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, crearSolicitudPrueba, limpiarProcesos, registrarProceso, clienteAndrade, docSemilla, type DB } from './_captura'
import * as P from '@/lib/data/procesos'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { crearTobe } from '@/lib/captura/modelo'
import * as M from '@/lib/captura/modelo'
import { infoDeCargado } from '@/lib/captura/editor'
import { revisarDecision } from '@/lib/captura/secuencia'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { narrarProceso } from '@/lib/captura/narrador'
import { anexosDe } from '@/lib/captura/anexos'
import { estadoVersion, type EstadoSolicitud } from '@/lib/captura/aprobacion'
import type { EstadoVersion, ProcesoDoc, VersionId } from '@/lib/captura/tipos'
import type { Database } from '@/lib/database.types'

let db: DB, userId: string
beforeAll(async () => { ({ db, userId } = await sesionDe('carmen@cota.test')) })
afterAll(() => limpiarProcesos())

type ArgsEnviar = Database['kaze']['Functions']['aprobacion_enviar']['Args']
/** Argumentos que pasan TODAS las validaciones de aprobacion_enviar (código y codigo_hash coherentes,
 *  nombre no vacío, token de 32, sin visto bueno y solo la etapa final). */
function argsEnviar(procesoId: string, rev: number, version: VersionId = 'asis'): ArgsEnviar {
  const codigo = 'CBM-03-R4TN'
  return { p_proceso: procesoId, p_version: version, p_rev: rev, p_con_vobo: false, p_token: nuevoToken(), p_fotografia: {},
    p_svg: null as never, p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: [{ etapa: 'final', orden: 1, contacto_num: 3, nombre: 'Rosa', cargo: '', area: '', correo: '', codigo, codigo_hash: hashCodigo(codigo) }] as never }
}
/** Pone la versión en revisión como lo haría el servidor. Devuelve la solicitud. */
async function enviarARevision(procesoId: string, rev: number, version: VersionId = 'asis') {
  const { data, error } = await adminDb().rpc('aprobacion_enviar', argsEnviar(procesoId, rev, version))
  if (error) throw error
  expect(data).toMatchObject({ solicitud: expect.any(String), rev: rev + 1 })
  return (data as { solicitud: string }).solicitud
}
/** Respuesta por el enlace de la única persona de la solicitud (no toca el rev del proceso). */
async function responder(solicitudId: string, decision: 'aprobado' | 'cambios') {
  const per = await adminDb().from('aprobacion_personas').select('id').eq('solicitud_id', solicitudId).single()
  if (per.error) throw per.error
  const { data, error } = await adminDb().rpc('aprobacion_registrar', { p_solicitud: solicitudId, p_persona: per.data.id,
    p_decision: decision, p_comentario: (decision === 'cambios' ? 'Falta un paso' : null) as never, p_via: 'enlace',
    p_registrada_por: null as never, p_fecha: null as never })
  if (error) throw error
  expect(data).toBe('ok')
}
async function retirar(solicitudId: string) {
  const { data, error } = await adminDb().rpc('aprobacion_retirar', { p_solicitud: solicitudId })
  if (error) throw error
  expect(data).toBe('ok')
}
async function crearVersion(procesoId: string, version: VersionId, rev: number, tobe: unknown = null) {
  const { data, error } = await adminDb().rpc('crear_version_siguiente', { p_proceso: procesoId, p_version: version, p_rev: rev, p_tobe: tobe as never })
  if (error) throw error
  expect(data).not.toHaveProperty('error')
  return data
}
const guardar = (id: string, documento: unknown, revEsperada: number, guardadoId = randomUUID()) =>
  P.guardarProceso(db, userId, { id, documento: documento as ProcesoDoc, revEsperada, guardadoId })
const filaServidor = async (id: string) =>
  (await adminDb().from('procesos').select('rev, numero_asis, numero_tobe, documento, ultimo_guardado, prefijo').eq('id', id).single()).data!
const bloqueadaEn = (version: VersionId) => ({ ok: false, motivo: 'bloqueada', version })
/** Copia del documento con un cambio en la versión dada (una actividad nueva en «Sin fase»). Antes era
 *  solo una clave en sinFase, pero una clave sin su actividad ya no se guarda (estructura, Task 4.6c). */
function tocarVersion(doc: ProcesoDoc, version: VersionId): ProcesoDoc {
  const d = structuredClone(doc)
  M.agregarActividades(d.versiones[version]!, null, ['Actividad nueva'])
  return d
}
/** Proceso de prueba escrito como el servidor; con To-Be (y su modelo en el documento) si numeroTobe no es null. */
async function procesoCon(numeroAsis = 1, numeroTobe: number | null = null) {
  const doc = docSemilla(); doc.nombre = 'TEST · ' + doc.nombre
  if (numeroTobe !== null) doc.versiones.tobe = crearTobe(doc.versiones.asis)
  return crearProcesoPrueba(adminDb(), { numero_asis: numeroAsis, numero_tobe: numeroTobe, documento: doc as never })
}
const procesoConTobe = () => procesoCon(1, 1)

describe('crear y listar', () => {
  it('crearProceso fija el prefijo y listarProcesos trae la fila con estados derivados', async () => {
    const id = await P.crearProceso(db, userId, { clientId: await clienteAndrade(db), projectId: null, nombre: 'TEST · Radicación de facturas' })
    registrarProceso(id)                       // se limpia aunque falle un expect de abajo
    const fila = (await P.listarProcesos(db)).find(f => f.id === id)
    expect(fila).toMatchObject({ nombre: 'TEST · Radicación de facturas', prefijo: 'TRF', cliente: 'Despacho Andrade & Vega',
      a3: null, projectId: null, estadoAsis: 'borrador', estadoTobe: null, numeroAsis: 1, numeroTobe: null, tieneSolicitudes: false })
  })
  it('crearProceso acepta un A3 del cliente y rechaza uno de otro cliente sin crear nada', async () => {
    const andrade = await clienteAndrade(db)
    const { data: propio } = await db.from('projects').select('id').eq('code', 'A3-014').single()
    const id = await P.crearProceso(db, userId, { clientId: andrade, projectId: propio!.id, nombre: 'TEST · Con A3 propio' })
    registrarProceso(id)
    expect((await P.listarProcesos(db)).find(f => f.id === id)).toMatchObject({ a3: 'A3-014', projectId: propio!.id })
    const { data: ajeno } = await db.from('projects').select('id, client_id').eq('code', 'A3-007').single()
    expect(ajeno!.client_id).not.toBe(andrade)
    const nombre = 'TEST · A3 ajeno ' + randomUUID()
    await expect(P.crearProceso(db, userId, { clientId: andrade, projectId: ajeno!.id, nombre })).rejects.toThrow(/cliente/)
    const { data } = await adminDb().from('procesos').select('id').eq('nombre', nombre)
    for (const f of data ?? []) registrarProceso(f.id)
    expect(data).toEqual([])
  })
  it('listarProcesos marca tieneSolicitudes y deriva el estado de la solicitud', async () => {
    const p = await crearProcesoPrueba()
    await crearSolicitudPrueba(p.id)
    const fila = (await P.listarProcesos(db)).find(f => f.id === p.id)
    expect(fila).toMatchObject({ tieneSolicitudes: true, estadoAsis: 'revision' })
  })
})

describe('proyectosParaVincular', () => {
  it('trae TODOS los proyectos, ordenados por código y con su cliente', async () => {
    const proyectos = await P.proyectosParaVincular(db)
    // Sin truncar: la query va por selectAllRows con { count: 'exact' }, así que el techo de
    // max_rows dejaría de ser una mentira silenciosa y sería una excepción. Aquí se comprueba
    // además contra el total real, que es lo que el desplegable necesita para no perder opciones.
    const { count } = await db.from('projects').select('id', { count: 'exact', head: true })
    expect(proyectos).toHaveLength(count!)
    expect(proyectos.map(p => p.code)).toEqual([...proyectos.map(p => p.code)].sort())
    expect(proyectos.find(p => p.code === 'A3-014')).toMatchObject({
      titulo: 'Reducir reprocesos en conciliaciones', clientId: await clienteAndrade(db),
    })
  })
  it('los A3 de Andrade son 2: es lo que el diálogo ofrece al elegirlo', async () => {
    // El filtrado por cliente vive en nuevo-proceso.tsx, pero el número sale de aquí. Si el seed
    // cambia, que falle este test (con su porqué) y no el `toHaveCount(3)` de A2 en e2e/lista.spec.ts
    // —«Sin proyecto A3» + estos 2—, donde el fallo no diría nada.
    const andrade = await clienteAndrade(db)
    const suyos = (await P.proyectosParaVincular(db)).filter(p => p.clientId === andrade)
    expect(suyos.map(p => p.code)).toEqual(['A3-009', 'A3-014'])
  })
})

describe('vista procesos_lista', () => {
  it('respeta la RLS de quien consulta: un no miembro ve 0 filas, anon no entra y nadie escribe por ella', async () => {
    const p = await crearProcesoPrueba()
    const miembro = await db.from('procesos_lista').select('id').eq('id', p.id)
    expect(miembro.error).toBeNull()
    expect(miembro.data).toHaveLength(1)
    const { db: ajeno } = await sesionDe('ajeno@cota.test')
    const r = await ajeno.from('procesos_lista').select('id')
    expect(r.error).toBeNull()
    expect(r.data).toHaveLength(0)
    const a = await anonDb().from('procesos_lista').select('id')
    expect(a.error?.code).toBe('42501')
    // Sin grant de escritura (solo select). Postgres rechaza antes por la forma de la vista (con
    // joins y LATERAL no es actualizable: 55000) que por el privilegio (42501); cualquiera de los dos.
    const borrar = await db.from('procesos_lista').delete().eq('id', p.id)
    expect(['42501', '55000']).toContain(borrar.error?.code)
    expect(await P.obtenerProceso(db, p.id)).not.toBeNull()
  })
  it('deriva los estados como estadoVersion en los casos de §6.2', async () => {
    type Sol = [VersionId, number, number, EstadoSolicitud]
    const CASOS: { caso: string; asis: number; tobe: number | null; sols: Sol[]; esperado: { asis: EstadoVersion; tobe: EstadoVersion | null } }[] = [
      { caso: 'sin solicitudes', asis: 1, tobe: null, sols: [], esperado: { asis: 'borrador', tobe: null } },
      { caso: 'en revisión', asis: 1, tobe: null, sols: [['asis', 1, 1, 'revision']], esperado: { asis: 'revision', tobe: null } },
      { caso: 'cambios pedidos', asis: 1, tobe: null, sols: [['asis', 1, 1, 'cambios']], esperado: { asis: 'cambios', tobe: null } },
      { caso: 'aprobada', asis: 1, tobe: null, sols: [['asis', 1, 1, 'aprobada']], esperado: { asis: 'aprobado', tobe: null } },
      { caso: 'retirada', asis: 1, tobe: null, sols: [['asis', 1, 1, 'retirada']], esperado: { asis: 'borrador', tobe: null } },
      { caso: 'manda la ronda más alta', asis: 1, tobe: null, sols: [['asis', 1, 2, 'revision'], ['asis', 1, 1, 'cambios']], esperado: { asis: 'revision', tobe: null } },
      { caso: 'ronda más alta retirada', asis: 1, tobe: null, sols: [['asis', 1, 1, 'cambios'], ['asis', 1, 2, 'retirada']], esperado: { asis: 'borrador', tobe: null } },
      { caso: 'solo cuenta el número actual', asis: 2, tobe: null, sols: [['asis', 1, 1, 'aprobada']], esperado: { asis: 'borrador', tobe: null } },
      { caso: 'número actual en revisión', asis: 2, tobe: null, sols: [['asis', 1, 1, 'aprobada'], ['asis', 2, 1, 'revision']], esperado: { asis: 'revision', tobe: null } },
      { caso: 'To-Be sin solicitudes', asis: 1, tobe: 1, sols: [], esperado: { asis: 'borrador', tobe: 'borrador' } },
      { caso: 'As-Is y To-Be por separado', asis: 1, tobe: 1, sols: [['asis', 1, 1, 'revision'], ['tobe', 1, 1, 'aprobada']], esperado: { asis: 'revision', tobe: 'aprobado' } },
      { caso: 'To-Be del número actual', asis: 1, tobe: 2, sols: [['tobe', 1, 1, 'aprobada'], ['tobe', 2, 1, 'cambios']], esperado: { asis: 'borrador', tobe: 'cambios' } },
    ]
    const ids: string[] = []
    for (const k of CASOS) {
      const p = await procesoCon(k.asis, k.tobe)
      ids.push(p.id)
      if (!k.sols.length) continue
      const { error } = await adminDb().from('aprobacion_solicitudes').insert(k.sols.map(([version, numero, ronda, estado]) => ({
        proceso_id: p.id, version, numero, ronda, estado, enlace_token: nuevoToken(), con_vobo: false, fotografia: {},
        remitente_nombre: 'C', remitente_correo: 'c@c.co' })))
      expect(error).toBeNull()
    }
    const lista = await P.listarProcesos(db)
    CASOS.forEach((k, i) => {
      const fila = lista.find(f => f.id === ids[i])
      const sols = k.sols.map(([version, numero, ronda, estado]) => ({ version, numero, ronda, estado }))
      const enTs = { asis: estadoVersion(sols, 'asis', k.asis), tobe: k.tobe === null ? null : estadoVersion(sols, 'tobe', k.tobe) }
      expect({ caso: k.caso, asis: fila?.estadoAsis, tobe: fila?.estadoTobe }).toEqual({ caso: k.caso, ...k.esperado })
      expect({ caso: k.caso, ...enTs }).toEqual({ caso: k.caso, ...k.esperado })
      expect(fila).toMatchObject({ numeroAsis: k.asis, numeroTobe: k.tobe, tieneSolicitudes: k.sols.length > 0 })
    })
  })
})

describe('eliminarProceso', () => {
  it('sin solicitudes, lo borra', async () => {
    const id = await P.crearProceso(db, userId, { clientId: await clienteAndrade(db), projectId: null, nombre: 'TEST · Para borrar' })
    registrarProceso(id)
    await P.eliminarProceso(db, id)
    expect(await P.obtenerProceso(db, id)).toBeNull()
  })
  it('con una solicitud, lanza con el mensaje de evidencia y lo conserva', async () => {
    const p = await crearProcesoPrueba()
    await crearSolicitudPrueba(p.id)
    await expect(P.eliminarProceso(db, p.id)).rejects.toThrow('Este proceso ya pasó por aprobación: se conserva como evidencia y no se puede eliminar.')
    expect(await P.obtenerProceso(db, p.id)).not.toBeNull()
  })
})

describe('guardarProceso', () => {
  it('guarda con rev, reconoce el reintento propio y devuelve conflicto real', async () => {
    const p = await crearProcesoPrueba()
    const cargado = await P.obtenerProceso(db, p.id)
    const doc = { ...cargado!.documento, objetivo: 'Nuevo objetivo' }
    const g1 = randomUUID()
    expect(await P.guardarProceso(db, userId, { id: p.id, documento: doc, revEsperada: 0, guardadoId: g1 })).toEqual({ ok: true, rev: 1 })
    // reintento del mismo guardado (se perdió la respuesta)
    expect(await P.guardarProceso(db, userId, { id: p.id, documento: doc, revEsperada: 0, guardadoId: g1 })).toEqual({ ok: true, rev: 1 })
    // otra pestaña con rev viejo
    const r = await P.guardarProceso(db, userId, { id: p.id, documento: { ...doc, objetivo: 'otro' }, revEsperada: 0, guardadoId: randomUUID() })
    expect(r).toMatchObject({ ok: false, motivo: 'conflicto', rev: 1 })
    if (!r.ok && r.motivo === 'conflicto') expect(r.documento.objetivo).toBe('Nuevo objetivo')
  })
  it('reintento propio con un documento MÁS NUEVO: ok con el rev actual, y lo nuevo sale en el siguiente guardado', async () => {
    const p = await crearProcesoPrueba()
    const c = (await P.obtenerProceso(db, p.id))!
    const g1 = randomUUID()
    expect(await guardar(p.id, { ...c.documento, objetivo: 'A' }, 0, g1)).toEqual({ ok: true, rev: 1 })
    // Se perdió la respuesta y, mientras la cola reintentaba, llegaron ediciones: el reintento lleva la
    // copia más reciente con el MISMO id (lib/captura/guardado.ts). g1 ya entró: ok con el rev actual...
    expect(await guardar(p.id, { ...c.documento, objetivo: 'A y B' }, 0, g1)).toEqual({ ok: true, rev: 1 })
    // ...y lo guardado sigue siendo lo de g1: las ediciones siguen pendientes en la cola...
    expect((await filaServidor(p.id)).documento).toMatchObject({ objetivo: 'A' })
    // ...que las manda en su siguiente guardado, con id nuevo y el rev que acaba de recibir.
    expect(await guardar(p.id, { ...c.documento, objetivo: 'A y B' }, 1)).toEqual({ ok: true, rev: 2 })
    expect((await filaServidor(p.id)).documento).toMatchObject({ objetivo: 'A y B' })
  })
  it('las funciones que suben el rev limpian ultimo_guardado: el reintento después de ellas es conflicto', async () => {
    const p = await crearProcesoPrueba()
    /** Guarda un cambio de resumen con g, corre `fn` y comprueba: ultimo_guardado queda null y el
     *  reintento de g responde conflicto con el documento actual. */
    async function tras(fn: (rev: number) => Promise<unknown>, objetivo: string) {
      const c = (await P.obtenerProceso(db, p.id))!
      const g = randomUUID()
      const doc = { ...c.documento, objetivo }
      expect(await guardar(p.id, doc, c.rev, g)).toEqual({ ok: true, rev: c.rev + 1 })
      expect((await filaServidor(p.id)).ultimo_guardado).toBe(g)
      await fn(c.rev + 1)
      expect((await filaServidor(p.id)).ultimo_guardado).toBeNull()
      const r = await guardar(p.id, doc, c.rev, g)
      expect(r).toMatchObject({ ok: false, motivo: 'conflicto', rev: c.rev + 2 })
      return r
    }
    await tras(rev => enviarARevision(p.id, rev), 'Antes de enviar')                             // aprobacion_enviar
    await tras(rev => crearVersion(p.id, 'asis', rev), 'Antes del As-Is v2')                     // versión siguiente
    const r = await tras(async rev =>
      crearVersion(p.id, 'tobe', rev, crearTobe((await P.obtenerProceso(db, p.id))!.documento.versiones.asis)), 'Antes del To-Be')
    if (!r.ok && r.motivo === 'conflicto') expect(r.documento.versiones.tobe).not.toBeNull()       // viaja el documento con To-Be
    await tras(rev => enviarARevision(p.id, rev, 'tobe'), 'Antes de enviar el To-Be')
    await tras(rev => crearVersion(p.id, 'tobe', rev), 'Antes del To-Be v2')                     // versión siguiente del To-Be
    expect(await filaServidor(p.id)).toMatchObject({ numero_asis: 2, numero_tobe: 2 })
  })
  it('dos guardados simultáneos con el mismo rev: entra uno y el otro recibe conflicto con el documento ganador', async () => {
    const p = await crearProcesoPrueba()
    const c = (await P.obtenerProceso(db, p.id))!
    const rs = await Promise.all(['A', 'B'].map(x => guardar(p.id, { ...c.documento, objetivo: 'Desde ' + x }, c.rev)))
    const ok = rs.filter(r => r.ok), no = rs.filter(r => !r.ok)
    expect(ok).toEqual([{ ok: true, rev: c.rev + 1 }])
    expect(no).toHaveLength(1)
    const perdedor = no[0]
    expect(perdedor).toMatchObject({ ok: false, motivo: 'conflicto', rev: c.rev + 1 })
    const ganador = (await filaServidor(p.id)).documento as unknown as ProcesoDoc
    if (!perdedor.ok && perdedor.motivo === 'conflicto') expect(perdedor.documento.objetivo).toBe(ganador.objetivo)
  })
  it('no_existe si el proceso no está', async () => {
    expect(await guardar(randomUUID(), docSemilla(), 0)).toEqual({ ok: false, motivo: 'no_existe' })
  })
  it('no escribe numero_*: descarta número y estado de las versiones del documento', async () => {
    const p = await crearProcesoPrueba()
    const c = (await P.obtenerProceso(db, p.id))!
    const vista = { ...c.documento,
      versiones: { asis: { ...c.documento.versiones.asis, numero: 9, estado: 'aprobado', aprobacion: {}, historial: [] }, tobe: null } }
    expect(await guardar(p.id, vista, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    const f = await filaServidor(p.id)
    expect(f).toMatchObject({ numero_asis: 1, numero_tobe: null })
    const asis = (f.documento as unknown as ProcesoDoc).versiones.asis
    for (const k of ['numero', 'estado', 'aprobacion', 'historial']) expect(asis).not.toHaveProperty(k)
  })
  it('rechaza un documento cuya estructura de versiones no coincide con las columnas', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const conTobe = { ...c.documento, versiones: { ...c.documento.versiones, tobe: c.documento.versiones.asis } }
    expect(await P.guardarProceso(db, userId, { id: p.id, documento: conTobe, revEsperada: c.rev, guardadoId: randomUUID() })).toEqual({ ok: false, motivo: 'estructura' })
  })
  it('responde estructura, sin lanzar ni escribir, si el documento no trae versiones válidas', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const { asis } = c.documento.versiones
    const malos: unknown[] = [undefined, null, 'x', [], { ...c.documento, versiones: undefined }, { ...c.documento, versiones: [] },
      { ...c.documento, versiones: { asis: null, tobe: null } }, { ...c.documento, versiones: { tobe: null } },
      { ...c.documento, versiones: { asis: [], tobe: null } }, { ...c.documento, versiones: { asis, tobe: 'x' } }]
    for (const documento of malos) expect(await guardar(p.id, documento, c.rev)).toEqual({ ok: false, motivo: 'estructura' })
    expect((await filaServidor(p.id)).rev).toBe(c.rev)
  })
  it('sin To-Be, un tobe undefined equivale a null y se guarda como null', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const doc = { ...c.documento, versiones: { asis: c.documento.versiones.asis, tobe: undefined } }
    expect(await guardar(p.id, doc, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    const guardado = (await filaServidor(p.id)).documento as unknown as ProcesoDoc
    expect(guardado.versiones).toHaveProperty('tobe', null)
  })
  it('con To-Be, un tobe ausente o que no es un objeto es estructura (no se borra el To-Be)', async () => {
    const p = await procesoConTobe(); const c = (await P.obtenerProceso(db, p.id))!
    expect(c.numeros.tobe).toBe(1)
    const { asis } = c.documento.versiones
    for (const tobe of [undefined, null, [], 'x', 1]) {
      expect(await guardar(p.id, { ...c.documento, versiones: { asis, tobe } }, c.rev)).toEqual({ ok: false, motivo: 'estructura' })
    }
    const f = await filaServidor(p.id)
    expect(f.rev).toBe(c.rev)
    expect((f.documento as unknown as ProcesoDoc).versiones.tobe).not.toBeNull()
  })
  it('responde caracteres, sin escribir, ante U+0000 o un surrogate sin pareja (jsonb no los admite)', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const nul = String.fromCharCode(0), alto = String.fromCharCode(0xd83d), bajo = String.fromCharCode(0xde00)
    const malos: unknown[] = [{ ...c.documento, objetivo: 'a' + nul + 'b' }, { ...c.documento, objetivo: 'fin' + alto },
      { ...c.documento, alcance: bajo + 'x' }, { ...c.documento, [alto]: 1 }, tocarVersion(c.documento, 'asis')]
    ;(malos[4] as ProcesoDoc).versiones.asis.sinFase.push(bajo + alto)          // al revés tampoco es un par
    for (const documento of malos) expect(await guardar(p.id, documento, c.rev)).toEqual({ ok: false, motivo: 'caracteres' })
    expect((await filaServidor(p.id)).rev).toBe(c.rev)
  })
  it('acepta una barra invertida escrita a mano delante de u0000 y los emojis (pares válidos)', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const barra = String.fromCharCode(92)
    const texto = 'C:' + barra + 'u0000 ' + barra + barra + 'ud800 ' + String.fromCodePoint(0x1f600)
    expect(await guardar(p.id, { ...c.documento, objetivo: texto }, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect((await filaServidor(p.id)).documento).toMatchObject({ objetivo: texto })
  })
})

/** Mutaciones que dejan una versión que el editor no puede pintar (Task 4.6c). El catálogo completo está
 *  en tests/captura/documento.test.ts; aquí, una muestra de cada clase contra la base. */
const VERSIONES_MALAS: [string, (m: Record<string, unknown>) => void][] = [
  ['versión vacía', m => { for (const k of Object.keys(m)) delete m[k] }],
  ['fases no es un array', m => { m.fases = 'x' }],
  ['sin sinFase', m => { delete m.sinFase }],
  ['actividades es un array', m => { m.actividades = [] }],
  ['decisiones null', m => { m.decisiones = null }],
  ['una fase null', m => { (m.fases as unknown[]).push(null) }],
  ['una actividad con eventos que no son un array', m => { Object.values(m.actividades as Record<string, Record<string, unknown>>)[0].eventos = 5 }],
  ['una salida null', m => { ((m.decisiones as Record<string, unknown>[])[0].salidas as unknown[]).push(null) }],
  ['una clave de fase sin actividad', m => { ((m.fases as Record<string, unknown>[])[0].actividades as unknown[]).push('k_no_existe') }],
  ['la misma actividad en dos fases', m => {
    const fs = m.fases as { actividades: string[] }[]
    fs[1].actividades.push(fs[0].actividades[0])
  }],
  ['diagrama con notas en texto', m => { m.diagrama = { notas: 'x' } }],
]

describe('guardarProceso: la forma de cada versión (Task 4.6c)', () => {
  it('el caso de la revisión adversarial: { versiones: { asis: {}, tobe: null } } es estructura y no escribe', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    expect(await guardar(p.id, { versiones: { asis: {}, tobe: null } }, c.rev)).toEqual({ ok: false, motivo: 'estructura' })
    const f = await filaServidor(p.id)
    expect(f.rev).toBe(c.rev)
    expect(f.documento).toEqual(p.documento)
  })
  it('una versión que el editor no puede pintar es estructura, en el As-Is y en el To-Be, sin escribir', async () => {
    const p = await procesoConTobe(); const c = (await P.obtenerProceso(db, p.id))!
    for (const v of ['asis', 'tobe'] as const) {
      for (const [nombre, mutar] of VERSIONES_MALAS) {
        const d = structuredClone(c.documento)
        mutar(d.versiones[v] as unknown as Record<string, unknown>)
        expect(await guardar(p.id, d, c.rev), v + ': ' + nombre).toEqual({ ok: false, motivo: 'estructura' })
      }
    }
    const f = await filaServidor(p.id)
    expect(f.rev).toBe(c.rev)
    expect(f.documento).toEqual(p.documento)
  })
  it('la ficha con otro tipo también es estructura (participantes en texto, nombre numérico)', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    for (const malo of [{ ...c.documento, participantes: 'x' }, { ...c.documento, nombre: 5 }, { ...c.documento, inicio: null }]) {
      expect(await guardar(p.id, malo, c.rev)).toEqual({ ok: false, motivo: 'estructura' })
    }
    expect((await filaServidor(p.id)).rev).toBe(c.rev)
  })
  it('lo que crea el editor se guarda tal cual: actividades, fases, eventos, formatos, decisiones', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const d = structuredClone(c.documento)
    const m = d.versiones.asis
    const f = M.nuevaFase(m, 'Fase nueva')
    const [k] = M.agregarActividades(m, f.id, ['Revisar'])
    m.actividades[k].eventos.push(M.nuevoEvento('limite'), M.nuevoEvento('mensaje', 'antes'))
    m.actividades[k].formatos.push(M.nuevoFormato({ nombre: 'Acta' }))
    m.actividades[k].ciclo = { tipo: 'porCada', condicion: 'cuenta', paralelo: false }
    m.decisiones.push(M.nuevaDecision({ origen: k }))
    expect(await guardar(p.id, d, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect((await filaServidor(p.id)).documento).toEqual(d)
  })
  it('lo que falta no es estructura: se guarda completo (datos anteriores a un campo)', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const d = structuredClone(c.documento) as unknown as { versiones: { asis: Record<string, unknown> } }
    delete d.versiones.asis.diagrama
    const a = d.versiones.asis.actividades as Record<string, Record<string, unknown>>
    delete a.a_descargar.relato; delete a.a_descargar.ciclo; delete a.a_descargar.eventos
    expect(await guardar(p.id, d, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    const guardado = (await filaServidor(p.id)).documento as unknown as ProcesoDoc
    expect(guardado.versiones.asis.diagrama).toEqual({})
    expect(guardado.versiones.asis.actividades.a_descargar).toMatchObject({ relato: null, ciclo: null, eventos: [] })
  })
})

describe('guardarProceso: versiones bloqueadas', () => {
  it('rechaza cambios a una versión en revisión, pero deja editar el resumen', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.estados.asis).toBe('revision')
    const tocaVersion = structuredClone(c.documento); tocaVersion.versiones.asis.sinFase = []
    expect(await P.guardarProceso(db, userId, { id: p.id, documento: tocaVersion, revEsperada: c.rev, guardadoId: randomUUID() })).toEqual({ ok: false, motivo: 'bloqueada', version: 'asis' })
    const tocaResumen = { ...c.documento, alcance: 'Otro alcance' }
    expect((await P.guardarProceso(db, userId, { id: p.id, documento: tocaResumen, revEsperada: c.rev, guardadoId: randomUUID() })).ok).toBe(true)
  })
  it('aprobado también bloquea (y el resumen sigue editable)', async () => {
    const p = await crearProcesoPrueba()
    await responder(await enviarARevision(p.id, 0), 'aprobado')
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.estados.asis).toBe('aprobado')
    expect(await guardar(p.id, tocarVersion(c.documento, 'asis'), c.rev)).toEqual(bloqueadaEn('asis'))
    expect(await guardar(p.id, { ...c.documento, alcance: 'Otro alcance' }, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
  })
  it('tras «cambios» la versión se edita con el mismo rev (registrar no sube el rev)', async () => {
    const p = await crearProcesoPrueba()
    await responder(await enviarARevision(p.id, 0), 'cambios')
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c).toMatchObject({ rev: 1, estados: { asis: 'cambios' } })
    expect(await guardar(p.id, tocarVersion(c.documento, 'asis'), 1)).toEqual({ ok: true, rev: 2 })
  })
  it('tras retirar la versión se edita con el mismo rev (retirar no sube el rev)', async () => {
    const p = await crearProcesoPrueba()
    await retirar(await enviarARevision(p.id, 0))
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c).toMatchObject({ rev: 1, estados: { asis: 'borrador' } })
    expect(await guardar(p.id, tocarVersion(c.documento, 'asis'), 1)).toEqual({ ok: true, rev: 2 })
  })
  it('To-Be en revisión: bloquea el To-Be y deja editar el As-Is', async () => {
    const p = await procesoConTobe()
    await enviarARevision(p.id, 0, 'tobe')
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.estados).toEqual({ asis: 'borrador', tobe: 'revision' })
    expect(await guardar(p.id, tocarVersion(c.documento, 'tobe'), c.rev)).toEqual(bloqueadaEn('tobe'))
    expect(await guardar(p.id, tocarVersion(c.documento, 'asis'), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
  })
  it('juzga la versión bloqueada tal como se guardaría (JSON), no como llega', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const c = (await P.obtenerProceso(db, p.id))!
    const toca = structuredClone(c.documento)
    // `[undefined]` y `[]` dan el mismo JSON canónico, pero JSON.stringify lo manda como `[null]`, y un
    // evento null no es un evento: estructura (antes de la 4.6c llegaba a la guardia y era 'bloqueada').
    ;(toca.versiones.asis.actividades.a_descargar.eventos as unknown[]).push(undefined)
    expect(await guardar(p.id, toca, c.rev)).toEqual({ ok: false, motivo: 'estructura' })
    expect((await filaServidor(p.id)).rev).toBe(c.rev)
  })
  it('compara contra la versión GUARDADA sin número ni estado (documentos guardados con ellos)', async () => {
    const doc = docSemilla(); doc.nombre = 'TEST · ' + doc.nombre
    const conInfo = { ...doc, versiones: { asis: { ...doc.versiones.asis, numero: 1, estado: 'borrador' }, tobe: null } }
    const p = await crearProcesoPrueba(adminDb(), { documento: conInfo as never })
    await enviarARevision(p.id, 0)
    const c = (await P.obtenerProceso(db, p.id))!
    // Lista blanca (spec §5.3): al cargar, número y estado guardados dentro de la versión no salen.
    expect(c.documento.versiones.asis).not.toHaveProperty('numero')
    // El editor quita número y estado antes de guardar (sinInfoDeVersiones): la versión no cambió.
    expect(await guardar(p.id, { ...doc, alcance: 'Otro alcance' }, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
  })
  it('en una versión bloqueada, el número y el estado que inyecta el editor no cuentan como cambio', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const c = (await P.obtenerProceso(db, p.id))!
    const vista = { ...c.documento, alcance: 'Otro alcance',
      versiones: { asis: { ...c.documento.versiones.asis, numero: c.numeros.asis, estado: c.estados.asis }, tobe: null } }
    expect(await guardar(p.id, vista, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
  })
})

/** Escribe el documento directo en la base, como un PATCH de un miembro a PostgREST: sin pasar por la
 *  acción y sin subir el rev (salvo que se pida). */
async function escribirCrudo(id: string, documento: unknown, extra: { rev?: number } = {}) {
  const { error } = await adminDb().from('procesos').update({ documento: documento as never, ...extra }).eq('id', id)
  if (error) throw error
}
/** Lo que el editor calcula al abrir cada versión (editor.tsx): si lanza, «No pudimos cargar esta pantalla». */
function abrirEnEditor(c: P.ProcesoCargado) {
  const vista = M.conInfoDeVersiones(c.documento, infoDeCargado(c))
  for (const m of [vista.versiones.asis, vista.versiones.tobe]) {
    if (!m) continue
    const seq = M.secuencia(m)
    m.decisiones.forEach(d => revisarDecision(d, seq))
    revisarDiagrama(vista, m, generarBPMN(vista, m))
    narrarProceso(vista, m, { anexos: anexosDe(m) })
  }
  return vista
}
/** Un As-Is que el editor no puede pintar: lo que deja un bug del cliente o un PATCH a mano. */
function asisRoto(doc: ProcesoDoc) {
  const a = structuredClone(doc.versiones.asis) as unknown as Record<string, unknown>
  a.fases = [{ id: 'f_x', nombre: 'Rota', actividades: ['a_descargar', 'k_no_existe', 'a_descargar'] }, null]
  a.sinFase = 'x'
  const acts = a.actividades as Record<string, unknown>
  ;(acts.a_cargar as Record<string, unknown>).eventos = 5
  acts.a_cuadre = null
  a.decisiones = [{ clave: 'd_rota', salidas: null }]
  a.diagrama = { notas: 'x' }
  return a
}

describe('obtenerProceso: un documento malo ya guardado se abre (Task 4.6c)', () => {
  it('el PATCH de la revisión ({ versiones: { asis: {}, tobe: null } }) se abre vacío y se puede guardar', async () => {
    const p = await crearProcesoPrueba()
    await escribirCrudo(p.id, { versiones: { asis: {}, tobe: null } })
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.documento.versiones.asis).toEqual(M.nuevoModelo())
    expect(() => abrirEnEditor(c)).not.toThrow()
    // El editor guarda lo que cargó (sin número ni estado): no es estructura.
    const vista = abrirEnEditor(c)
    vista.nombre = 'TEST · Reparado'
    expect(await guardar(p.id, M.sinInfoDeVersiones(vista), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect((await filaServidor(p.id)).documento).toMatchObject({ nombre: 'TEST · Reparado', versiones: { asis: M.nuevoModelo(), tobe: null } })
  })
  it('con basura en el As-Is: lo que tiene otro tipo se descarta, lo que vale se conserva, y se guarda limpio', async () => {
    const p = await crearProcesoPrueba()
    const doc = p.documento as unknown as ProcesoDoc
    await escribirCrudo(p.id, { ...doc, participantes: 'x', versiones: { asis: asisRoto(doc), tobe: null } })
    const c = (await P.obtenerProceso(db, p.id))!
    const m = c.documento.versiones.asis
    expect(m.fases).toEqual([expect.objectContaining({ id: 'f_x', actividades: ['a_descargar'] })])
    expect(m.sinFase).toEqual([])
    expect(m.actividades.a_cargar.eventos).toEqual([])
    expect(m.actividades).not.toHaveProperty('a_cuadre')
    expect(m.actividades.a_investigar).toEqual(doc.versiones.asis.actividades.a_investigar)
    expect(m.decisiones).toEqual([expect.objectContaining({ clave: 'd_rota', salidas: [] })])
    expect(c.documento.participantes).toEqual([])
    expect(() => abrirEnEditor(c)).not.toThrow()
    expect(await guardar(p.id, M.sinInfoDeVersiones(abrirEnEditor(c)), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect((await filaServidor(p.id)).documento).toEqual(c.documento)
  })
  it('el To-Be lo deciden las columnas: con numero_tobe y el To-Be roto, abre uno vacío que se puede guardar', async () => {
    const p = await procesoConTobe()
    const doc = p.documento as unknown as ProcesoDoc
    for (const tobe of [null, 'x', {}]) {
      await escribirCrudo(p.id, { ...doc, versiones: { asis: doc.versiones.asis, tobe } })
      const c = (await P.obtenerProceso(db, p.id))!
      expect(c.documento.versiones.tobe).toEqual(M.nuevoModelo())
      expect(c.numeros.tobe).toBe(1)
      expect(() => abrirEnEditor(c)).not.toThrow()
      const r = await guardar(p.id, M.sinInfoDeVersiones(abrirEnEditor(c)), c.rev)
      expect(r, JSON.stringify(tobe)).toEqual({ ok: true, rev: c.rev + 1 })
    }
  })
  it('sin numero_tobe, un To-Be en el documento no se abre (y guardar lo que se cargó no es estructura)', async () => {
    const p = await crearProcesoPrueba()
    const doc = p.documento as unknown as ProcesoDoc
    await escribirCrudo(p.id, { ...doc, versiones: { asis: doc.versiones.asis, tobe: crearTobe(doc.versiones.asis) } })
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.documento.versiones.tobe).toBeNull()
    expect(await guardar(p.id, M.sinInfoDeVersiones(abrirEnEditor(c)), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
  })
  it('el conflicto trae el documento leído igual (el editor lo pinta sin recargar)', async () => {
    const p = await crearProcesoPrueba()
    const c = (await P.obtenerProceso(db, p.id))!
    await escribirCrudo(p.id, { versiones: { asis: { fases: 'x' }, tobe: null } }, { rev: c.rev + 1 })
    const r = await guardar(p.id, c.documento, c.rev)
    expect(r).toMatchObject({ ok: false, motivo: 'conflicto', rev: c.rev + 1 })
    if (r.ok || r.motivo !== 'conflicto') return
    expect(r.documento.versiones.asis).toEqual(M.nuevoModelo())
    expect(() => abrirEnEditor({ ...c, documento: r.documento, rev: r.rev })).not.toThrow()
  })
})

describe('guardarProceso: versión bloqueada con basura guardada (Task 4.6c)', () => {
  /** Proceso con el As-Is en revisión y, DESPUÉS del envío, otro As-Is escrito a mano. */
  async function enRevisionCon(asis: (doc: ProcesoDoc) => unknown) {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const doc = p.documento as unknown as ProcesoDoc
    const roto = { ...doc, versiones: { asis: asis(doc), tobe: null } }
    await escribirCrudo(p.id, roto)
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.estados.asis).toBe('revision')
    return { p, c, roto }
  }
  it('lo cargado no es un cambio: se edita la ficha y la versión guardada queda tal cual, basura incluida', async () => {
    const { p, c, roto } = await enRevisionCon(asisRoto)
    const vista = abrirEnEditor(c)
    vista.alcance = 'Otro alcance'
    expect(await guardar(p.id, M.sinInfoDeVersiones(vista), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    const f = await filaServidor(p.id)
    expect(f.documento).toMatchObject({ alcance: 'Otro alcance' })
    // Una versión bloqueada no se reescribe, ni siquiera para limpiarla.
    expect((f.documento as unknown as ProcesoDoc).versiones.asis).toEqual(roto.versiones.asis)
  })
  it('un cambio de verdad en esa versión sigue siendo bloqueada', async () => {
    const { p, c } = await enRevisionCon(asisRoto)
    const vista = abrirEnEditor(c)
    M.agregarActividades(vista.versiones.asis, null, ['Colada'])
    expect(await guardar(p.id, M.sinInfoDeVersiones(vista), c.rev)).toEqual(bloqueadaEn('asis'))
    const otra = M.sinInfoDeVersiones(abrirEnEditor(c))
    otra.versiones.asis.fases[0].nombre = 'Renombrada'
    expect(await guardar(p.id, otra, c.rev)).toEqual(bloqueadaEn('asis'))
    expect((await filaServidor(p.id)).rev).toBe(c.rev)
  })
  it('datos guardados antes de un campo (faltan diagrama, relato y ciclo): tampoco es un cambio', async () => {
    const { p, c, roto } = await enRevisionCon(doc => {
      const a = structuredClone(doc.versiones.asis) as unknown as Record<string, unknown>
      delete a.diagrama
      for (const x of Object.values(a.actividades as Record<string, Record<string, unknown>>)) { delete x.relato; delete x.ciclo }
      return a
    })
    expect(c.documento.versiones.asis.diagrama).toEqual({})
    const vista = abrirEnEditor(c)
    vista.objetivo = 'Otro objetivo'
    expect(await guardar(p.id, M.sinInfoDeVersiones(vista), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect(((await filaServidor(p.id)).documento as unknown as ProcesoDoc).versiones.asis).toEqual(roto.versiones.asis)
  })
  it('el To-Be en revisión con el documento sin To-Be: se abre vacío, la ficha se guarda y nada se reescribe', async () => {
    const p = await procesoConTobe()
    await enviarARevision(p.id, 0, 'tobe')
    const doc = p.documento as unknown as ProcesoDoc
    await escribirCrudo(p.id, { ...doc, versiones: { asis: doc.versiones.asis, tobe: null } })
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.estados.tobe).toBe('revision')
    expect(c.documento.versiones.tobe).toEqual(M.nuevoModelo())
    const vista = abrirEnEditor(c)
    vista.alcance = 'Otro alcance'
    expect(await guardar(p.id, M.sinInfoDeVersiones(vista), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect(((await filaServidor(p.id)).documento as unknown as ProcesoDoc).versiones.tobe).toBeNull()
  })
})

/** Lo que hace el decodificador de React con los argumentos de una acción: borra las claves `__proto__`. */
const comoLlegaALaAccion = <T>(x: T): T => JSON.parse(JSON.stringify(x), (k, v) => (k === '__proto__' ? undefined : v))
/** El As-Is guardado, tal cual (jsonb lo devuelve con las claves ordenadas a su manera: se compara parseado). */
async function asisGuardado(id: string) {
  const { data, error } = await adminDb().from('procesos').select('documento').eq('id', id).single()
  if (error) throw error
  return (data.documento as unknown as { versiones: { asis: unknown } }).versiones.asis
}

describe('documentos hostiles contra la base (revisión adversarial de la 4.6c)', () => {
  it('C1 · tareaBpmn "constructor" por la acción es estructura; guardado a mano, el proceso se abre sin él', async () => {
    const p = await crearProcesoPrueba(); const c = (await P.obtenerProceso(db, p.id))!
    const malo = structuredClone(c.documento) as unknown as { versiones: { asis: { actividades: Record<string, Record<string, unknown>> } } }
    malo.versiones.asis.actividades.a_cuadre.tareaBpmn = 'constructor'
    expect(await guardar(p.id, malo, c.rev)).toEqual({ ok: false, motivo: 'estructura' })
    await escribirCrudo(p.id, malo)
    const d = (await P.obtenerProceso(db, p.id))!
    expect(d.documento.versiones.asis.actividades.a_cuadre).not.toHaveProperty('tareaBpmn')
    expect(() => abrirEnEditor(d)).not.toThrow()
  })
  it('C3 · 2500 niveles de anidamiento guardados a mano: lo cargado no los trae y se serializa', async () => {
    const p = await crearProcesoPrueba()
    let hondo: unknown = 'fondo'
    for (let i = 0; i < 2500; i++) hondo = { a: hondo }
    const doc = p.documento as unknown as ProcesoDoc
    await escribirCrudo(p.id, { ...doc, versiones: { asis: { ...doc.versiones.asis, basura: hondo }, tobe: null } })
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.documento.versiones.asis).not.toHaveProperty('basura')
    expect(JSON.stringify(c.documento).length).toBeLessThan(JSON.stringify(doc).length + 500)
  })
  it('I1 · __proto__ propio en una versión en revisión: se guarda la ficha (lo que llega viene sin __proto__) y la versión no cambia', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const doc = p.documento as unknown as ProcesoDoc
    const crudo = JSON.parse(JSON.stringify(doc).replace('"versiones":{"asis":{', '"versiones":{"asis":{"__proto__":1,'))
    await escribirCrudo(p.id, crudo)
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.estados.asis).toBe('revision')
    const vista = abrirEnEditor(c)
    vista.alcance = 'Otro alcance'
    expect(await guardar(p.id, comoLlegaALaAccion(M.sinInfoDeVersiones(vista)), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect(await asisGuardado(p.id)).toEqual(crudo.versiones.asis)
  })
  it('I2 · versión en revisión con basura en formas: guardar la ficha la deja byte a byte igual', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const doc = p.documento as unknown as ProcesoDoc
    const asis = { ...doc.versiones.asis, diagrama: { formas: { Act_a_descargar: { dx: 'texto', dy: 10 }, Act_a_cargar: { dw: 1e9, zz: 1 } },
      notas: [{ id: 'N', w: 'ancho', h: 1e9, extra: true }] } }
    await escribirCrudo(p.id, { ...doc, versiones: { asis, tobe: null } })
    const antes = await asisGuardado(p.id)
    const c = (await P.obtenerProceso(db, p.id))!
    const vista = abrirEnEditor(c)
    vista.alcance = 'Otro alcance'
    expect(await guardar(p.id, M.sinInfoDeVersiones(vista), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
    expect(JSON.stringify(await asisGuardado(p.id))).toBe(JSON.stringify(antes))
    expect(antes).toEqual(asis)
  })
  it('I3 · un texto de 5 MB guardado a mano: se abre sin él y lo cargado se vuelve a guardar; por la acción es estructura', async () => {
    const p = await crearProcesoPrueba(); const c0 = (await P.obtenerProceso(db, p.id))!
    const enorme = 'x'.repeat(5 * 1024 * 1024)
    expect(await guardar(p.id, { ...c0.documento, objetivo: 'x'.repeat(50_001) }, c0.rev)).toEqual({ ok: false, motivo: 'estructura' })
    await escribirCrudo(p.id, { ...c0.documento, objetivo: enorme })
    const c = (await P.obtenerProceso(db, p.id))!
    expect(c.documento.objetivo).toBe('')
    // El cuerpo de una acción tiene tope de 4 MB (next.config.ts): lo cargado cabe.
    expect(JSON.stringify(c.documento).length).toBeLessThan(4 * 1024 * 1024)
    expect(await guardar(p.id, M.sinInfoDeVersiones(abrirEnEditor(c)), c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
  })
})

/** Cliente que, justo después de la PRIMERA consulta a aprobacion_solicitudes (la comprobación de
 *  envíos de cambiarPrefijo), ejecuta `entreMedias`: un envío que entra entre esa comprobación y el
 *  UPDATE. Reproduce el orden `.select(...).eq(...)` que usa cambiarPrefijo. */
function conEnvioEntreMedias(real: DB, entreMedias: () => Promise<unknown>): DB {
  let hecho = false
  const from = (tabla: string) => {
    if (tabla !== 'aprobacion_solicitudes' || hecho) return real.from(tabla as 'procesos')
    hecho = true
    return { select: (columnas: string, opciones: { count: 'exact'; head: true }) => ({
      eq: (columna: 'proceso_id', valor: string) => real.from('aprobacion_solicitudes').select(columnas, opciones).eq(columna, valor)
        .then(async r => { await entreMedias(); return r }) }) }
  }
  return new Proxy(real, { get: (t, k, r) => (k === 'from' ? from : Reflect.get(t, k, r)) })
}

describe('vínculos y prefijo', () => {
  it('cambiarVinculos exige que el A3 sea del cliente', async () => {
    const p = await crearProcesoPrueba()
    const { data: a3 } = await db.from('projects').select('id, client_id').eq('code', 'A3-014').single()
    await P.cambiarVinculos(db, p.id, { clientId: a3!.client_id!, projectId: a3!.id })
    expect((await P.listarProcesos(db)).find(f => f.id === p.id)).toMatchObject({ a3: 'A3-014' })
    const { data: otro } = await db.from('projects').select('id, client_id').neq('client_id', a3!.client_id!).limit(1).single()
    await expect(P.cambiarVinculos(db, p.id, { clientId: a3!.client_id!, projectId: otro!.id })).rejects.toThrow(/cliente/)
  })
  it('un projectId ausente desvincula el A3: no deja el de otro cliente sin validar', async () => {
    const p = await crearProcesoPrueba()
    const { data: a3 } = await db.from('projects').select('id, client_id').eq('code', 'A3-014').single()
    await P.cambiarVinculos(db, p.id, { clientId: a3!.client_id!, projectId: a3!.id })
    const { data: otro } = await db.from('clients').select('id').neq('id', a3!.client_id!).order('id').limit(1).single()
    await P.cambiarVinculos(db, p.id, { clientId: otro!.id, projectId: undefined as unknown as null })
    expect(await P.obtenerProceso(db, p.id)).toMatchObject({ clientId: otro!.id, projectId: null })
  })
  it('cambiarPrefijo valida el formato, sube el rev y lo devuelve', async () => {
    const p = await crearProcesoPrueba()
    await expect(P.cambiarPrefijo(db, p.id, 'c-b', 0)).rejects.toThrow(/2 a 4/)
    expect(await P.cambiarPrefijo(db, p.id, 'cbx', 0)).toEqual({ ok: true, rev: 1 })
    expect(await P.obtenerProceso(db, p.id)).toMatchObject({ prefijo: 'CBX', rev: 1 })
  })
  it('cambiarPrefijo con un rev viejo y sin envíos: conflicto con el rev actual, sin cambiar nada', async () => {
    const p = await crearProcesoPrueba()
    const c = (await P.obtenerProceso(db, p.id))!
    expect(await guardar(p.id, { ...c.documento, objetivo: 'Otra pestaña' }, 0)).toEqual({ ok: true, rev: 1 })
    expect(await P.cambiarPrefijo(db, p.id, 'ZZZ', 0)).toEqual({ ok: false, motivo: 'conflicto', rev: 1 })
    expect(await filaServidor(p.id)).toMatchObject({ prefijo: 'CBM', rev: 1 })
  })
  it('enviar antes → cambiarPrefijo se niega (también con el rev vigente)', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    await expect(P.cambiarPrefijo(db, p.id, 'ZZZ', 1)).rejects.toThrow(/envío/)
    expect(await filaServidor(p.id)).toMatchObject({ prefijo: 'CBM', rev: 1 })
  })
  it('una solicitud retirada también cuenta como envío', async () => {
    const p = await crearProcesoPrueba()
    const { error } = await adminDb().from('aprobacion_solicitudes').insert({ proceso_id: p.id, version: 'asis', numero: 1, ronda: 1, enlace_token: nuevoToken(), estado: 'retirada', con_vobo: false, fotografia: {}, remitente_nombre: 'C', remitente_correo: 'c@c.co' })
    expect(error).toBeNull()
    await expect(P.cambiarPrefijo(db, p.id, 'ZZZ', 0)).rejects.toThrow(/envío/)
  })
  it('cambio antes → el envío con el rev viejo responde rev (los códigos no salen con el prefijo viejo)', async () => {
    const p = await crearProcesoPrueba()
    expect(await P.cambiarPrefijo(db, p.id, 'ABC', 0)).toEqual({ ok: true, rev: 1 })
    const { data, error } = await adminDb().rpc('aprobacion_enviar', argsEnviar(p.id, 0))
    expect(error).toBeNull()
    expect(data).toEqual({ error: 'rev', rev: 1 })
  })
  it('un envío entre la comprobación y el UPDATE: se niega por el envío, no cambia el prefijo', async () => {
    const p = await crearProcesoPrueba()
    const conCarrera = conEnvioEntreMedias(db, () => enviarARevision(p.id, 0))
    await expect(P.cambiarPrefijo(conCarrera, p.id, 'ZZZ', 0)).rejects.toThrow(/envío/)
    expect(await filaServidor(p.id)).toMatchObject({ prefijo: 'CBM', rev: 1 })
  })
  it('cambiarVinculos y cambiarPrefijo avisan si el proceso no existe (no son un no-op silencioso)', async () => {
    const nadie = randomUUID()
    await expect(P.cambiarVinculos(db, nadie, { clientId: await clienteAndrade(db), projectId: null })).rejects.toThrow(/no existe/)
    await expect(P.cambiarPrefijo(db, nadie, 'ABC', 0)).rejects.toThrow(/no existe/)
  })
})
