import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, limpiarProcesos, docSemilla, retener, cronometrar, type DB } from './_captura'
import * as A from '@/lib/data/aprobaciones'
import { obtenerProceso } from '@/lib/data/procesos'
import { seleccionInicial } from '@/lib/captura/aprobacion'
import * as M from '@/lib/captura/modelo'
import { mismoJson } from '@/lib/captura/json'
import { armarFotografia } from '@/lib/captura/fotografia'
import { TOPES, leerDocumento } from '@/lib/captura/documento'
import { procesoHostil } from '../captura/_procesos-grandes'
import { hashCodigo } from '@/lib/aprobar/hash'
import { diaDelNegocio } from '@/lib/data/metrics'
import type { Contacto, ProcesoDoc } from '@/lib/captura/tipos'

const admin = adminDb()
const NINGUNO = '00000000-0000-4000-8000-000000000000'
/** Lo que saveSVG() de bpmn.io podría mandar, con un <script> colado. */
const SVG_SUCIO = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script><rect x="1" y="1" width="8" height="8"/></svg>'
/** Códigos de la semilla (prefijo CBM, VERIF de _captura): vobo Marta y Carlos, final Rosa y Laura. */
const CODIGOS = { marta: 'CBM-01-P3GM', carlos: 'CBM-04-C8WQ', rosa: 'CBM-03-R4TN', laura: 'CBM-05-L5HZ' }

let db: DB, userId: string, ajeno: DB, diego: DB, diegoId: string
beforeAll(async () => {
  ({ db, userId } = await sesionDe('carmen@cota.test'))
  ;({ db: ajeno } = await sesionDe('ajeno@cota.test'))
  ;({ db: diego, userId: diegoId } = await sesionDe('diego@cota.test'))
})
afterAll(() => limpiarProcesos())

/** Día de Bogotá desplazado `n` días desde hoy ('AAAA-MM-DD'). */
const diaBogota = (n: number) => diaDelNegocio(new Date(Date.now() + n * 86_400_000))
/** La selección que prellenaría la pestaña con la RACI de la semilla. */
const seleccion = () => seleccionInicial(docSemilla().participantes, null)
const datosEnvio = (p: { id: string; rev: number }, extra: Partial<A.DatosEnvio> = {}): A.DatosEnvio => ({
  procesoId: p.id, version: 'asis', rev: p.rev, seleccion: seleccion(), svg: SVG_SUCIO, ...extra,
})
/** Proceso de prueba (escrito como el servidor) con la semilla cambiada por `cambiar`. */
function procesoCon(cambiar: (d: ProcesoDoc) => void) {
  const doc = docSemilla(); doc.nombre = 'TEST · ' + doc.nombre
  cambiar(doc)
  return crearProcesoPrueba(admin, { documento: doc as never })
}
const bytesJson = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).byteLength
const enviar = (p: { id: string; rev: number }, extra: Partial<A.DatosEnvio> = {}) => A.enviarARevision(db, admin, datosEnvio(p, extra))
/** Envía y exige que entre: devuelve la solicitud y el rev nuevo. */
async function enviado(p: { id: string; rev: number }, extra: Partial<A.DatosEnvio> = {}) {
  const r = await enviar(p, extra)
  if (!r.ok) throw new Error('el envío no entró: ' + JSON.stringify(r))
  return r
}
const fila = async (id: string) =>
  (await admin.from('procesos').select('rev, numero_asis, numero_tobe, documento').eq('id', id).single()).data!
const solicitud = async (id: string) =>
  (await admin.from('aprobacion_solicitudes').select('*').eq('id', id).single()).data!
const solicitudesDe = async (procesoId: string) =>
  (await admin.from('aprobacion_solicitudes').select('id', { count: 'exact', head: true }).eq('proceso_id', procesoId)).count
const persona = async (sol: string, codigo: string) =>
  (await admin.from('aprobacion_personas').select('*').eq('solicitud_id', sol).eq('codigo_hash', hashCodigo(codigo)).single()).data!
/** Escribe un documento como el servidor, sin tocar el rev (el llamador sigue con el rev que tenía). */
async function guardarComoServidor(id: string, doc: ProcesoDoc) {
  const { error } = await admin.from('procesos').update({ documento: doc as never }).eq('id', id)
  if (error) throw error
}
/** Respuesta por el enlace (como la página pública), sin pasar por la capa del miembro. */
async function responder(sol: string, codigo: string, decision: 'aprobado' | 'cambios', comentario: string | null = null) {
  const per = await persona(sol, codigo)
  const { data, error } = await admin.rpc('aprobacion_registrar', { p_solicitud: sol, p_persona: per.id, p_decision: decision,
    p_comentario: comentario as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })
  if (error) throw error
  expect(data).toBe('ok')
}
async function aprobarTodo(sol: string) {
  for (const c of [CODIGOS.marta, CODIGOS.carlos, CODIGOS.rosa, CODIGOS.laura]) await responder(sol, c, 'aprobado')
  expect((await solicitud(sol)).estado).toBe('aprobada')
}

