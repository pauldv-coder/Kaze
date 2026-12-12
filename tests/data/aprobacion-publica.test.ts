import { describe, it, expect, afterAll, afterEach } from 'vitest'
import { adminDb, crearProcesoPrueba, cronometrar, docSemilla, limpiarProcesos, retener, retenerSolicitud, type DB } from './_captura'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { DURACION_ACCESO_MS, firmarAcceso, testigoDe } from '@/lib/aprobar/firma'
import { armarFotografia, contenidoPublico, leerFotografia } from '@/lib/captura/fotografia'
import { MAX_COMENTARIO } from '@/lib/captura/aprobacion'
import {
  identificar, paginaAprobar, responderConAcceso, contenidoGuardado, TOPES_CONTENIDOS, type DatosRespuesta, type PaginaAprobar,
} from '@/lib/data/aprobacion-publica'

const admin = adminDb()
const SECRETO = 'secreto-de-pruebas-de-al-menos-32-caracteres'   // exigirSecreto pide ≥ 32 caracteres
const NINGUNO = '00000000-0000-4000-8000-000000000000'
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><text>Revisión · Ñandú</text></svg>'
const PREFIJO_SVG = 'data:image/svg+xml;base64,'
/** Secretos que no sirven: ausente, vacío, corto, 31 caracteres. */
const SECRETOS_MALOS = [undefined, '', 'corto', 'a'.repeat(31)]

/** Cliente que lanza ante CUALQUIER uso: prueba que una validación responde sin tocar la base. */
const sinBase = new Proxy({}, {
  get(_, prop) { throw new Error('tocó la base: ' + String(prop)) },
}) as unknown as DB

/** Una consulta que hizo la capa: tabla, columnas del select y el resto de la cadena (`eq:col=valor`…). */
type Consulta = { tabla: string; columnas: string[]; filtros: string[] }
/** El cliente real, anotando cada consulta y cada rpc: prueba QUÉ se leyó o llamó, no solo qué salió. */
function espiar(db: DB) {
  const consultas: Consulta[] = []
  const rpcs: string[] = []
  const anotar = <T extends object>(obj: T, c: Consulta): T => new Proxy(obj, {
    get(o, prop) {
      const v: unknown = Reflect.get(o, prop)
      if (typeof v !== 'function') return v
      if (prop === 'then') return v.bind(o)
      return (...args: unknown[]) => {
        if (prop === 'select') c.columnas = String(args[0]).split(',').map(x => x.trim())
        else c.filtros.push(`${String(prop)}:${args.map(String).join('=')}`)
        const r: unknown = Reflect.apply(v, o, args)
        return r !== null && typeof r === 'object' ? anotar(r, c) : r
      }
    },
  })
  const cliente = new Proxy(db, {
    get(o, prop) {
      const v: unknown = Reflect.get(o, prop)
      if (typeof v !== 'function') return v
      if (prop === 'rpc') return (...args: unknown[]) => { rpcs.push(String(args[0])); return Reflect.apply(v, o, args) }
      if (prop !== 'from') return v.bind(o)
      return (tabla: string) => {
        const c: Consulta = { tabla, columnas: [], filtros: [] }
        consultas.push(c)
        const q: unknown = Reflect.apply(v, o, [tabla])
        if (q === null || typeof q !== 'object') throw new Error('from: respuesta inesperada')
        return anotar(q, c)
      }
    },
  })
  return { cliente, consultas, rpcs, columnas: () => consultas.flatMap(c => c.columnas) }
}
/** El cliente real, con aprobacion_registrar apuntando a la solicitud `solicitud` en vez de la que pide
 *  la capa: reproduce la carrera en que la solicitud del token desaparece entre la lectura y el registro. */
function registrarEn(db: DB, solicitud: string): DB {
  return new Proxy(db, {
    get(o, prop) {
      const v: unknown = Reflect.get(o, prop)
      if (typeof v !== 'function') return v
      if (prop !== 'rpc') return v.bind(o)
      return (fn: unknown, args: unknown, ...resto: unknown[]) => Reflect.apply(v, o,
        [fn, fn === 'aprobacion_registrar' && args !== null && typeof args === 'object' ? { ...args, p_solicitud: solicitud } : args, ...resto])
    },
  })
}
/** El cliente real, con un `antes` que corre justo antes de la rpc `fn`: reproduce lo que puede pasar
 *  entre la lectura por token y el registro (que otro retire la solicitud). */
function rpcCon(db: DB, fn: string, antes: () => Promise<unknown>): DB {
  return new Proxy(db, {
    get(o, prop) {
      const v: unknown = Reflect.get(o, prop)
      if (typeof v !== 'function') return v
      if (prop !== 'rpc') return v.bind(o)
      return async (nombre: unknown, ...resto: unknown[]) => {
        if (nombre === fn) await antes()
        return Reflect.apply(v, o, [nombre, ...resto])
      }
    },
  })
}
/** Ids de 36 caracteres que no son un uuid canónico: los dos primeros harían fallar el cast de Postgres
 *  (22P02) y el tercero Postgres lo acepta como OTRO uuid (aaaaaaaa-aaaa-…). Desde que leerAcceso exige
 *  la forma canónica, la cookie ya se cae ahí (lo prueba tests/captura/firma.test.ts); las guardas
 *  `esUuid` de la capa quedan como segunda línea. Estos casos prueban el resultado de todo junto: con
 *  una cookie así no se llega a las personas ni a ninguna función SQL. */
const IDS_LAXOS = ['-'.repeat(36), '0'.repeat(36), 'aaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaaaaaa']

const P = (etapa: string, orden: number, num: number, codigo: string) => ({
  etapa, orden, contacto_num: num, nombre: 'N' + num, cargo: 'Cargo ' + num, area: 'Área ' + num,
  correo: `n${num}@ejemplo.co`, codigo, codigo_hash: hashCodigo(codigo),
})
const PERSONAS = [P('vobo', 1, 1, 'CBM-01-P3GM'), P('vobo', 2, 4, 'CBM-04-C8WQ'), P('final', 1, 3, 'CBM-03-R4TN'), P('final', 2, 5, 'CBM-05-L5HZ')]

/** Solicitudes creadas aquí: afterEach borra SUS intentos (no los de otros archivos). */
const solicitudes: string[] = []
afterEach(async () => {
  if (!solicitudes.length) return
  const { error } = await admin.from('aprobacion_intentos').delete().in('solicitud_id', solicitudes)
  if (error) throw error
})
afterAll(() => limpiarProcesos(admin))

/** Una solicitud válida, creada como el servidor: aprobacion_enviar con la fotografía de la semilla. */
async function enviar(personas: unknown[] = PERSONAS, conVobo = true, svg: string | null = SVG,
  fotografia: unknown = armarFotografia(docSemilla(), 'asis', 1)) {
  const p = await crearProcesoPrueba(admin)
  const token = nuevoToken()
  const { data, error } = await admin.rpc('aprobacion_enviar', {
    p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_con_vobo: conVobo, p_token: token,
    p_fotografia: fotografia as never, p_svg: svg as never,
    p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
    p_personas: personas as never,
  })
  if (error) throw error
  const r = data as { solicitud?: string; error?: string }
  if (!r.solicitud) throw new Error('aprobacion_enviar: ' + JSON.stringify(data))
  solicitudes.push(r.solicitud)
  return { token, solicitud: r.solicitud }
}
async function personaDe(solicitud: string, codigo: string) {
  const { data, error } = await admin.from('aprobacion_personas').select('id')
    .eq('solicitud_id', solicitud).eq('codigo_hash', hashCodigo(codigo)).single()
  if (error) throw error
  return data.id
}
async function decisiones(solicitud: string) {
  const { data, error } = await admin.from('aprobacion_personas').select('decision').eq('solicitud_id', solicitud)
  if (error) throw error
  return data.map(p => p.decision)
}
/** El valor de la cookie de acceso que el servidor pone tras identificar a `codigo` en `solicitud`. */
const galleta = async (solicitud: string, codigo: string, ahora?: number) =>
  firmarAcceso(SECRETO, { solicitud, persona: await personaDe(solicitud, codigo) }, ahora)
/** `s` con el carácter `i` cambiado por otro del mismo alfabeto (hex y base64url). */
const otroCaracter = (s: string, i: number) => s.slice(0, i) + (s[i] === 'a' ? 'b' : 'a') + s.slice(i + 1)

