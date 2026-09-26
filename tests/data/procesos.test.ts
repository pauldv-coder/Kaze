import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { adminDb, sesionDe, crearProcesoPrueba, crearSolicitudPrueba, limpiarProcesos, registrarProceso, clienteAndrade, docSemilla, type DB } from './_captura'
import * as P from '@/lib/data/procesos'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { crearTobe } from '@/lib/captura/modelo'
import type { ProcesoDoc } from '@/lib/captura/tipos'

let db: DB, userId: string
beforeAll(async () => { ({ db, userId } = await sesionDe('carmen@cota.test')) })
afterAll(() => limpiarProcesos())

/** Pone el As-Is en revisión como lo haría el servidor. La llamada pasa TODAS las validaciones de
 *  aprobacion_enviar (código y codigo_hash coherentes, nombre no vacío, token de 32, etc.). */
async function enviarARevision(procesoId: string, rev: number) {
  const codigo = 'CBM-03-R4TN'
  const { data, error } = await adminDb().rpc('aprobacion_enviar', { p_proceso: procesoId, p_version: 'asis', p_rev: rev,
    p_con_vobo: false, p_token: nuevoToken(), p_fotografia: {}, p_svg: null as never, p_remitente_nombre: 'Carmen Vidal',
    p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: [{ etapa: 'final', orden: 1, contacto_num: 3, nombre: 'Rosa', cargo: '', area: '', correo: '', codigo, codigo_hash: hashCodigo(codigo) }] as never })
  if (error) throw error
  expect(data).toMatchObject({ solicitud: expect.any(String), rev: rev + 1 })
}
const guardar = (id: string, documento: unknown, revEsperada: number, guardadoId = randomUUID()) =>
  P.guardarProceso(db, userId, { id, documento: documento as ProcesoDoc, revEsperada, guardadoId })
const filaServidor = async (id: string) =>
  (await adminDb().from('procesos').select('rev, numero_asis, numero_tobe, documento').eq('id', id).single()).data!
/** Proceso de prueba con To-Be (numero_tobe = 1), escrito como el servidor. */
async function procesoConTobe() {
  const doc = docSemilla(); doc.nombre = 'TEST · ' + doc.nombre
  doc.versiones.tobe = crearTobe(doc.versiones.asis)
  return crearProcesoPrueba(adminDb(), { numero_tobe: 1, documento: doc as never })
}

describe('crear y listar', () => {
  it('crearProceso fija el prefijo y listarProcesos trae la fila con estados derivados', async () => {
    const id = await P.crearProceso(db, userId, { clientId: await clienteAndrade(db), projectId: null, nombre: 'TEST · Radicación de facturas' })
    registrarProceso(id)                       // se limpia aunque falle un expect de abajo
    const fila = (await P.listarProcesos(db)).find(f => f.id === id)
    expect(fila).toMatchObject({ nombre: 'TEST · Radicación de facturas', prefijo: 'TRF', cliente: 'Despacho Andrade & Vega',
      estadoAsis: 'borrador', estadoTobe: null, numeroAsis: 1, numeroTobe: null, tieneSolicitudes: false })
  })
  it('listarProcesos marca tieneSolicitudes y deriva el estado de la solicitud', async () => {
    const p = await crearProcesoPrueba()
    await crearSolicitudPrueba(p.id)
    const fila = (await P.listarProcesos(db)).find(f => f.id === p.id)
    expect(fila).toMatchObject({ tieneSolicitudes: true, estadoAsis: 'revision' })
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
  it('no toma por reintento propio un guardado cuyo documento cambió después (crear el To-Be)', async () => {
    const p = await crearProcesoPrueba()
    const c = (await P.obtenerProceso(db, p.id))!
    const doc = { ...c.documento, objetivo: 'Antes del To-Be' }
    const g = randomUUID()
    expect(await guardar(p.id, doc, 0, g)).toEqual({ ok: true, rev: 1 })
    // crear_version_siguiente escribe versiones.tobe y sube el rev, pero no toca ultimo_guardado.
    const { data, error } = await adminDb().rpc('crear_version_siguiente', { p_proceso: p.id, p_version: 'tobe', p_rev: 1,
      p_tobe: crearTobe(doc.versiones.asis) as never })
    expect(error).toBeNull()
    expect(data).toMatchObject({ numero: 1, rev: 2 })
    // El reintento de g (sin To-Be) no puede darse por bueno con rev 2: el editor creería que su copia es la vigente.
    const r = await guardar(p.id, doc, 0, g)
    expect(r).toMatchObject({ ok: false, motivo: 'conflicto', rev: 2 })
    if (!r.ok && r.motivo === 'conflicto') expect(r.documento.versiones.tobe).not.toBeNull()
  })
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
  it('compara la versión bloqueada tal como se guardaría (JSON), no como llega', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const c = (await P.obtenerProceso(db, p.id))!
    const toca = structuredClone(c.documento)
    // `[undefined]` y `[]` dan el mismo JSON canónico, pero JSON.stringify lo manda como `[null]`.
    ;(toca.versiones.asis.actividades.a_descargar.eventos as unknown[]).push(undefined)
    expect(await guardar(p.id, toca, c.rev)).toEqual({ ok: false, motivo: 'bloqueada', version: 'asis' })
    expect((await filaServidor(p.id)).rev).toBe(c.rev)
  })
  it('en una versión bloqueada, el número y el estado que inyecta el editor no cuentan como cambio', async () => {
    const p = await crearProcesoPrueba()
    await enviarARevision(p.id, 0)
    const c = (await P.obtenerProceso(db, p.id))!
    const vista = { ...c.documento, alcance: 'Otro alcance',
      versiones: { asis: { ...c.documento.versiones.asis, numero: c.numeros.asis, estado: c.estados.asis }, tobe: null } }
    expect(await guardar(p.id, vista, c.rev)).toEqual({ ok: true, rev: c.rev + 1 })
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
})

describe('vínculos y prefijo', () => {
  it('cambiarVinculos exige que el A3 sea del cliente', async () => {
    const p = await crearProcesoPrueba()
    const { data: a3 } = await db.from('projects').select('id, client_id').eq('code', 'A3-014').single()
    await P.cambiarVinculos(db, p.id, { clientId: a3!.client_id!, projectId: a3!.id })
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
  it('cambiarPrefijo valida formato y se niega si ya hubo un envío', async () => {
    const p = await crearProcesoPrueba()
    await expect(P.cambiarPrefijo(db, p.id, 'c-b')).rejects.toThrow()
    await P.cambiarPrefijo(db, p.id, 'cbx')
    expect((await P.obtenerProceso(db, p.id))!.prefijo).toBe('CBX')
    const { error } = await adminDb().from('aprobacion_solicitudes').insert({ proceso_id: p.id, version: 'asis', numero: 1, ronda: 1, enlace_token: nuevoToken(), estado: 'retirada', con_vobo: false, fotografia: {}, remitente_nombre: 'C', remitente_correo: 'c@c.co' })
    expect(error).toBeNull()
    await expect(P.cambiarPrefijo(db, p.id, 'ZZZ')).rejects.toThrow(/envío/)
  })
  it('cambiarVinculos y cambiarPrefijo avisan si el proceso no existe (no son un no-op silencioso)', async () => {
    const nadie = randomUUID()
    await expect(P.cambiarVinculos(db, nadie, { clientId: await clienteAndrade(db), projectId: null })).rejects.toThrow(/no existe/)
    await expect(P.cambiarPrefijo(db, nadie, 'ABC')).rejects.toThrow(/no existe/)
  })
})