describe('enviarARevision con el documento más hostil dentro de los topes (Task 4.6c, spec §5.3)', () => {
  it('re-revisa el diagrama en el servidor en menos de 1,5 s (generarBPMN con presupuesto)', async () => {
    // Con los números de la tabla de TOPES (Task 7.4b: antes, 500 actividades, 500 decisiones de 20 salidas, 2000 eventos).
    const doc = procesoHostil({ actividades: TOPES.actividades, eventosPorActividad: 4, eventosPorVersion: TOPES.eventosPorVersion, decisiones: TOPES.decisiones,
      salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades, actividadesPorFase: 1 })
    doc.nombre = 'TEST · Hostil al tope'
    expect(leerDocumento(doc).descartes).toEqual([])
    const p = await crearProcesoPrueba(admin, { documento: doc as never })
    const t0 = performance.now()
    const r = await enviar(p)
    const ms = performance.now() - t0
    console.log('[tiempo] enviarARevision, hostil al tope: ' + Math.round(ms) + ' ms → ' + JSON.stringify(r).slice(0, 120))
    expect(ms).toBeLessThan(1500)
    expect(await solicitudesDe(p.id)).toBe(r.ok ? 1 : 0)
  }, 60_000)
})

describe('enviarARevision', () => {
  it('crea la solicitud con lo GUARDADO, sube el rev y deja la versión en revisión', async () => {
    const p = await crearProcesoPrueba()
    const r = await enviar(p)
    expect(r).toEqual({ ok: true, solicitudId: expect.any(String), rev: p.rev + 1 })
    if (!r.ok) return
    const s = await solicitud(r.solicitudId)
    expect(s).toMatchObject({ proceso_id: p.id, version: 'asis', numero: 1, ronda: 1, estado: 'revision', con_vobo: true,
      remitente_nombre: 'Carmen Vidal', remitente_correo: 'carmen@cota.test', enviada_por: userId })
    expect(s.enlace_token).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(s.fotografia).toMatchObject({ nombre: p.nombre, version: { id: 'asis', numero: 1 } })
    const { data: pers } = await admin.from('aprobacion_personas').select('etapa, orden, contacto_num, nombre, codigo, codigo_hash, decision')
      .eq('solicitud_id', r.solicitudId).order('etapa', { ascending: false }).order('orden').order('id')
    expect(pers!.map(x => [x.etapa, x.orden, x.codigo, x.decision])).toEqual([
      ['vobo', 1, CODIGOS.marta, 'pendiente'], ['vobo', 2, CODIGOS.carlos, 'pendiente'],
      ['final', 1, CODIGOS.rosa, 'pendiente'], ['final', 2, CODIGOS.laura, 'pendiente'],
    ])
    for (const x of pers!) expect(x.codigo_hash).toBe(hashCodigo(x.codigo))
    const c = (await obtenerProceso(db, p.id))!
    expect(c.rev).toBe(p.rev + 1)
    expect(c.estados.asis).toBe('revision')
  })

  it('el remitente sale de la sesión (perfil y cuenta), no del llamador: con otro miembro queda ese otro', async () => {
    const perfil = async (id: string) => (await admin.from('profiles').select('nombre').eq('id', id).single()).data!.nombre
    const p = await crearProcesoPrueba()
    const r = await A.enviarARevision(diego, admin, datosEnvio(p))
    if (!r.ok) throw new Error(JSON.stringify(r))
    expect(await solicitud(r.solicitudId)).toMatchObject({ enviada_por: diegoId, remitente_nombre: await perfil(diegoId), remitente_correo: 'diego@cota.test' })
    // Un remitente colado en los datos no se usa (el tipo ya no lo admite; en JS podría llegar igual).
    const q = await crearProcesoPrueba()
    const colado = { ...datosEnvio(q), remitente: { id: diegoId, nombre: 'Otro', correo: 'otro@ejemplo.co' } }
    const s = await A.enviarARevision(db, admin, colado)
    if (!s.ok) throw new Error(JSON.stringify(s))
    expect(await solicitud(s.solicitudId)).toMatchObject({ enviada_por: userId, remitente_nombre: await perfil(userId), remitente_correo: 'carmen@cota.test' })
  })

  it('sin sesión o sin perfil → no_existe, sin enviar nada', async () => {
    const p = await crearProcesoPrueba()
    expect(await A.enviarARevision(anonDb(), admin, datosEnvio(p))).toEqual({ ok: false, error: 'no_existe' })
    expect(await A.enviarARevision(ajeno, admin, datosEnvio(p))).toEqual({ ok: false, error: 'no_existe' })
    expect(await solicitudesDe(p.id)).toBe(0)
  })

  it('relee lo guardado: sin actividades bloquea aunque el llamador crea lo contrario', async () => {
    const p = await crearProcesoPrueba()
    const doc = docSemilla(); const m = doc.versiones.asis
    m.actividades = {}; m.sinFase = []; m.decisiones = []; m.fases.forEach(f => { f.actividades = [] })
    await guardarComoServidor(p.id, doc)
    // Sin actividades tampoco hay diagrama: revisarDiagrama da su error y bloquea también.
    expect(await enviar(p)).toEqual({ ok: false, bloqueos: ['sin_actividades', 'errores_diagrama'] })
    expect(await solicitudesDe(p.id)).toBe(0)
    expect((await fila(p.id)).rev).toBe(p.rev)
  })

  it('un diagrama roto guardado bloquea con errores_diagrama (errores calculados en el servidor)', async () => {
    const p = await crearProcesoPrueba()
    const doc = docSemilla(); const m = doc.versiones.asis
    // La misma mutación de tests/captura/validar.test.ts (Tarea 1.6): 9 errores.
    m.decisiones[0].salidas.pop(); m.decisiones[0].pregunta = ''
    m.decisiones.push(M.nuevaDecision({ origen: 'a_registrar', pregunta: '¿Otra?' }))
    m.actividades.a_investigar.eventos.push(Object.assign(M.nuevoEvento('limite'), { n: 2 }))
    m.decisiones[1].salidas = [{ condicion: 'Aprobada', destino: 'a_enviar', porDefecto: true, clase: null }, { condicion: '', destino: 'a_revisar', porDefecto: false, clase: null }]
    await guardarComoServidor(p.id, doc)
    expect(await enviar(p)).toEqual({ ok: false, bloqueos: ['errores_diagrama'] })
    expect(await solicitudesDe(p.id)).toBe(0)
  })

  it('aplica las reglas de la selección: sin aprobador final, visto bueno vacío, persona en dos etapas', async () => {
    const p = await crearProcesoPrueba()
    const sel = seleccion()
    expect(await enviar(p, { seleccion: { ...sel, final: [] } })).toEqual({ ok: false, bloqueos: ['sin_final'] })
    expect(await enviar(p, { seleccion: { ...sel, vobo: [] } })).toEqual({ ok: false, bloqueos: ['vobo_vacio'] })
    expect(await enviar(p, { seleccion: { ...sel, vobo: ['u_rosa'] } })).toEqual({ ok: false, bloqueos: ['repetidos'] })
    expect(await solicitudesDe(p.id)).toBe(0)
  })

  it('una persona que no está en el documento guardado es invalido (y no se descarta en silencio)', async () => {
    const p = await crearProcesoPrueba()
    const sel = seleccion()
    expect(await enviar(p, { seleccion: { ...sel, final: [...sel.final, 'u_borrado'] } })).toEqual({ ok: false, error: 'invalido' })
    // Sin visto bueno, lo que venga en `vobo` no viaja y no se revisa.
    const r = await enviar(p, { seleccion: { conVobo: false, vobo: ['u_borrado'], final: sel.final } })
    expect(r.ok).toBe(true)
    if (r.ok) expect((await solicitud(r.solicitudId)).con_vobo).toBe(false)
  })

  it('un contacto con nombre en blanco viaja como «Sin nombre» (la función rechaza un nombre vacío)', async () => {
    const p = await crearProcesoPrueba()
    const doc = docSemilla(); doc.participantes.find(c => c.id === 'u_rosa')!.nombre = '   '
    await guardarComoServidor(p.id, doc)
    const r = await enviado(p)
    expect((await persona(r.solicitudId, CODIGOS.rosa)).nombre).toBe('Sin nombre')
  })

  it('guarda el SVG saneado; uno que no se puede sanear, o ninguno, es error diagrama y no envía nada', async () => {
    const p = await crearProcesoPrueba()
    const r = await enviado(p)
    const svg = (await solicitud(r.solicitudId)).diagrama_svg!
    expect(svg).not.toMatch(/<script/i)
    expect(svg).toContain('<rect')
    const q = await crearProcesoPrueba()
    expect(await enviar(q, { svg: '<html><script>alert(1)</script></html>' })).toEqual({ ok: false, error: 'diagrama' })
    // Sin SVG no se envía (spec §6.5, revisión de la 7.1): no hay envío sin diagrama.
    expect(await enviar(q, { svg: null })).toEqual({ ok: false, error: 'diagrama' })
    expect(await enviar(q, { svg: '' })).toEqual({ ok: false, error: 'diagrama' })
    expect(await solicitudesDe(q.id)).toBe(0)
    expect((await fila(q.id)).rev).toBe(q.rev)
    // El mismo proceso, con un SVG bueno, entra.
    const s = await enviado(q)
    expect((await solicitud(s.solicitudId)).diagrama_svg).toContain('<rect')
  })

  it('rechaza rev viejo, versión sin número, versión abierta y versión aprobada', async () => {
    const p = await crearProcesoPrueba()
    expect(await enviar(p, { rev: p.rev + 3 })).toEqual({ ok: false, error: 'rev' })
    expect(await enviar(p, { version: 'tobe' })).toEqual({ ok: false, error: 'sin_version' })
    const r = await enviado(p)
    expect(await enviar({ id: p.id, rev: r.rev })).toEqual({ ok: false, error: 'abierta' })
    await aprobarTodo(r.solicitudId)
    expect(await enviar({ id: p.id, rev: r.rev })).toEqual({ ok: false, error: 'aprobada' })
    expect(await solicitudesDe(p.id)).toBe(1)
  })

  it('tras pedir cambios se reenvía en la ronda siguiente', async () => {
    const p = await crearProcesoPrueba()
    const r1 = await enviado(p)
    await responder(r1.solicitudId, CODIGOS.marta, 'cambios', 'Falta el paso de tesorería')
    const r2 = await enviado({ id: p.id, rev: r1.rev })
    expect(await solicitud(r2.solicitudId)).toMatchObject({ ronda: 2, numero: 1, estado: 'revision' })
    expect(r2.rev).toBe(r1.rev + 1)
  })

  it('un proceso que no existe es no_existe', async () => {
    expect(await enviar({ id: NINGUNO, rev: 0 })).toEqual({ ok: false, error: 'no_existe' })
  })
})