/** El valor (o los valores, en el orden en que llegan) de la cookie de acceso. */
type Galletas = string | readonly string[] | undefined
/** Un testigo con forma, pero de ninguna cookie (fix round 1 de la 7.6: la respuesta lo exige). */
const TESTIGO_NINGUNO = 'A'.repeat(22)
/** El testigo que la página entregó al pintarse con la cookie `cookie` (si es una sola). */
const testigo = (cookie: Galletas) => (typeof cookie === 'string' ? testigoDe(SECRETO, cookie) : TESTIGO_NINGUNO)

const pagina = (token: string, cookie: Galletas, ahora?: number, db: DB = admin) =>
  paginaAprobar(db, { token, cookie, secreto: SECRETO, ahora })
const responder = (token: string, cookie: Galletas, decision: unknown, comentario: unknown, ahora?: number, t: unknown = testigo(cookie)) =>
  responderConAcceso(admin, { token, cookie, testigo: t, secreto: SECRETO, decision, comentario, ahora })
const ident = (token: string, codigo: string, ip = '1.1.1.1') => identificar(admin, { token, codigo, ip, secreto: SECRETO })
/** La página abierta, o falla el test con lo que devolvió. */
function abierta(p: PaginaAprobar): Extract<PaginaAprobar, { tipo: 'abierta' }> {
  if (p.tipo !== 'abierta') throw new Error('se esperaba la página abierta: ' + JSON.stringify(p))
  return p
}

/** Las cookies que NO deben abrir la solicitud `a` (b es otra solicitud, con CBM-07-QQQQ). */
async function cookiesMalas(a: { solicitud: string }, b: { solicitud: string }): Promise<[string, string | undefined][]> {
  const buena = await galleta(a.solicitud, 'CBM-01-P3GM')
  const marta = await personaDe(a.solicitud, 'CBM-01-P3GM')
  const ajena = await personaDe(b.solicitud, 'CBM-07-QQQQ')
  const inicioPersona = a.solicitud.length + 1
  return [
    ['sin cookie', undefined],
    ['vacía', ''],
    ['basura', 'a.b.c.d'],
    ['un carácter de la persona cambiado', otroCaracter(buena, inicioPersona)],
    ['un carácter de la firma cambiado', otroCaracter(buena, buena.length - 1)],
    ['firmada con otro secreto', firmarAcceso(SECRETO + 'x', { solicitud: a.solicitud, persona: marta })],
    ['vencida', firmarAcceso(SECRETO, { solicitud: a.solicitud, persona: marta }, Date.now() - DURACION_ACCESO_MS - 1)],
    ['de OTRA solicitud', await galleta(b.solicitud, 'CBM-07-QQQQ')],
    ['firmada para esta solicitud con una persona de OTRA', firmarAcceso(SECRETO, { solicitud: a.solicitud, persona: ajena })],
    ['firmada para esta solicitud con una persona que no existe', firmarAcceso(SECRETO, { solicitud: a.solicitud, persona: NINGUNO })],
  ]
}