describe('enviarARevision: límites de aprobacion_enviar con código propio (en el tope entra, uno más no)', () => {
  it('los límites exportados son los de la migración', () => {
    expect(A.MAX_PERSONAS).toBe(100)
    expect(A.MAX_CAMPO_PERSONA).toEqual({ nombre: 200, cargo: 200, area: 200, correo: 320 })
    expect(A.MAX_FOTOGRAFIA_SQL).toBe(2 * 1024 * 1024)
    expect(A.MAX_FOTOGRAFIA_JSON).toBeLessThan(A.MAX_FOTOGRAFIA_SQL)
  })

  it(`más de MAX_PERSONAS elegidas es el bloqueo demasiadas_personas`, async () => {
    const extra = A.MAX_PERSONAS + 1 - 2                     // la semilla ya trae 2 que aprueban
    const conMuchas = (d: ProcesoDoc) => {
      for (let i = 0; i < extra; i++) {
        d.participantes.push({ id: 'u_p' + i, num: 10 + i, nombre: 'Persona ' + i, rol: '', departamento: '', correo: '', papel: 'aprueba', verif: 'ZZZZ' })
      }
    }
    const finales = (d: ProcesoDoc) => d.participantes.filter(c => c.papel === 'aprueba').map(c => c.id)
    const todos = finales((() => { const d = docSemilla(); conMuchas(d); return d })())
    expect(todos).toHaveLength(A.MAX_PERSONAS + 1)
    const p = await procesoCon(conMuchas)
    expect(await enviar(p, { seleccion: { conVobo: false, vobo: [], final: todos } })).toEqual({ ok: false, bloqueos: ['demasiadas_personas'] })
    expect(await solicitudesDe(p.id)).toBe(0)
    // Se suma a los demás bloqueos (visto bueno vacío).
    expect(await enviar(p, { seleccion: { conVobo: true, vobo: [], final: todos } })).toEqual({ ok: false, bloqueos: ['vobo_vacio', 'demasiadas_personas'] })
    const r = await enviado(p, { seleccion: { conVobo: false, vobo: [], final: todos.slice(0, A.MAX_PERSONAS) } })
    const { count } = await admin.from('aprobacion_personas').select('id', { count: 'exact', head: true }).eq('solicitud_id', r.solicitudId)
    expect(count).toBe(A.MAX_PERSONAS)
  })

  // campo del envío → campo del contacto en el documento, y un valor de `n` caracteres.
  const CAMPOS: [A.CampoPersona, keyof Contacto, (n: number) => string][] = [
    ['nombre', 'nombre', n => 'N'.repeat(n)],
    ['cargo', 'rol', n => 'C'.repeat(n)],
    ['area', 'departamento', n => 'A'.repeat(n)],
    ['correo', 'correo', n => 'r'.repeat(n - '@ejemplo.co'.length) + '@ejemplo.co'],
  ]
  const conRosa = (campo: keyof Contacto, valor: string) =>
    procesoCon(d => { Object.assign(d.participantes.find(c => c.id === 'u_rosa')!, { [campo]: valor }) })

  it.each(CAMPOS)('%s: en el tope entra; uno más es datos_persona con el contacto, el campo y el máximo', async (campo, delContacto, valor) => {
    const max = A.MAX_CAMPO_PERSONA[campo]
    const tope = await conRosa(delContacto, valor(max))
    const r = await enviado(tope)
    expect((await persona(r.solicitudId, CODIGOS.rosa))[campo]).toBe(valor(max))
    const pasado = await conRosa(delContacto, valor(max + 1))
    const contacto = campo === 'nombre' ? 'N'.repeat(60) : 'Rosa Álvarez'
    expect(await enviar(pasado)).toEqual({ ok: false, error: 'datos_persona', contacto, campo, maximo: max })
    expect(await solicitudesDe(pasado.id)).toBe(0)
  })

  it('cuenta caracteres como la base (puntos de código), no unidades UTF-16', async () => {
    const max = A.MAX_CAMPO_PERSONA.nombre
    const r = await enviado(await conRosa('nombre', '😀'.repeat(max)))              // .length = 400
    expect((await persona(r.solicitudId, CODIGOS.rosa)).nombre).toBe('😀'.repeat(max))
    expect(await enviar(await conRosa('nombre', '😀'.repeat(max + 1))))
      .toEqual({ ok: false, error: 'datos_persona', contacto: '😀'.repeat(60), campo: 'nombre', maximo: max })
  })

  it('devuelve la primera persona que falla en el orden del envío (visto bueno primero) y su primer campo', async () => {
    const p = await procesoCon(d => {
      Object.assign(d.participantes.find(c => c.id === 'u_rosa')!, { nombre: 'N'.repeat(201) })       // final
      Object.assign(d.participantes.find(c => c.id === 'u_carlos')!, { departamento: 'A'.repeat(201), correo: 'x'.repeat(321) })  // vobo 2
    })
    expect(await enviar(p)).toEqual({ ok: false, error: 'datos_persona', contacto: 'Carlos Méndez', campo: 'area', maximo: 200 })
    // Sin visto bueno, Carlos no viaja: falla Rosa.
    const sel = seleccion()
    expect(await enviar(p, { seleccion: { ...sel, conVobo: false } }))
      .toEqual({ ok: false, error: 'datos_persona', contacto: 'N'.repeat(60), campo: 'nombre', maximo: 200 })
  })

  it('la fotografía de hasta MAX_FOTOGRAFIA_JSON bytes entra; un byte más es documento_grande', async () => {
    /** Proceso cuya fotografía (armada del documento RELEÍDO, como el servidor) mide el tope + `mas` bytes. */
    const conFotografia = async (mas: number) => {
      const p = await crearProcesoPrueba()
      const doc = (await obtenerProceso(db, p.id))!.documento
      // Repartido en textos de las actividades: un solo campo ya no pasa de 50 000 caracteres (TOPES de
      // lib/captura/documento.ts, Task 4.6c), y al releerlo se descartaría.
      const meta = A.MAX_FOTOGRAFIA_JSON + mas
      const campos = ['descripcion', 'reglas', 'problemas', 'criterio', 'entradas', 'herramientas', 'documentos', 'frecuencia', 'apoyo', 'receptor', 'fuente', 'relato'] as const
      const acts = Object.values(doc.versiones.asis.actividades)
      // Primero los textos vacíos (null), con holgura; después se completa al byte añadiendo a los que ya son texto.
      for (const a of acts) for (const c of campos) {
        const falta = meta - bytesJson(armarFotografia(doc, 'asis', 1))
        if (a[c] === null && falta > 1000) a[c] = 'x'.repeat(Math.min(falta - 1000, TOPES.texto))
      }
      for (const a of acts) for (const c of campos) {
        const v = a[c], falta = meta - bytesJson(armarFotografia(doc, 'asis', 1))
        if (falta > 0 && typeof v === 'string' && v !== 'desconocido' && v !== 'na') a[c] = v + 'x'.repeat(Math.min(falta, TOPES.texto - v.length))
      }
      expect(bytesJson(armarFotografia(doc, 'asis', 1))).toBe(meta)
      await guardarComoServidor(p.id, doc)
      expect(bytesJson(armarFotografia((await obtenerProceso(db, p.id))!.documento, 'asis', 1))).toBe(A.MAX_FOTOGRAFIA_JSON + mas)
      return p
    }
    const tope = await conFotografia(0)
    const r = await enviado(tope)                                  // la función también lo acepta
    expect(bytesJson((await solicitud(r.solicitudId)).fotografia)).toBe(A.MAX_FOTOGRAFIA_JSON)
    const pasado = await conFotografia(1)
    expect(await enviar(pasado)).toEqual({ ok: false, error: 'documento_grande' })
    expect(await solicitudesDe(pasado.id)).toBe(0)
  })
})

describe('leerAprobaciones', () => {
  it('devuelve solicitudes con personas, sin codigo_hash, de la más nueva a la más vieja', async () => {
    const p = await crearProcesoPrueba()
    expect(await A.leerAprobaciones(db, p.id)).toEqual([])
    const r1 = await enviado(p)
    await responder(r1.solicitudId, CODIGOS.marta, 'cambios', 'Falta el paso de tesorería')
    const r2 = await enviado({ id: p.id, rev: r1.rev })
    const v2 = await A.crearVersionSiguiente(db, admin, { procesoId: p.id, version: 'asis', rev: r2.rev })
    if (!v2.ok) throw new Error(JSON.stringify(v2))
    const r3 = await enviado({ id: p.id, rev: v2.rev })

    const sols = await A.leerAprobaciones(db, p.id)
    // Número desc y ronda desc: la v2 (ronda 1) va antes que la v1 ronda 2, aunque su ronda sea menor.
    expect(sols.map(s => [s.id, s.numero, s.ronda, s.estado])).toEqual([
      [r3.solicitudId, 2, 1, 'revision'], [r2.solicitudId, 1, 2, 'retirada'], [r1.solicitudId, 1, 1, 'cambios'],
    ])
    const s1 = sols[2]
    expect(s1).toMatchObject({ version: 'asis', con_vobo: true, remitente_nombre: 'Carmen Vidal', cerrada_at: expect.any(String) })
    expect(s1.enlace_token).toBe((await solicitud(r1.solicitudId)).enlace_token)
    expect(s1.personas.map(x => [x.etapa, x.orden, x.codigo, x.decision])).toEqual([
      ['vobo', 1, CODIGOS.marta, 'cambios'], ['vobo', 2, CODIGOS.carlos, 'pendiente'],
      ['final', 1, CODIGOS.rosa, 'pendiente'], ['final', 2, CODIGOS.laura, 'pendiente'],
    ])
    expect(s1.personas[0]).toMatchObject({ comentario: 'Falta el paso de tesorería', via: 'enlace', respondida_at: expect.any(String) })
    for (const s of sols) for (const x of s.personas) expect(x).not.toHaveProperty('codigo_hash')
    expect(sols.every(s => s.personas.length === 4)).toBe(true)
  })
})