describe('paginaAprobar', () => {
  it('un secreto ausente o corto es un error de configuración del servidor: lanza, con cualquier entrada', async () => {
    for (const secreto of SECRETOS_MALOS) {
      await expect(paginaAprobar(sinBase, { token: 'malo', cookie: undefined, secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
      await expect(paginaAprobar(sinBase, { token: nuevoToken(), cookie: 'x', secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    }
  })
  it('token sin forma de token → enlace, sin tocar la base', async () => {
    for (const t of ['no-es-token', '', 'a'.repeat(31), 'a'.repeat(33), 'a'.repeat(31) + '=', 'a'.repeat(31) + '/'])
      expect(await pagina(t, undefined, undefined, sinBase), t).toStrictEqual({ tipo: 'enlace' })
    expect(await pagina(5 as unknown as string, undefined, undefined, sinBase)).toStrictEqual({ tipo: 'enlace' })
  })
  it('token que no existe y solicitud retirada → enlace, igual (no se distinguen), también con una cookie válida', async () => {
    expect(await pagina(nuevoToken(), undefined)).toStrictEqual({ tipo: 'enlace' })
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    expect((await pagina(token, cookie)).tipo).toBe('abierta')
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: solicitud })).data).toBe('ok')
    expect(await pagina(token, cookie)).toStrictEqual({ tipo: 'enlace' })
    expect(await pagina(token, undefined)).toStrictEqual({ tipo: 'enlace' })
  })
  it('retirada e inexistente son indistinguibles también en lo que consultan: mismas tablas, columnas y filtros (salvo el token)', async () => {
    const { token, solicitud } = await enviar()
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: solicitud })).data).toBe('ok')
    const inexistente = nuevoToken()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    // Con y sin cookie: en los dos casos debe cortarse en el mismo punto.
    for (const c of [cookie, undefined]) {
      const espias = await Promise.all([token, inexistente].map(async t => {
        // El token es el único dato distinto: se normaliza su VALOR (no el nombre de la columna ni el
        // método) para comparar el resto. Mismas consultas es lo que está en nuestra mano: que una
        // acierte en el índice y la otra no es una diferencia de microsegundos, dentro del motor.
        const e = espiar(admin)
        expect(await pagina(t, c, undefined, e.cliente)).toStrictEqual({ tipo: 'enlace' })
        return { consultas: e.consultas.map(q => ({ ...q, filtros: q.filtros.map(f => f.replace(t, '<token>')) })), rpcs: e.rpcs }
      }))
      expect(espias[0]).toEqual(espias[1])
      expect(espias[0].consultas.map(q => q.tabla)).toEqual(['aprobacion_solicitudes'])
      expect(espias[0].rpcs).toEqual([])
    }
  })
  it('ronda cerrada (cambios o aprobada) → cerrada con su estado, con o sin cookie, y nada más', async () => {
    const a = await enviar()
    const marta = await galleta(a.solicitud, 'CBM-01-P3GM'), carlos = await galleta(a.solicitud, 'CBM-04-C8WQ')
    expect(await responder(a.token, marta, 'cambios', 'Falta un paso')).toBe('ok')
    for (const c of [marta, carlos, undefined]) expect(await pagina(a.token, c)).toStrictEqual({ tipo: 'cerrada', estado: 'cambios' })
    const b = await enviar([P('final', 1, 3, 'CBM-03-R4TN')], false)
    const rosa = await galleta(b.solicitud, 'CBM-03-R4TN')
    expect(await responder(b.token, rosa, 'aprobado', '')).toBe('ok')
    for (const c of [rosa, undefined]) expect(await pagina(b.token, c)).toStrictEqual({ tipo: 'cerrada', estado: 'aprobada' })
  })
  it('sin una cookie que valga para ESTA solicitud y una persona de ella → pideCodigo', async () => {
    const a = await enviar(), b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    expect((await pagina(a.token, await galleta(a.solicitud, 'CBM-01-P3GM'))).tipo).toBe('abierta')   // la buena sí abre
    for (const [caso, cookie] of await cookiesMalas(a, b)) expect(await pagina(a.token, cookie), caso).toStrictEqual({ tipo: 'pideCodigo' })
  })
  it('una cookie bien firmada cuyo id de persona no es un uuid → pideCodigo, sin consultar las personas', async () => {
    const { token, solicitud } = await enviar()
    for (const persona of IDS_LAXOS) {
      const e = espiar(admin)
      expect(await pagina(token, firmarAcceso(SECRETO, { solicitud, persona }), undefined, e.cliente), persona).toStrictEqual({ tipo: 'pideCodigo' })
      expect(e.consultas.map(c => c.tabla), persona).toEqual(['aprobacion_solicitudes'])   // solo la del token
      expect(e.rpcs, persona).toEqual([])
    }
  })
  it('ahora: la cookie vale hasta su vencimiento inclusive, y un milisegundo después ya no', async () => {
    const { token, solicitud } = await enviar()
    const t0 = Date.now()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM', t0)
    expect((await pagina(token, cookie, t0 + DURACION_ACCESO_MS)).tipo).toBe('abierta')
    expect(await pagina(token, cookie, t0 + DURACION_ACCESO_MS + 1)).toStrictEqual({ tipo: 'pideCodigo' })
  })
  it('abierta: la persona, la versión, el contenido calculado en el servidor, el SVG como data URL, el remitente y la fecha; nada más', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    const p = abierta(await pagina(token, cookie))
    expect(Object.keys(p).sort()).toEqual(['contenido', 'enviadaAt', 'numero', 'persona', 'remitente', 'svgDataUrl', 'testigo', 'tipo', 'version'])
    // El testigo de la cookie con la que se pintó (fix round 1): «Tu respuesta» lo devuelve al responder.
    expect(p.testigo).toBe(testigoDe(SECRETO, cookie))
    expect(p.persona).toStrictEqual({
      nombre: 'N1', cargo: 'Cargo 1', etapa: 'vobo', decision: 'pendiente', comentario: null, respondidaAt: null, etapaAbierta: true,
    })
    expect(Object.keys(p.persona).sort()).toEqual(['cargo', 'comentario', 'decision', 'etapa', 'etapaAbierta', 'nombre', 'respondidaAt'])
    const { data: fila, error } = await admin.from('aprobacion_solicitudes').select('fotografia, diagrama_svg, enviada_at').eq('id', solicitud).single()
    if (error) throw error
    expect([p.version, p.numero]).toEqual(['asis', 1])
    expect(p.contenido).toStrictEqual(contenidoPublico(leerFotografia(fila.fotografia)))
    expect(p.contenido.cabecera.nombre).toBe(docSemilla().nombre)
    expect(p.remitente).toBe('Carmen Vidal')
    expect(p.enviadaAt).toBe(fila.enviada_at)
    expect(p.svgDataUrl!.startsWith(PREFIJO_SVG)).toBe(true)
    const svg = Buffer.from(p.svgDataUrl!.slice(PREFIJO_SVG.length), 'base64').toString('utf8')
    expect(svg).toBe(fila.diagrama_svg)
    expect(svg).toBe(SVG)
  })
  it('sin SVG → svgDataUrl null', async () => {
    const { token, solicitud } = await enviar(PERSONAS, true, null)
    expect(abierta(await pagina(token, await galleta(solicitud, 'CBM-01-P3GM'))).svgDataUrl).toBeNull()
  })
  it('ningún id sale de la página: ni el de la solicitud ni el de ninguna persona', async () => {
    const { token, solicitud } = await enviar()
    const salidas = []
    for (const c of ['CBM-01-P3GM', 'CBM-04-C8WQ', 'CBM-03-R4TN', 'CBM-05-L5HZ']) salidas.push(abierta(await pagina(token, await galleta(solicitud, c))))
    const todo = JSON.stringify(salidas)
    const { data: pers, error } = await admin.from('aprobacion_personas').select('id').eq('solicitud_id', solicitud)
    if (error) throw error
    expect(pers).toHaveLength(4)
    for (const id of [solicitud, ...pers.map(p => p.id)]) expect(todo).not.toContain(id)
  })
  it('etapaAbierta: false para la etapa final con vistos buenos pendientes, true cuando todos aprobaron', async () => {
    const { token, solicitud } = await enviar()
    const rosa = await galleta(solicitud, 'CBM-03-R4TN')
    expect(abierta(await pagina(token, rosa)).persona).toMatchObject({ etapa: 'final', etapaAbierta: false })
    expect(await responder(token, await galleta(solicitud, 'CBM-01-P3GM'), 'aprobado', '')).toBe('ok')
    expect(abierta(await pagina(token, rosa)).persona.etapaAbierta).toBe(false)
    expect(await responder(token, await galleta(solicitud, 'CBM-04-C8WQ'), 'aprobado', '')).toBe('ok')
    expect(abierta(await pagina(token, rosa)).persona.etapaAbierta).toBe(true)
  })
  it('sin acceso solo se leen las columnas de la lista permitida: nada de fotografía, SVG, token ni correos (y un select(*) tampoco pasaría)', async () => {
    const a = await enviar(), b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    // Lista PERMITIDA por tabla, no prohibida: cualquier columna de más (o un select('*'), que aquí sería
    // '*'), o una tabla que no esté en el mapa, rompe el test, aunque nadie se acuerde de añadirla a una
    // lista negra. Una cookie bien firmada de una persona ajena SÍ llega a buscarla (acotada a esta
    // solicitud): por eso aprobacion_personas está aquí, pero sin correo, código ni hash.
    const PERMITIDAS: Record<string, string[]> = {
      aprobacion_solicitudes: ['id', 'estado', 'version', 'numero'],
      aprobacion_personas: ['nombre', 'cargo', 'etapa', 'decision', 'comentario', 'respondida_at'],
    }
    for (const [caso, cookie] of await cookiesMalas(a, b)) {
      const e = espiar(admin)
      expect(await pagina(a.token, cookie, undefined, e.cliente), caso).toStrictEqual({ tipo: 'pideCodigo' })
      expect(e.consultas[0]?.tabla, caso).toBe('aprobacion_solicitudes')   // siempre empieza por el token
      for (const c of e.consultas)
        expect(c.columnas.filter(x => !(PERMITIDAS[c.tabla] ?? []).includes(x)), `${caso} · ${c.tabla}`).toEqual([])
      expect(e.columnas().length, caso).toBeGreaterThan(0)
      expect(e.rpcs, caso).toEqual([])
    }
    const e = espiar(admin)
    abierta(await pagina(a.token, await galleta(a.solicitud, 'CBM-01-P3GM'), undefined, e.cliente))
    expect(e.columnas()).toContain('fotografia')   // el espía sí las ve cuando se leen
    expect(e.columnas()).toContain('diagrama_svg')
  })
  it('de las demás personas solo se lee lo que decide si la etapa está abierta; lo que se muestra, solo de quien se identificó', async () => {
    const { token, solicitud } = await enviar()
    for (const codigo of ['CBM-01-P3GM', 'CBM-03-R4TN']) {
      const yo = await personaDe(solicitud, codigo)
      const e = espiar(admin)
      abierta(await pagina(token, firmarAcceso(SECRETO, { solicitud, persona: yo }), undefined, e.cliente))
      const personas = e.consultas.filter(c => c.tabla === 'aprobacion_personas')
      const acotadas = personas.filter(c => c.filtros.some(f => f.startsWith('eq:id=')))
      const deVarias = personas.filter(c => !acotadas.includes(c))
      // La de todas las personas (para etapaAbierta) existe y no trae más que id, etapa y decisión.
      expect(deVarias.length, codigo).toBeGreaterThan(0)
      for (const c of deVarias) {
        expect(c.filtros, codigo).toContain(`eq:solicitud_id=${solicitud}`)
        expect(c.columnas.filter(x => !['id', 'etapa', 'decision'].includes(x)), codigo).toEqual([])
      }
      // Nombre, cargo, comentario y fecha: una consulta acotada a la persona identificada Y a la solicitud.
      expect(acotadas.length, codigo).toBeGreaterThan(0)
      for (const c of acotadas) expect(c.filtros, codigo).toEqual(expect.arrayContaining([`eq:id=${yo}`, `eq:solicitud_id=${solicitud}`]))
      // Y de nadie: contactos, códigos, hashes ni quién registró.
      for (const c of personas)
        for (const x of ['*', 'area', 'correo', 'codigo', 'codigo_hash', 'via', 'registrada_por', 'registrada_at']) expect(c.columnas, codigo).not.toContain(x)
    }
  })
  it('una fotografía guardada CON DE MÁS (contactos, sesiones, evidencia, archivos, claves desconocidas): nada de eso sale', async () => {
    const M = 'ZQXJ'   // marcador: la semilla no lo trae
    const limpia = armarFotografia(docSemilla(), 'asis', 1)
    expect(JSON.stringify(limpia)).not.toMatch(/ZQXJ|@|P3GM/)
    const basura = (n: string) => ({ [`${M}_clave_${n}`]: `${M}_valor_${n}` })
    const contacto = {
      id: 'c1', num: 1, nombre: 'Marta Ríos', rol: 'Analista', departamento: 'Contabilidad', correo: 'marta@cliente.co',
      papel: 'vobo', verif: 'P3GM', ...basura('contacto'),
    }
    const archivo = { id: 'a1', path: `${M}/formato.pdf`, nombre: `${M}_formato.pdf`, tipo: 'application/pdf', tamano: 1 }
    const v = limpia.version
    // Un formato más en una actividad de una fase (los anexos salen solo de esas): prueba que lo de la
    // lista blanca de un formato sí llega, sin su archivo ni su enlace.
    const conFormato = v.fases.flatMap(f => f.actividades)[0]
    expect(conFormato).toBeTruthy()
    const sucia = {
      ...limpia, ...basura('raiz'),
      contactos: [contacto], participantes: [contacto], numSiguiente: 2,
      sesiones: [{ id: 's1', fecha: '2026-09-01', participantes: ['c1'], notas: `${M}_notas_sesion marta@cliente.co` }],
      preguntas: [{ id: 'q1', texto: `${M}_pregunta`, origen: 'c1', resuelta: false, fecha: '2026-09-01' }],
      notas: `${M}_notas`,
      diagrama: { formas: { [M]: { correo: 'x@y.co' } } }, estado: `${M}_estado`,
      aprobacion: { codigo: 'CBM-01-P3GM', correo: 'marta@cliente.co' }, historial: [{ [M]: 'P3GM' }],
      inicio: { ...limpia.inicio, ...basura('inicio') },
      referencias: [...limpia.referencias, { id: 'r9', codigo: null, nombre: 'Referencia de prueba', tipo: 'interna', enlace: null }]
        .map(r => ({ ...r, ...basura('referencia') })),
      formatos: limpia.formatos.map(f => ({ ...f, ...basura('formato_raiz'), archivo, enlace: `https://${M}.example/f` })),
      version: {
        ...v, ...basura('version'),
        diagrama: { formas: { [M]: {} } }, estado: `${M}_estado_version`, aprobacion: { verif: 'P3GM' }, historial: [{ [M]: 1 }],
        fases: v.fases.map(f => ({ ...f, ...basura('fase') })),
        decisiones: v.decisiones.map(d => ({
          ...d, ...basura('decision'), contexto: { ...d.contexto, ...basura('contexto') },
          salidas: d.salidas.map(s => ({ ...s, ...basura('salida') })),
        })),
        actividades: Object.fromEntries(Object.entries(v.actividades).map(([k, a]) => [k, {
          ...a, ...basura('actividad'), evidencia: `${M}_evidencia marta@cliente.co`,
          eventos: a.eventos.map(e => ({ ...e, ...basura('evento') })),
          ciclo: a.ciclo && { ...a.ciclo, ...basura('ciclo') },
          formatos: [...a.formatos, ...(k === conFormato ? [{ id: 'f9', nombre: 'Formato de prueba', codigo: 'FT-99', version: '1' }] : [])]
            .map(f => ({ ...f, ...basura('formato'), archivo, enlace: `https://${M}.example/formato` })),
        }])),
      },
    }
    const { token, solicitud } = await enviar(PERSONAS, true, SVG, sucia)
    const { data: fila, error } = await admin.from('aprobacion_solicitudes').select('fotografia').eq('id', solicitud).single()
    if (error) throw error
    const guardada = JSON.stringify(fila.fotografia)
    for (const x of [M, '@', 'P3GM', 'evidencia', 'archivo', 'sesiones']) expect(guardada, x).toContain(x)   // la basura sí se guardó

    const p = abierta(await pagina(token, await galleta(solicitud, 'CBM-01-P3GM')))
    const salida = JSON.stringify(p)
    for (const x of [M, '@', 'P3GM']) expect(salida, x).not.toContain(x)
    expect(salida).toContain('Formato de prueba')   // lo de la lista blanca sí llega (el anexo del formato agregado)
    expect(p.contenido).toStrictEqual(contenidoPublico(leerFotografia(fila.fotografia)))
  })
})

describe('identificar', () => {
  it('código válido (en minúsculas) → ok con la solicitud y la persona, para firmar la cookie', async () => {
    const { token, solicitud } = await enviar()
    expect(await ident(token, 'cbm-01-p3gm')).toStrictEqual({ ok: true, solicitud, persona: await personaDe(solicitud, 'CBM-01-P3GM') })
  })
  it('forma inválida → error sin tocar la base', async () => {
    const con = (a: { token?: unknown; codigo?: unknown }) =>
      identificar(sinBase, { token: nuevoToken(), codigo: 'CBM-01-P3GM', ip: '1.1.1.1', secreto: SECRETO, ...a })
    expect(await con({ codigo: 'C'.repeat(41) })).toStrictEqual({ ok: false, error: 'codigo' })
    for (const codigo of ['', '   ', '--- ·', 5, null, undefined, {}])
      expect(await con({ codigo }), JSON.stringify(codigo)).toStrictEqual({ ok: false, error: 'codigo' })
    for (const t of ['no-es-token', '', 'a'.repeat(33), 7, null])
      expect(await con({ token: t }), JSON.stringify(t)).toStrictEqual({ ok: false, error: 'enlace' })
  })
  it('un secreto ausente o corto es un error de configuración del servidor: lanza, con cualquier entrada', async () => {
    const a = { token: nuevoToken(), codigo: 'CBM-01-P3GM', ip: '1.1.1.1' }
    for (const secreto of SECRETOS_MALOS) {
      await expect(identificar(sinBase, { ...a, secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
      await expect(identificar(sinBase, { ...a, codigo: '', secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
      await expect(identificar(sinBase, { ...a, token: 'malo', secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    }
  })
  it('el código de OTRA solicitud → codigo', async () => {
    const { token } = await enviar()
    const otra = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    expect(await ident(token, 'CBM-07-QQQQ')).toStrictEqual({ ok: false, error: 'codigo' })
    expect((await ident(otra.token, 'CBM-07-QQQQ')).ok).toBe(true)
  })
  it('token bien formado que no existe → enlace', async () => {
    expect(await ident(nuevoToken(), 'CBM-01-P3GM')).toStrictEqual({ ok: false, error: 'enlace' })
  })
  it('solicitud retirada → enlace, igual que una que no existe (sin estado)', async () => {
    const { token, solicitud } = await enviar()
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: solicitud })).data).toBe('ok')
    expect(await ident(token, 'CBM-01-P3GM')).toStrictEqual({ ok: false, error: 'enlace' })
    expect(await ident(token, 'MAL-00-0000')).toStrictEqual({ ok: false, error: 'enlace' })
  })
  it('solicitud en cambios o aprobada → cerrada, sin decir cuál', async () => {
    const a = await enviar()
    expect(await responder(a.token, await galleta(a.solicitud, 'CBM-01-P3GM'), 'cambios', 'Falta un paso')).toBe('ok')
    const b = await enviar([P('final', 1, 3, 'CBM-03-R4TN')], false)
    expect(await responder(b.token, await galleta(b.solicitud, 'CBM-03-R4TN'), 'aprobado', '')).toBe('ok')
    for (const token of [a.token, b.token]) {
      const r = await ident(token, 'CBM-01-P3GM')
      expect(r).toStrictEqual({ ok: false, error: 'cerrada' })
      expect('estado' in r).toBe(false)
    }
  })
  it('10 códigos malos desde la misma IP → intentos, también con el código correcto; otra IP sigue', async () => {
    const { token } = await enviar()
    for (let i = 0; i < 10; i++) expect(await ident(token, 'MAL-00-0000', '9.9.9.9')).toStrictEqual({ ok: false, error: 'codigo' })
    expect(await ident(token, 'CBM-01-P3GM', '9.9.9.9')).toStrictEqual({ ok: false, error: 'intentos' })
    expect((await ident(token, 'CBM-01-P3GM', '8.8.8.8')).ok).toBe(true)
  })
  it('no espera un bloqueo ajeno sobre la solicitud: con otro respondiendo, el código correcto entra enseguida', async () => {
    const { token, solicitud } = await enviar()
    const marta = await personaDe(solicitud, 'CBM-01-P3GM')
    const retenida = retenerSolicitud(solicitud, 5)
    await retenida.listo
    // Control positivo: que el bloqueo estaba tomado de verdad lo prueba un registrar en paralelo, que
    // sí lo espera y se queda sin tiempo. Sin esto, el test pasaría igual si el bloqueo no existiera.
    const [ide, reg] = await Promise.all([
      cronometrar(ident(token, 'CBM-01-P3GM')),
      cronometrar(adminDb().rpc('aprobacion_registrar', { p_solicitud: solicitud, p_persona: marta, p_decision: 'aprobado',
        p_comentario: null as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })),
    ])
    await retenida.fin
    expect(ide.r).toStrictEqual({ ok: true, solicitud, persona: marta })
    expect(ide.ms).toBeLessThan(1000)
    expect(reg.r.error?.code).toBe('55P03')
    expect(reg.ms).toBeGreaterThanOrEqual(1900)
  }, 20_000)
})

describe('responderConAcceso', () => {
  it('un secreto ausente o corto es un error de configuración del servidor: lanza, con cualquier entrada', async () => {
    const a = { token: nuevoToken(), cookie: 'x', testigo: TESTIGO_NINGUNO, decision: 'aprobado', comentario: '' }
    for (const secreto of SECRETOS_MALOS) {
      await expect(responderConAcceso(sinBase, { ...a, secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
      await expect(responderConAcceso(sinBase, { ...a, token: 'malo', decision: 'otra', secreto }), String(secreto)).rejects.toThrow(/KAZE_APROBAR_SECRETO/)
    }
  })
  it('forma inválida → sin tocar la base', async () => {
    const r = (a: Partial<DatosRespuesta>) =>
      responderConAcceso(sinBase, { token: nuevoToken(), cookie: 'x', testigo: TESTIGO_NINGUNO, secreto: SECRETO, decision: 'aprobado', comentario: '', ...a })
    for (const token of ['no-es-token', '', 'a'.repeat(33), 7, null, undefined]) expect(await r({ token }), String(token)).toBe('enlace')
    for (const decision of ['otra', 'pendiente', 'APROBADO', '', null, undefined, 1]) expect(await r({ decision }), String(decision)).toBe('invalido')
    for (const comentario of [5, {}, ['x'], true]) expect(await r({ comentario }), JSON.stringify(comentario)).toBe('invalido')
    expect(await r({ decision: 'cambios', comentario: '' })).toBe('comentario')
    expect(await r({ decision: 'cambios', comentario: ' \n\t ' })).toBe('comentario')
    expect(await r({ decision: 'cambios', comentario: undefined })).toBe('comentario')
    expect(await r({ decision: 'cambios', comentario: null })).toBe('comentario')
    expect(await r({ decision: 'cambios', comentario: 'x'.repeat(MAX_COMENTARIO + 1) })).toBe('comentario_largo')
    expect(await r({ comentario: '😀'.repeat(MAX_COMENTARIO + 1) })).toBe('comentario_largo')
  })
  it('lo que Postgres no admite en un text (U+0000, surrogates sueltos) → invalido sin tocar la base, no una excepción de la RPC', async () => {
    const NUL = String.fromCharCode(0), ALTO = String.fromCharCode(0xd800), BAJO = String.fromCharCode(0xdc00)
    const r = (decision: string, comentario: string) =>
      responderConAcceso(sinBase, { token: nuevoToken(), cookie: 'x', testigo: TESTIGO_NINGUNO, secreto: SECRETO, decision, comentario })
    for (const comentario of [NUL, 'a' + NUL + 'b', 'Falta un paso' + NUL, 'x' + ALTO, BAJO + 'x', BAJO + ALTO, ALTO + ALTO + BAJO])
      for (const decision of ['aprobado', 'cambios']) expect(await r(decision, comentario), JSON.stringify(comentario)).toBe('invalido')
    // Un par bien formado (un emoji) no es un surrogate suelto: pasa la forma y sigue hacia la base.
    await expect(r('cambios', ALTO + BAJO)).rejects.toThrow(/tocó la base/)
  })
  it('token que no existe o solicitud retirada → enlace, también con una cookie válida, y no se registra nada', async () => {
    expect(await responder(nuevoToken(), undefined, 'aprobado', '')).toBe('enlace')
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: solicitud })).data).toBe('ok')
    expect(await responder(token, cookie, 'aprobado', '')).toBe('enlace')
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
  })
  it('pedir cambios cierra la ronda: quien responde después → cerrada (con o sin cookie); aprobada, igual', async () => {
    const a = await enviar()
    expect(await responder(a.token, await galleta(a.solicitud, 'CBM-01-P3GM'), 'cambios', 'Falta un paso')).toBe('ok')
    expect(await responder(a.token, await galleta(a.solicitud, 'CBM-04-C8WQ'), 'aprobado', '')).toBe('cerrada')
    expect(await responder(a.token, undefined, 'aprobado', '')).toBe('cerrada')
    const b = await enviar([P('final', 1, 3, 'CBM-03-R4TN'), P('final', 2, 5, 'CBM-05-L5HZ')], false)
    for (const c of ['CBM-03-R4TN', 'CBM-05-L5HZ']) expect(await responder(b.token, await galleta(b.solicitud, c), 'aprobado', '')).toBe('ok')
    expect(await responder(b.token, await galleta(b.solicitud, 'CBM-05-L5HZ'), 'aprobado', '')).toBe('cerrada')
  })
  it('sin una cookie que valga para ESTA solicitud y una persona de ella → sesion, y no se registra nada', async () => {
    const a = await enviar(), b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    for (const [caso, cookie] of await cookiesMalas(a, b)) {
      expect(await responder(a.token, cookie, 'aprobado', 'De acuerdo'), caso).toBe('sesion')
      expect(await responder(a.token, cookie, 'cambios', 'Falta un paso'), caso).toBe('sesion')
    }
    expect(await decisiones(a.solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    expect(await decisiones(b.solicitud)).toEqual(['pendiente'])
    expect((await pagina(a.token, await galleta(a.solicitud, 'CBM-01-P3GM'))).tipo).toBe('abierta')   // la ronda sigue abierta
  })
  it('una cookie bien firmada cuyo id de persona no es un uuid → sesion, sin llamar a aprobacion_registrar', async () => {
    const { token, solicitud } = await enviar()
    for (const persona of IDS_LAXOS) {
      const e = espiar(admin)
      const cookie = firmarAcceso(SECRETO, { solicitud, persona })
      const r = await responderConAcceso(e.cliente, {
        token, cookie, testigo: testigo(cookie), secreto: SECRETO, decision: 'aprobado', comentario: 'De acuerdo',
      })
      expect(r, persona).toBe('sesion')
      expect(e.rpcs, persona).toEqual([])
      expect(e.consultas.map(c => c.tabla), persona).toEqual(['aprobacion_solicitudes'])   // solo la del token
    }
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
  })
  it('la solicitud desaparece entre la lectura por token y el registro (no_existe) → enlace, y no se registra nada', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    const r = await responderConAcceso(registrarEn(admin, NINGUNO), { token, cookie, testigo: testigo(cookie), secreto: SECRETO, decision: 'aprobado', comentario: 'De acuerdo' })
    expect(r).toBe('enlace')
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    // Con el cliente sin tocar, la misma respuesta sí entra: lo único distinto era la solicitud del registro.
    expect(await responder(token, cookie, 'aprobado', 'De acuerdo')).toBe('ok')
  })
  it('ahora: con la cookie vencida → sesion; en el instante del vencimiento, todavía entra', async () => {
    const { token, solicitud } = await enviar()
    const t0 = Date.now()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM', t0)
    expect(await responder(token, cookie, 'aprobado', '', t0 + DURACION_ACCESO_MS + 1)).toBe('sesion')
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    expect(await responder(token, cookie, 'aprobado', '', t0 + DURACION_ACCESO_MS)).toBe('ok')
  })
  it('aprobado → ok y la página lo muestra; el segundo intento → ya_respondio', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    expect(await responder(token, cookie, 'aprobado', 'De acuerdo')).toBe('ok')
    const p = abierta(await pagina(token, cookie)).persona
    expect(p).toMatchObject({ decision: 'aprobado', comentario: 'De acuerdo' })
    expect(p.respondidaAt).toBeTruthy()
    expect(await responder(token, cookie, 'cambios', 'Otra cosa')).toBe('ya_respondio')
  })
  it('la etapa final con vistos buenos pendientes → etapa', async () => {
    const { token, solicitud } = await enviar()
    expect(await responder(token, await galleta(solicitud, 'CBM-03-R4TN'), 'aprobado', '')).toBe('etapa')
  })
  it('Task 7.6b · alResponder: solo con una respuesta registrada, y con la solicitud de la cookie verificada', async () => {
    const { token, solicitud } = await enviar()
    const avisos: string[] = []
    const con = async (codigo: string, decision: string) => {
      const cookie = await galleta(solicitud, codigo)
      return responderConAcceso(admin, { token, cookie, testigo: testigo(cookie), secreto: SECRETO, decision, comentario: '', alResponder: s => { avisos.push(s) } })
    }
    expect(await con('CBM-03-R4TN', 'aprobado')).toBe('etapa')
    expect(avisos).toEqual([])
    expect(await con('CBM-01-P3GM', 'aprobado')).toBe('ok')
    expect(avisos).toEqual([solicitud])
    expect(await con('CBM-01-P3GM', 'aprobado')).toBe('ya_respondio')
    expect(avisos).toEqual([solicitud])
  })
  it('el tope de 4.000 se cuenta en caracteres, como Postgres: 4.000 emojis entran', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    expect(await responder(token, cookie, 'aprobado', '😀'.repeat(MAX_COMENTARIO))).toBe('ok')
    expect(abierta(await pagina(token, cookie)).persona.comentario).toBe('😀'.repeat(MAX_COMENTARIO))
  })
})

describe('un bloqueo que se agota (55P03) sale como ocupado, no como excepción', () => {
  it('identificar: con la solicitud retenida por un bloqueo de clave, el intento fallido espera su FK y sale ocupado, reintentable', async () => {
    const { token, solicitud } = await enviar()
    const retenida = retenerSolicitud(solicitud, 5)
    await retenida.listo
    const { r, ms } = await cronometrar(ident(token, 'MAL-00-0000'))
    await retenida.fin
    expect(r).toStrictEqual({ ok: false, error: 'ocupado' })
    expect(ms).toBeGreaterThanOrEqual(1900)
    expect(ms).toBeLessThan(4000)
    // Reintentable: liberado el bloqueo, el mismo intento responde como siempre.
    expect(await ident(token, 'MAL-00-0000')).toStrictEqual({ ok: false, error: 'codigo' })
    expect((await ident(token, 'CBM-01-P3GM')).ok).toBe(true)
  }, 20_000)
  it('responderConAcceso: con otro registrar a medio correr en otra transacción, sale ocupado y no registra nada', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    const carlos = await personaDe(solicitud, 'CBM-04-C8WQ')
    const retenida = retener(`do $$ begin if kaze.aprobacion_registrar('${solicitud}', '${carlos}', 'aprobado', null, 'enlace', null, null)`
      + ` <> 'ok' then raise exception 'registrar no respondió ok'; end if; end $$`, 5)
    await retenida.listo
    const { r, ms } = await cronometrar(responder(token, cookie, 'aprobado', 'De acuerdo'))
    await retenida.fin
    expect(r).toBe('ocupado')
    expect(ms).toBeGreaterThanOrEqual(1900)
    expect(ms).toBeLessThan(4000)
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    // Reintentable: liberado el bloqueo, la misma respuesta entra.
    expect(await responder(token, cookie, 'aprobado', 'De acuerdo')).toBe('ok')
  }, 20_000)
  it('un error que no es 55P03 se sigue lanzando', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    // Un cliente cuyo rpc responde con otro error de Postgres: no se traduce, se lanza.
    const roto = new Proxy(admin, {
      get(o, prop) {
        const v: unknown = Reflect.get(o, prop)
        if (typeof v !== 'function') return v
        if (prop !== 'rpc') return v.bind(o)
        return async () => ({ data: null, error: { code: '42P01', message: 'relation does not exist', details: null, hint: null, name: 'PostgrestError' } })
      },
    }) as DB
    await expect(responderConAcceso(roto, { token, cookie, testigo: testigo(cookie), secreto: SECRETO, decision: 'aprobado', comentario: '' })).rejects.toMatchObject({ code: '42P01' })
    await expect(identificar(roto, { token, codigo: 'CBM-01-P3GM', ip: '1.1.1.1', secreto: SECRETO })).rejects.toMatchObject({ code: '42P01' })
  })
})

describe('carrera retiro ↔ respuesta', () => {
  it('si retiran la solicitud entre la lectura por token y el registro → enlace (no cerrada: retirada no se distingue de inexistente)', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    const retirar = async () => {
      const { data, error } = await admin.rpc('aprobacion_retirar', { p_solicitud: solicitud })
      if (error) throw error
      expect(data).toBe('ok')
    }
    const r = await responderConAcceso(rpcCon(admin, 'aprobacion_registrar', retirar), {
      token, cookie, testigo: testigo(cookie), secreto: SECRETO, decision: 'aprobado', comentario: 'De acuerdo',
    })
    expect(r).toBe('enlace')
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    // Y la página, igual: el enlace no vale.
    expect(await pagina(token, cookie)).toStrictEqual({ tipo: 'enlace' })
  })
  it('pero si la cierran pidiendo cambios en esa misma ventana → cerrada (ahí sí hay algo que contar)', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    const carlos = await personaDe(solicitud, 'CBM-04-C8WQ')
    const pedirCambios = async () => {
      const { data, error } = await admin.rpc('aprobacion_registrar', { p_solicitud: solicitud, p_persona: carlos, p_decision: 'cambios',
        p_comentario: 'Falta un paso' as never, p_via: 'enlace', p_registrada_por: null as never, p_fecha: null as never })
      if (error) throw error
      expect(data).toBe('ok')
    }
    let veces = 0
    const unaVez = async () => { if (veces++ === 0) await pedirCambios() }
    expect(await responderConAcceso(rpcCon(admin, 'aprobacion_registrar', unaVez), {
      token, cookie, testigo: testigo(cookie), secreto: SECRETO, decision: 'aprobado', comentario: 'De acuerdo',
    })).toBe('cerrada')
    expect(await pagina(token, cookie)).toStrictEqual({ tipo: 'cerrada', estado: 'cambios' })
  })
})