describe('leerFotografiaSolicitud (Task 6.3: la ficha del Word de una versión enviada)', () => {
  it('devuelve la fotografía del envío aunque la ficha cambie después; ajena o inexistente, null', async () => {
    const p = await crearProcesoPrueba()
    const enviada = (await fila(p.id)).documento as unknown as ProcesoDoc
    const r = await enviado(p)
    // La ficha se sigue editando con la versión en revisión (§5.4): la fotografía no cambia.
    await guardarComoServidor(p.id, { ...enviada, objetivo: 'Otro objetivo escrito después de enviar' })
    const f = await A.leerFotografiaSolicitud(db, r.solicitudId)
    expect(f).toEqual(armarFotografia(enviada, 'asis', 1))
    expect(f!.objetivo).toBe(enviada.objetivo)
    // Sin perfil en kaze.profiles no se lee nada (RLS); una solicitud que no existe, tampoco.
    expect(await A.leerFotografiaSolicitud(ajeno, r.solicitudId)).toBeNull()
    expect(await A.leerFotografiaSolicitud(db, NINGUNO)).toBeNull()
  })
})

describe('registrarManual', () => {
  it('registra a mano con via manual, el registrador y el mediodía de Bogotá del día declarado', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    const marta = await persona(r.solicitudId, CODIGOS.marta)
    const hoy = diaBogota(0)
    expect(await A.registrarManual(db, admin, { solicitudId: r.solicitudId, personaId: marta.id, decision: 'aprobado', fecha: hoy })).toBe('ok')
    const x = await persona(r.solicitudId, CODIGOS.marta)
    expect(x).toMatchObject({ decision: 'aprobado', via: 'manual', registrada_por: userId, comentario: null })
    expect(new Date(x.respondida_at!).toISOString()).toBe(new Date(`${hoy}T12:00:00-05:00`).toISOString())
    // No hay doble respuesta.
    expect(await A.registrarManual(db, admin, { solicitudId: r.solicitudId, personaId: marta.id, decision: 'aprobado', fecha: hoy })).toBe('ya_respondio')
    // El rev no cambia: registrar no toca el documento.
    expect((await fila(p.id)).rev).toBe(r.rev)
  })

  it('registrada_por sale de la sesión: con otro miembro queda ese otro', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    const marta = await persona(r.solicitudId, CODIGOS.marta)
    const datos = { solicitudId: r.solicitudId, personaId: marta.id, decision: 'aprobado' as const, fecha: diaBogota(0) }
    // Un userId colado en los datos no se usa (el tipo ya no lo admite; en JS podría llegar igual).
    expect(await A.registrarManual(diego, admin, { ...datos, userId } as A.DatosRegistro)).toBe('ok')
    expect(await persona(r.solicitudId, CODIGOS.marta)).toMatchObject({ via: 'manual', registrada_por: diegoId })
  })

  it('fecha de mañana, anterior al envío o mal formada → fecha', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    const marta = await persona(r.solicitudId, CODIGOS.marta)
    const reg = (fecha: string) => A.registrarManual(db, admin, { solicitudId: r.solicitudId, personaId: marta.id, decision: 'aprobado', fecha })
    expect(await reg(diaBogota(1))).toBe('fecha')
    expect(await reg(diaBogota(-1))).toBe('fecha')
    for (const f of ['2026-02-30', '2026-13-01', '26-09-2026', 'hoy', `${diaBogota(0)}T10:00:00Z`, '']) expect(await reg(f)).toBe('fecha')
    expect((await persona(r.solicitudId, CODIGOS.marta)).decision).toBe('pendiente')
  })

  it('traduce los códigos de la función: etapa, comentario', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    const [rosa, marta] = [await persona(r.solicitudId, CODIGOS.rosa), await persona(r.solicitudId, CODIGOS.marta)]
    const base = { solicitudId: r.solicitudId, fecha: diaBogota(0) }
    expect(await A.registrarManual(db, admin, { ...base, personaId: rosa.id, decision: 'aprobado' })).toBe('etapa')
    expect(await A.registrarManual(db, admin, { ...base, personaId: marta.id, decision: 'cambios', comentario: '  ' })).toBe('comentario')
    expect(await A.registrarManual(db, admin, { ...base, personaId: marta.id, decision: 'cambios', comentario: 'Falta un paso' })).toBe('ok')
    expect((await solicitud(r.solicitudId)).estado).toBe('cambios')
  })

  it('solicitud que no existe → no_existe; persona de otra solicitud → persona', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    const q = await crearProcesoPrueba(); const otra = await enviado(q)
    const ajena = await persona(otra.solicitudId, CODIGOS.marta)
    const base = { decision: 'aprobado' as const, fecha: diaBogota(0) }
    expect(await A.registrarManual(db, admin, { ...base, solicitudId: NINGUNO, personaId: ajena.id })).toBe('no_existe')
    expect(await A.registrarManual(db, admin, { ...base, solicitudId: r.solicitudId, personaId: ajena.id })).toBe('persona')
    expect(await A.registrarManual(db, admin, { ...base, solicitudId: r.solicitudId, personaId: NINGUNO })).toBe('persona')
    expect((await persona(otra.solicitudId, CODIGOS.marta)).decision).toBe('pendiente')
  })
})