describe('nada privado sale', () => {
  it('ni correos, ni códigos, ni hashes, ni el token; los ids solo en el ok de identificar (para firmar la cookie)', async () => {
    const { token, solicitud } = await enviar()
    const i = await ident(token, 'CBM-01-P3GM')
    if (!i.ok) throw new Error('identificar falló: ' + i.error)
    expect(Object.keys(i).sort()).toEqual(['ok', 'persona', 'solicitud'])
    const cookie = firmarAcceso(SECRETO, { solicitud: i.solicitud, persona: i.persona })
    const pantalla: unknown[] = []   // lo que puede llegar al navegador
    pantalla.push(await pagina(token, undefined))
    pantalla.push(await pagina(token, cookie))
    pantalla.push(await responder(token, cookie, 'aprobado', 'De acuerdo'))
    pantalla.push(await pagina(token, cookie))
    pantalla.push(await ident(token, 'MAL-00-0000'))
    const todo = JSON.stringify([i, ...pantalla])
    const soloPantalla = JSON.stringify(pantalla)

    const { data: pers, error } = await admin.from('aprobacion_personas').select('id, codigo, codigo_hash').eq('solicitud_id', solicitud)
    if (error) throw error
    expect(pers).toHaveLength(4)
    expect(todo).not.toContain('@')
    expect(todo).not.toContain('CBM-')
    expect(todo).not.toContain(token)
    for (const p of pers) {
      expect(p.codigo_hash).toMatch(/^[0-9a-f]{64}$/)
      expect(todo).not.toContain(p.codigo_hash)
      expect(todo).not.toContain(p.codigo)
      expect(todo).not.toContain(p.codigo.replace(/-/g, ''))
      expect(soloPantalla).not.toContain(p.id)
    }
    for (const p of pers.filter(p => p.id !== i.persona)) expect(todo).not.toContain(p.id)
    expect(soloPantalla).not.toContain(solicitud)
  })
})