describe('retirar', () => {
  it('deja la solicitud retirada y la versión en borrador; solo desde revisión', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    expect(await A.retirar(db, admin, r.solicitudId)).toBe('ok')
    expect((await solicitud(r.solicitudId)).estado).toBe('retirada')
    expect((await obtenerProceso(db, p.id))!.estados.asis).toBe('borrador')
    expect(await A.retirar(db, admin, r.solicitudId)).toBe('no_abierta')
  })

  it('una solicitud que no existe → no_existe', async () => {
    expect(await A.retirar(db, admin, NINGUNO)).toBe('no_existe')
  })
})

describe('crearTobe', () => {
  it('crea el To-Be desde el As-Is guardado sin tocar el As-Is; con el rev viejo → rev; otra vez → ya_existe', async () => {
    const p = await crearProcesoPrueba()
    const antes = await fila(p.id)
    const r = await A.crearTobe(db, admin, { procesoId: p.id, rev: p.rev })
    expect(r).toEqual({ ok: true, numero: 1, rev: p.rev + 1 })
    const f = await fila(p.id)
    expect(f.numero_tobe).toBe(1)
    const doc = f.documento as unknown as ProcesoDoc, docAntes = antes.documento as unknown as ProcesoDoc
    expect(mismoJson(doc.versiones.asis, docAntes.versiones.asis)).toBe(true)
    const tobe = doc.versiones.tobe!
    const clavesAsis = Object.keys(docAntes.versiones.asis.actividades)
    expect(Object.keys(tobe.actividades)).toHaveLength(clavesAsis.length)
    for (const a of Object.values(tobe.actividades)) expect(clavesAsis).toContain(a.origenClave)
    expect(await A.crearTobe(db, admin, { procesoId: p.id, rev: p.rev })).toEqual({ ok: false, error: 'rev' })
    expect(await A.crearTobe(db, admin, { procesoId: p.id, rev: f.rev })).toEqual({ ok: false, error: 'ya_existe' })
    const c = (await obtenerProceso(db, p.id))!
    expect(c.numeros.tobe).toBe(1)
    expect(c.estados.tobe).toBe('borrador')
  })
})