/* Task 7.6 (nota de la 4.6c) · El contenido de la página (relato, SIPOC, anexos) se calcula UNA vez por
   solicitud: con un documento hostil, contenidoPublico tarda ~1,2 s, y la fotografía de una solicitud es
   inmutable (solo la escribe aprobacion_enviar). Lo demás (estado, persona, SVG, remitente) se sigue leyendo
   en cada vista: la caché guarda solo lo calculado, nunca decide quién entra. */
describe('el contenido se calcula una vez por solicitud', () => {
  it('la segunda vista (de cualquier persona de la solicitud) no vuelve a leer la fotografía, y sale igual', async () => {
    const { token, solicitud } = await enviar()
    const e1 = espiar(admin)
    const p1 = abierta(await pagina(token, await galleta(solicitud, 'CBM-01-P3GM'), undefined, e1.cliente))
    expect(e1.columnas()).toContain('fotografia')
    for (const codigo of ['CBM-01-P3GM', 'CBM-04-C8WQ', 'CBM-03-R4TN']) {
      const e = espiar(admin)
      const p = abierta(await pagina(token, await galleta(solicitud, codigo), undefined, e.cliente))
      expect(e.columnas(), codigo).not.toContain('fotografia')
      expect(e.columnas(), codigo).toContain('diagrama_svg')   // lo demás se sigue leyendo
      expect(p.contenido, codigo).toStrictEqual(p1.contenido)
      expect([p.svgDataUrl, p.remitente, p.enviadaAt], codigo).toEqual([p1.svgDataUrl, p1.remitente, p1.enviadaAt])
    }
    const { data: fila, error } = await admin.from('aprobacion_solicitudes').select('fotografia').eq('id', solicitud).single()
    if (error) throw error
    expect(p1.contenido).toStrictEqual(contenidoPublico(leerFotografia(fila.fotografia)))
  })
  it('cada solicitud tiene el suyo: dos fotografías distintas no se cruzan, aunque se alternen', async () => {
    const otra = armarFotografia({ ...docSemilla(), nombre: 'Otro proceso de la caché' }, 'asis', 1)
    const a = await enviar(), b = await enviar(PERSONAS, true, SVG, otra)
    for (let i = 0; i < 2; i++) {
      expect(abierta(await pagina(a.token, await galleta(a.solicitud, 'CBM-01-P3GM'))).contenido.cabecera.nombre).toBe(docSemilla().nombre)
      expect(abierta(await pagina(b.token, await galleta(b.solicitud, 'CBM-01-P3GM'))).contenido.cabecera.nombre).toBe('Otro proceso de la caché')
    }
  })
  it('con el contenido ya calculado, sin acceso sigue siendo pideCodigo y una retirada sigue siendo enlace', async () => {
    const a = await enviar(), b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    const cookie = await galleta(a.solicitud, 'CBM-01-P3GM')
    abierta(await pagina(a.token, cookie))
    for (const [caso, mala] of await cookiesMalas(a, b)) {
      const e = espiar(admin)
      expect(await pagina(a.token, mala, undefined, e.cliente), caso).toStrictEqual({ tipo: 'pideCodigo' })
      expect(e.columnas(), caso).not.toContain('diagrama_svg')
    }
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: a.solicitud })).data).toBe('ok')
    expect(await pagina(a.token, cookie)).toStrictEqual({ tipo: 'enlace' })
  })
  it('lo que una vista recibe no se puede cambiar para la siguiente', async () => {
    const { token, solicitud } = await enviar()
    const cookie = await galleta(solicitud, 'CBM-01-P3GM')
    const p1 = abierta(await pagina(token, cookie))
    const original = structuredClone(p1.contenido)
    const intentos = [
      () => { p1.contenido.cabecera.nombre = 'cambiado' },
      () => { p1.contenido.resumen.push({ tipo: 'texto', runs: [{ t: 'agregado' }] }) },
      () => { p1.contenido.fases[0].pasos[0].parrafos[0].runs[0].t = 'cambiado' },
      () => { p1.contenido.sipoc.proveedores.length = 0 },
    ]
    for (const f of intentos) { try { f() } catch { /* congelado: lanza en modo estricto */ } }
    expect(p1.contenido).toStrictEqual(original)
    expect(abierta(await pagina(token, cookie)).contenido).toStrictEqual(original)
  })
  it('dos primeras vistas a la vez calculan una sola vez (una sola lectura de la fotografía)', async () => {
    const { token, solicitud } = await enviar()
    const [c1, c2] = [await galleta(solicitud, 'CBM-01-P3GM'), await galleta(solicitud, 'CBM-04-C8WQ')]
    const e1 = espiar(admin), e2 = espiar(admin)
    const [p1, p2] = await Promise.all([pagina(token, c1, undefined, e1.cliente), pagina(token, c2, undefined, e2.cliente)])
    expect(abierta(p1).contenido).toStrictEqual(abierta(p2).contenido)
    expect([...e1.columnas(), ...e2.columnas()].filter(c => c === 'fotografia')).toHaveLength(1)
  })
})

/* Fix round 1 de la 7.6 · Una sola cookie de acceso por enlace (§6.5): mismo nombre y ruta para todas las personas
   de la solicitud. La página entrega un testigo de la cookie con la que se pintó y la respuesta lo devuelve: si la
   cookie del navegador ya es otra (otro código en otra pestaña), no se registra nada. Y se leen TODOS los valores
   que llegan (hasta 16; Task 7.8, 7.6-N2): una cookie plantada con una ruta más corta desde otro subdominio no deja
   fuera a nadie. Entre varias que valen, la página se pinta con la que vence más tarde (Task 7.8, 7.6-N1). */
describe('una sola cookie por enlace: el testigo y todas las cookies', () => {
  it('abierta trae el testigo de su cookie: opaco, sin ids, distinto por persona', async () => {
    const { token, solicitud } = await enviar()
    const [marta, carlos] = [await galleta(solicitud, 'CBM-01-P3GM'), await galleta(solicitud, 'CBM-04-C8WQ')]
    const tm = abierta(await pagina(token, marta)).testigo, tc = abierta(await pagina(token, carlos)).testigo
    expect(tm).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect([tm, tc]).toEqual([testigoDe(SECRETO, marta), testigoDe(SECRETO, carlos)])
    expect(tm).not.toBe(tc)
    const { data: pers, error } = await admin.from('aprobacion_personas').select('id').eq('solicitud_id', solicitud)
    if (error) throw error
    for (const id of [solicitud, ...pers.map(p => p.id)]) for (const t of [tm, tc]) expect(id).not.toContain(t)
  })
  it('la página se pintó con Marta y en otra pestaña entró Carlos: la respuesta con el testigo de Marta → otro_codigo, y no se registra nada', async () => {
    const { token, solicitud } = await enviar()
    const marta = await galleta(solicitud, 'CBM-01-P3GM')
    const tm = abierta(await pagina(token, marta)).testigo
    const carlos = await galleta(solicitud, 'CBM-04-C8WQ')   // la cookie del navegador ahora es la de Carlos
    for (const [decision, comentario] of [['cambios', 'Comentario escrito por Marta'], ['aprobado', '']])
      expect(await responder(token, carlos, decision, comentario, undefined, tm), decision).toBe('otro_codigo')
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    expect((await pagina(token, carlos)).tipo).toBe('abierta')
    // Con el testigo de SU página, Carlos sí responde, y a su nombre.
    expect(await responder(token, carlos, 'aprobado', '', undefined, testigoDe(SECRETO, carlos))).toBe('ok')
    expect(abierta(await pagina(token, carlos)).persona).toMatchObject({ nombre: 'N4', decision: 'aprobado' })
    expect(abierta(await pagina(token, marta)).persona).toMatchObject({ nombre: 'N1', decision: 'pendiente' })
  })
  it('sin ninguna cookie que verifique → sesion (no otro_codigo), aunque el testigo sea de una cookie válida', async () => {
    const a = await enviar(), b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    const tm = testigoDe(SECRETO, await galleta(a.solicitud, 'CBM-01-P3GM'))
    // Las dos «firmadas para esta solicitud» con una persona que no es de ella SÍ verifican (las firmó el servidor):
    // con otro testigo caen en otro_codigo, y con el suyo en el 'persona' de aprobacion_registrar (sesion, arriba).
    // Ninguna registra nada.
    for (const [caso, cookie] of await cookiesMalas(a, b)) {
      const verifica = caso.startsWith('firmada para esta solicitud')
      expect(await responder(a.token, cookie, 'aprobado', '', undefined, tm), caso).toBe(verifica ? 'otro_codigo' : 'sesion')
    }
    expect(await decisiones(a.solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
  })
  it('testigo ausente o sin forma → invalido, sin tocar la base', async () => {
    const cookie = 'x'
    for (const t of [undefined, null, '', 'x', 'A'.repeat(21), 'A'.repeat(23), 'A'.repeat(21) + '+', 'A'.repeat(21) + '=', 7, ['A'.repeat(22)], { t: 'A'.repeat(22) }])
      expect(await responderConAcceso(sinBase, { token: nuevoToken(), cookie, testigo: t, secreto: SECRETO, decision: 'aprobado', comentario: '' }), JSON.stringify(t)).toBe('invalido')
  })
  it('varias cookies: vale la que verifica para esta solicitud, en cualquier orden', async () => {
    const a = await enviar(), b = await enviar([P('final', 1, 7, 'CBM-07-QQQQ')], false)
    const marta = await galleta(a.solicitud, 'CBM-01-P3GM')
    const ajena = await galleta(b.solicitud, 'CBM-07-QQQQ')
    for (const cookies of [['plantada', marta], [marta, 'plantada'], [ajena, marta], ['', 'a.b.c.d', marta]]) {
      const p = abierta(await pagina(a.token, cookies))
      expect(p.persona.nombre, cookies.join(' | ')).toBe('N1')
      expect(p.testigo, cookies.join(' | ')).toBe(testigoDe(SECRETO, marta))
    }
    expect(await responder(a.token, ['plantada', marta], 'aprobado', '', undefined, testigoDe(SECRETO, marta))).toBe('ok')
    expect(abierta(await pagina(a.token, marta)).persona.decision).toBe('aprobado')
  })
  it('como mucho 16 valores: una cookie válida en el 16.º sí se mira (también en el 5.º); en el 17.º, no', async () => {
    const { token, solicitud } = await enviar()
    const marta = await galleta(solicitud, 'CBM-01-P3GM')
    const basura = (n: number) => Array.from({ length: n }, () => 'b')
    expect(abierta(await pagina(token, [...basura(4), marta])).persona.nombre).toBe('N1')
    expect(abierta(await pagina(token, [...basura(15), marta])).persona.nombre).toBe('N1')
    expect(await pagina(token, [...basura(16), marta])).toStrictEqual({ tipo: 'pideCodigo' })
    expect(await responder(token, [...basura(16), marta], 'aprobado', '', undefined, testigoDe(SECRETO, marta))).toBe('sesion')
    expect(await decisiones(solicitud)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
    expect(await responder(token, [...basura(15), marta], 'aprobado', '', undefined, testigoDe(SECRETO, marta))).toBe('ok')
  })
  // Task 7.8 (7.6-N1): una cookie plantada desde un subdominio hermano (Domain=<apex>, misma ruta) ANTES de que la
  // víctima se identifique le llega al servidor delante de la de la víctima, y re-identificarse no la adelanta (el
  // navegador conserva la fecha de creación de la suya). Con «la primera que valga», la página saludaba al plantador y
  // le daba su testigo: lo que la víctima respondiera quedaba a su nombre. Ahora vale la que vence más tarde (la
  // última firmada) de las que verifican y son de una persona de la solicitud; con el mismo vencimiento, la primera.
  it('dos cookies válidas de dos personas: la página se pinta con la que vence más tarde, en cualquier orden; la respuesta va a la del testigo', async () => {
    const { token, solicitud } = await enviar()
    const t0 = Date.now()
    const carlos = await galleta(solicitud, 'CBM-04-C8WQ', t0 - 60_000)   // la plantada: firmada antes
    const marta = await galleta(solicitud, 'CBM-01-P3GM', t0)            // la del navegador: firmada después
    for (const cookies of [[carlos, marta], [marta, carlos], ['b', carlos, 'b', marta]]) {
      const p = abierta(await pagina(token, cookies))
      expect([p.persona.nombre, p.testigo], String(cookies.indexOf(marta))).toEqual(['N1', testigoDe(SECRETO, marta)])
    }
    // Con el mismo vencimiento, la primera en el orden de la cabecera.
    const carlosT0 = await galleta(solicitud, 'CBM-04-C8WQ', t0)
    expect(abierta(await pagina(token, [carlosT0, marta])).persona.nombre).toBe('N4')
    expect(abierta(await pagina(token, [marta, carlosT0])).persona.nombre).toBe('N1')
    // Una que vence aún más tarde pero cuya persona no es de esta solicitud (firmada por el servidor para otra) no cuenta.
    const otra = await enviar()
    const rara = firmarAcceso(SECRETO, { solicitud, persona: await personaDe(otra.solicitud, 'CBM-01-P3GM') }, t0 + 60_000)
    expect(abierta(await pagina(token, [rara, carlos, marta])).persona.nombre).toBe('N1')
    // La respuesta sigue yendo a la del testigo, sea cual sea la que pintó la página.
    expect(await responder(token, [marta, carlos], 'cambios', 'Lo pide Marta', undefined, testigoDe(SECRETO, marta))).toBe('ok')
    expect(await decisiones(solicitud)).toEqual(expect.arrayContaining(['cambios']))
    const { data, error } = await admin.from('aprobacion_personas').select('nombre, decision, comentario').eq('solicitud_id', solicitud).neq('decision', 'pendiente')
    if (error) throw error
    expect(data).toEqual([{ nombre: 'N1', decision: 'cambios', comentario: 'Lo pide Marta' }])
  })
})

/* Fix round 1 de la 7.6 · La caché del contenido, más chica (el heap real es ~4,5× la estimación en caracteres): tope
   total de 16 M, uno por entrada (un contenido enorme no se guarda) y se suelta al ver la solicitud cerrada. */
describe('los topes de la caché del contenido', () => {
  it('los topes: 64 solicitudes, 16 M en total y 4 M por entrada', () => {
    expect(TOPES_CONTENIDOS).toStrictEqual({ solicitudes: 64, caracteres: 16_000_000, porEntrada: 4_000_000 })
  })
  it('un contenido más grande que el tope por entrada no se guarda: cada vista lo vuelve a calcular', async () => {
    const antes = TOPES_CONTENIDOS.porEntrada
    TOPES_CONTENIDOS.porEntrada = 1000
    try {
      const { token, solicitud } = await enviar()
      const cookie = await galleta(solicitud, 'CBM-01-P3GM')
      for (let i = 0; i < 2; i++) {
        const e = espiar(admin)
        abierta(await pagina(token, cookie, undefined, e.cliente))
        expect(e.columnas(), String(i)).toContain('fotografia')
      }
      expect(contenidoGuardado(solicitud)).toBe(false)
    } finally { TOPES_CONTENIDOS.porEntrada = antes }
  })
  it('con el total lleno se suelta la usada hace más tiempo', async () => {
    const a = await enviar(), b = await enviar()
    const ca = await galleta(a.solicitud, 'CBM-01-P3GM'), cb = await galleta(b.solicitud, 'CBM-01-P3GM')
    abierta(await pagina(a.token, ca))
    expect(contenidoGuardado(a.solicitud)).toBe(true)
    const antes = TOPES_CONTENIDOS.caracteres
    // Cabe uno solo: guardar el de b suelta el de a.
    TOPES_CONTENIDOS.caracteres = 1
    try {
      abierta(await pagina(b.token, cb))
      expect(contenidoGuardado(a.solicitud)).toBe(false)
    } finally { TOPES_CONTENIDOS.caracteres = antes }
  })
  it('una solicitud cerrada o retirada suelta su contenido al verse', async () => {
    const a = await enviar(), b = await enviar()
    const ca = await galleta(a.solicitud, 'CBM-01-P3GM'), cb = await galleta(b.solicitud, 'CBM-01-P3GM')
    abierta(await pagina(a.token, ca)); abierta(await pagina(b.token, cb))
    expect([contenidoGuardado(a.solicitud), contenidoGuardado(b.solicitud)]).toEqual([true, true])
    expect(await responder(a.token, ca, 'cambios', 'Falta un paso')).toBe('ok')
    expect(await pagina(a.token, ca)).toStrictEqual({ tipo: 'cerrada', estado: 'cambios' })
    expect(contenidoGuardado(a.solicitud)).toBe(false)
    expect((await admin.rpc('aprobacion_retirar', { p_solicitud: b.solicitud })).data).toBe('ok')
    expect(await pagina(b.token, cb)).toStrictEqual({ tipo: 'enlace' })
    expect(contenidoGuardado(b.solicitud)).toBe(false)
  })
})