describe('crearVersionSiguiente', () => {
  it('desde revisión retira la solicitud abierta y sube el número', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    expect(await A.crearVersionSiguiente(db, admin, { procesoId: p.id, version: 'asis', rev: r.rev })).toEqual({ ok: true, numero: 2, rev: r.rev + 1 })
    expect((await solicitud(r.solicitudId)).estado).toBe('retirada')
    const c = (await obtenerProceso(db, p.id))!
    expect(c.numeros.asis).toBe(2)
    expect(c.estados.asis).toBe('borrador')
  })

  it('desde aprobado deja la aprobada como historial', async () => {
    const p = await crearProcesoPrueba(); const r = await enviado(p)
    await aprobarTodo(r.solicitudId)
    expect(await A.crearVersionSiguiente(db, admin, { procesoId: p.id, version: 'asis', rev: r.rev })).toEqual({ ok: true, numero: 2, rev: r.rev + 1 })
    expect((await solicitud(r.solicitudId)).estado).toBe('aprobada')
  })

  it('desde borrador → estado; con rev viejo → rev; To-Be sin crear → estado; proceso inexistente → no_existe', async () => {
    const p = await crearProcesoPrueba()
    expect(await A.crearVersionSiguiente(db, admin, { procesoId: p.id, version: 'asis', rev: p.rev })).toEqual({ ok: false, error: 'estado' })
    expect(await A.crearVersionSiguiente(db, admin, { procesoId: p.id, version: 'asis', rev: p.rev + 1 })).toEqual({ ok: false, error: 'rev' })
    const f = await fila(p.id)
    expect([f.rev, f.numero_asis]).toEqual([p.rev, 1])
    expect(await A.crearVersionSiguiente(db, admin, { procesoId: NINGUNO, version: 'asis', rev: 0 })).toEqual({ ok: false, error: 'no_existe' })
  })
})

describe('un no miembro (sesión válida sin perfil) no puede nada, aunque la capa reciba la clave de servicio', () => {
  it('enviar, registrar, retirar, crear To-Be y versión siguiente → no_existe, sin cambios', async () => {
    const p = await crearProcesoPrueba()
    const q = await crearProcesoPrueba(); const r = await enviado(q)
    const marta = await persona(r.solicitudId, CODIGOS.marta)

    expect(await A.enviarARevision(ajeno, admin, datosEnvio(p))).toEqual({ ok: false, error: 'no_existe' })
    expect(await A.registrarManual(ajeno, admin, { solicitudId: r.solicitudId, personaId: marta.id, decision: 'aprobado', fecha: diaBogota(0) })).toBe('no_existe')
    expect(await A.retirar(ajeno, admin, r.solicitudId)).toBe('no_existe')
    expect(await A.crearTobe(ajeno, admin, { procesoId: p.id, rev: p.rev })).toEqual({ ok: false, error: 'no_existe' })
    expect(await A.crearVersionSiguiente(ajeno, admin, { procesoId: q.id, version: 'asis', rev: r.rev })).toEqual({ ok: false, error: 'no_existe' })
    expect(await A.leerAprobaciones(ajeno, q.id)).toEqual([])

    expect(await solicitudesDe(p.id)).toBe(0)
    expect(await fila(p.id)).toMatchObject({ rev: p.rev, numero_tobe: null })
    expect(await fila(q.id)).toMatchObject({ rev: r.rev, numero_asis: 1 })
    expect((await solicitud(r.solicitudId)).estado).toBe('revision')
    expect((await persona(r.solicitudId, CODIGOS.marta)).decision).toBe('pendiente')
  })
})

describe('un bloqueo que se agota (55P03) sale como ocupado, no como excepción', () => {
  it('enviar, crear To-Be y versión siguiente con el proceso retenido: ocupado tras ~2 s; liberado, la misma llamada entra', async () => {
    const p = await crearProcesoPrueba()
    const retenida = retener(`select 1 from kaze.procesos where id = '${p.id}' for update`, 7)
    await retenida.listo
    const env = await cronometrar(enviar(p))
    const tobe = await cronometrar(A.crearTobe(db, admin, { procesoId: p.id, rev: p.rev }))
    const ver = await cronometrar(A.crearVersionSiguiente(db, admin, { procesoId: p.id, version: 'asis', rev: p.rev }))
    await retenida.fin
    for (const x of [env, tobe, ver]) {
      expect(x.r).toEqual({ ok: false, error: 'ocupado' })
      expect(x.ms).toBeGreaterThanOrEqual(1900)
      expect(x.ms).toBeLessThan(5000)
    }
    expect(await fila(p.id)).toMatchObject({ rev: p.rev, numero_tobe: null })
    expect(await solicitudesDe(p.id)).toBe(0)
    // Reintentable: sin el bloqueo, la misma llamada responde como siempre.
    expect((await enviar(p)).ok).toBe(true)
  }, 30_000)
  it('un error de Postgres que no es 55P03 se sigue lanzando', async () => {
    const p = await crearProcesoPrueba()
    const roto = new Proxy(admin, {
      get(o, prop) {
        const v: unknown = Reflect.get(o, prop)
        if (typeof v !== 'function') return v
        if (prop !== 'rpc') return v.bind(o)
        return async () => ({ data: null, error: { code: '42P01', message: 'relation does not exist', details: null, hint: null, name: 'PostgrestError' } })
      },
    }) as DB
    await expect(A.enviarARevision(db, roto, datosEnvio(p))).rejects.toMatchObject({ code: '42P01' })
    await expect(A.crearVersionSiguiente(db, roto, { procesoId: p.id, version: 'asis', rev: p.rev })).rejects.toMatchObject({ code: '42P01' })
    await expect(A.crearTobe(db, roto, { procesoId: p.id, rev: p.rev })).rejects.toMatchObject({ code: '42P01' })
  })
})
