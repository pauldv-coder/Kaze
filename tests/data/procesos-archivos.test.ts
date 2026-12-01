import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, limpiarProcesos, type DB } from './_captura'
import {
  urlSubida, urlDescarga, nombreDeDescarga, tipoDeSubida, MAX_ARCHIVO, TIPOS_PERMITIDOS, PATRON_RUTA,
} from '@/lib/data/procesos-archivos'

// Adjuntos de formatos (§4.4): bucket privado `kaze-captura`, URLs firmadas y policies sobre
// storage.objects con `kaze.es_miembro()` y la forma de la ruta exigidas POR LA BASE. Escritura
// única: un miembro sube a una ruta nueva y nada más (ni reemplaza, ni mueve, ni borra).
const BUCKET = 'kaze-captura'
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const RLS = /row-level security/
const MIGRACION = (() => {
  const dir = path.resolve(__dirname, '../../supabase/migrations')
  const [archivo, ...otros] = readdirSync(dir).filter(f => f.endsWith('_kaze_captura_storage.sql'))
  expect(otros).toEqual([])
  return readFileSync(path.join(dir, archivo), 'utf8')
})()

let miembro: DB, miembroId: string, ajeno: DB, ajenoId: string, procesoId: string
const subidos: string[] = []
beforeAll(async () => {
  ({ db: miembro, userId: miembroId } = await sesionDe('carmen@cota.test'))
  ;({ db: ajeno, userId: ajenoId } = await sesionDe('ajeno@cota.test'))
  procesoId = (await crearProcesoPrueba()).id
})
afterAll(async () => {
  // Los objetos no caen con el proceso: se borran aquí, como servidor.
  if (subidos.length) {
    const { error } = await adminDb().storage.from(BUCKET).remove(subidos.splice(0))
    if (error) throw error
  }
  await limpiarProcesos()
})

/** Un cliente cuyo Storage cuenta las llamadas: para probar que una validación corta ANTES de la red. */
function storageEspia() {
  const espia = { llamadas: 0 }
  const db = { storage: { from: () => { espia.llamadas++; throw new Error('Storage no debía llamarse') } } }
  return { espia, db: db as unknown as DB }
}

const bytes = (texto: string) => new TextEncoder().encode(texto)

/** Corre `sql` en la base local, dentro de una transacción que se deshace (rollback), como `rol` con
 *  el `sub` de `userId`. `previo` corre antes, todavía como postgres (p. ej. una policy temporal, que
 *  el rollback también deshace). Devuelve stdout + stderr de psql. */
function comoSql(userId: string, sql: string, { rol = 'authenticated', previo = [] as string[] } = {}): string {
  const claims = JSON.stringify({ sub: userId, role: rol })
  const r = spawnSync('docker', ['exec', 'supabase_db_cota', 'psql', '-U', 'postgres', '-d', 'postgres',
    '-c', 'begin', ...previo.flatMap(p => ['-c', p]), '-c', `set local role ${rol}`,
    '-c', `select set_config('request.jwt.claims', '${claims}', true)`,
    '-c', `set local storage.allow_delete_query = 'true'`,   // lo que pone la API de Storage al borrar
    '-c', sql, '-c', 'rollback'], { encoding: 'utf8' })
  if (r.error) throw r.error
  return r.stdout + r.stderr
}

const API = process.env.NEXT_PUBLIC_SUPABASE_URL!

/** Cabeceras de la API de Storage con la sesión de `db` (para lo que supabase-js no expone). */
async function cabeceras(db: DB): Promise<Record<string, string>> {
  const { data } = await db.auth.getSession()
  return { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, authorization: `Bearer ${data.session!.access_token}` }
}

/** Una consulta como postgres en la base local; devuelve la salida sin alinear (-At). */
function psql(sql: string): string {
  const r = spawnSync('docker', ['exec', 'supabase_db_cota', 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-c', sql], { encoding: 'utf8' })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(r.stderr)
  return r.stdout.trim()
}

/** ¿Hay fila en storage.objects para `nombre` en el bucket? (Los nombres de prueba no llevan comillas.) */
const existe = (nombre: string) => psql(`select count(*) from storage.objects where bucket_id = '${BUCKET}' and name = '${nombre}'`) !== '0'

/** Sube por la URL firmada de urlSubida con el content-type que mandará el navegador (tipoDeSubida). */
async function subir(db: DB, nombre: string, cuerpo: Uint8Array<ArrayBuffer>, tipo = 'application/octet-stream') {
  const r = await urlSubida(db, procesoId, nombre)
  subidos.push(r.path)
  const put = await fetch(r.signedUrl, { method: 'PUT', body: cuerpo, headers: { 'content-type': tipo } })
  return { ...r, put }
}

describe('urlSubida / urlDescarga: miembro', () => {
  it('sube por URL firmada y baja los mismos bytes con el nombre original', async () => {
    const cuerpo = bytes('fecha;monto\n2026-12-01;1500\n')
    const xlsx = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    const { path, signedUrl, put } = await subir(miembro, 'Formato conciliación.xlsx', cuerpo, tipoDeSubida(xlsx))
    // nombreArchivo: solo ASCII, en minúsculas; la extensión se conserva en minúsculas.
    expect(path).toMatch(new RegExp(`^procesos/${procesoId}/${UUID}/formato-conciliacion\\.xlsx$`))
    expect(signedUrl).toMatch(/^http/)
    expect(put.status, await put.clone().text()).toBe(200)

    const url = await urlDescarga(miembro, path, 'Formato conciliación.xlsx')
    const r = await fetch(url)
    expect(r.status).toBe(200)
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(cuerpo)
    expect(r.headers.get('content-type')).toBe(xlsx)
    // RFC 5987: `filename*` decodificado UNA vez es el nombre original con tildes (no `%C3%B3` literal,
    // que es lo que deja la opción `{ download }` de storage-js al codificar dos veces).
    const cd = r.headers.get('content-disposition') ?? ''
    expect(cd).toMatch(/^attachment; /)
    const ext = /filename\*=UTF-8''([^;]+)/.exec(cd)
    expect(ext, cd).not.toBeNull()
    expect(decodeURIComponent(ext![1])).toBe('Formato conciliación.xlsx')
  })

  it('el nombre de descarga no inyecta cabeceras, no lleva controles y lleva la extensión guardada', async () => {
    const { path, put } = await subir(miembro, 'cabecera.txt', bytes('c'), 'text/plain')
    expect(put.status).toBe(200)
    const r = await fetch(await urlDescarga(miembro, path, 'a"b;c\r\nX-Inyectada: 1.pdf'))
    expect(r.status).toBe(200)
    expect(r.headers.get('x-inyectada')).toBeNull()
    const cd = r.headers.get('content-disposition') ?? ''
    expect(cd).not.toMatch(/[\r\n"]/)
    expect(decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)![1])).toBe('a"b;cX-Inyectada: 1.txt')
  })

  it('dos subidas con el mismo nombre no chocan (uuid por subida)', async () => {
    const a = await urlSubida(miembro, procesoId, 'acta.pdf')
    const b = await urlSubida(miembro, procesoId, 'acta.pdf')
    expect(a.path).not.toBe(b.path)
    expect(a.path.split('/')[3]).toBe('acta.pdf')
  })

  it('normaliza nombres raros a una ruta que la base acepta', async () => {
    const casos: [string, RegExp][] = [
      ['Ñandú ÁRBOL (v2).XLSX', /\/nandu-arbol-v2\.xlsx$/],
      ['sin extension', /\/sin-extension$/],
      ['.xlsx', /\/archivo\.xlsx$/],
      ['日本語.pdf', /\/archivo\.pdf$/],
      ['a.b c', /\/a-b-c$/],
      ['x'.repeat(150) + '.docx', new RegExp(`/${'x'.repeat(100)}\\.docx$`)],
      ['../../etc/passwd', /\/etc-passwd$/],
    ]
    for (const [nombre, fin] of casos) {
      const { path, put } = await subir(miembro, nombre, bytes(nombre))
      expect(path, nombre).toMatch(new RegExp(`^procesos/${procesoId}/${UUID}/`))
      expect(path, nombre).toMatch(fin)
      expect(put.status, nombre).toBe(200)
    }
  })

  it('el bucket rechaza un archivo de más de 25 MiB', async () => {
    expect(MAX_ARCHIVO).toBe(25 * 1024 * 1024)
    const { put } = await subir(miembro, 'grande.bin', new Uint8Array(MAX_ARCHIVO + 1))
    expect(put.ok).toBe(false)
    expect([400, 413]).toContain(put.status)
  })
})

describe('nombreDeDescarga (puro)', () => {
  const ruta = (ext: string) => `procesos/${randomUUID()}/${randomUUID()}/x${ext}`
  const cp = (...n: number[]) => String.fromCodePoint(...n)
  it('conserva el nombre original y le impone la extensión de la ruta guardada', () => {
    expect(nombreDeDescarga('Formato conciliación.xlsx', ruta('.xlsx'))).toBe('Formato conciliación.xlsx')
    expect(nombreDeDescarga('informe.pdf', ruta('.exe'))).toBe('informe.exe')
    expect(nombreDeDescarga('informe.exe', ruta('.pdf'))).toBe('informe.pdf')
    expect(nombreDeDescarga('informe', ruta('.pdf'))).toBe('informe.pdf')
    expect(nombreDeDescarga('Informe.PDF', ruta('.pdf'))).toBe('Informe.pdf')
    expect(nombreDeDescarga('informe.pdf', ruta(''))).toBe('informe')
    expect(nombreDeDescarga('acta v2.final', ruta('.docx'))).toBe('acta v2.docx')
  })
  it('quita controles (Cc) y de formato (Cf): bidi, marcas de dirección, nulos, saltos de línea', () => {
    // «factura» + U+202E + «fdp.exe» se vería como «facturaexe.pdf»: el override bidi se va y manda la ruta.
    expect(nombreDeDescarga('factura' + cp(0x202e) + 'fdp.exe', ruta('.exe'))).toBe('facturafdp.exe')
    expect(nombreDeDescarga('a' + cp(0x200e) + 'b' + cp(0x200f) + 'c.pdf', ruta('.pdf'))).toBe('abc.pdf')
    expect(nombreDeDescarga(cp(0x2066) + 'x' + cp(0x2069) + cp(0x202a) + cp(0x202b) + cp(0x202c) + cp(0x202d) + '.pdf', ruta('.pdf'))).toBe('x.pdf')
    expect(nombreDeDescarga('a' + cp(0) + 'b' + cp(0x7f) + cp(0x9f) + '\t\r\nc.txt', ruta('.txt'))).toBe('abc.txt')
    expect(nombreDeDescarga('a' + cp(0xfeff) + cp(0x200b) + 'b.pdf', ruta('.pdf'))).toBe('ab.pdf')
  })
  it('vacío tras limpiar → archivo + extensión', () => {
    expect(nombreDeDescarga(cp(0x200e, 0x202e) + '.pdf', ruta('.pdf'))).toBe('archivo.pdf')
    expect(nombreDeDescarga(cp(0x200e) + '  ', ruta('.xlsx'))).toBe('archivo.xlsx')
    expect(nombreDeDescarga(cp(0x200e), ruta(''))).toBe('archivo')
  })
})

describe('tipos permitidos (contenido activo fuera)', () => {
  it('tipoDeSubida: el tipo si está permitido (sin parámetros, en minúsculas); si no, octet-stream', () => {
    for (const t of TIPOS_PERMITIDOS) expect(tipoDeSubida(t)).toBe(t)
    expect(tipoDeSubida('text/plain;charset=UTF-8')).toBe('text/plain')
    expect(tipoDeSubida(' IMAGE/PNG ')).toBe('image/png')
    for (const t of ['', undefined, null, 'image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml',
      'application/xml', 'application/javascript', 'text/javascript', 'application/x-msdownload', 'image/svg+xml;x=image/png']) {
      expect(tipoDeSubida(t), String(t)).toBe('application/octet-stream')
    }
    for (const t of TIPOS_PERMITIDOS) expect(t).not.toMatch(/svg|html|javascript|^text\/xml$|^application\/xml$/)
  })

  it('el bucket acepta cada tipo permitido y rechaza los activos', async () => {
    for (const tipo of TIPOS_PERMITIDOS) {
      const { put } = await subir(miembro, 'tipo.bin', bytes(tipo), tipo)
      expect(put.status, tipo).toBe(200)
    }
    // Con parámetros (`;charset=`) tampoco: el navegador debe mandar tipoDeSubida(file.type).
    for (const tipo of ['image/svg+xml', 'application/xhtml+xml', 'text/xml', 'application/xml', 'text/html',
      'application/javascript', 'text/javascript', 'text/plain;charset=UTF-8']) {
      const { put } = await subir(miembro, 'activo.bin', bytes('<svg/>'), tipo)
      expect(put.ok, tipo).toBe(false)
      expect(await put.json(), tipo).toMatchObject({ statusCode: '415' })
    }
  })

  it('las listas de la migración (bucket y policy) y la del bucket vivo son TIPOS_PERMITIDOS', async () => {
    // Dos apariciones: allowed_mime_types del bucket y la defensa de la policy de insert.
    const listas = [...MIGRACION.matchAll(/array\[([\s\S]*?)\]/g)].map(l => [...l[1].matchAll(/'([^']*)'/g)].map(m => m[1]))
    expect(listas).toHaveLength(2)
    for (const l of listas) expect(l).toEqual([...TIPOS_PERMITIDOS])
    const { data, error } = await adminDb().storage.getBucket(BUCKET)
    expect(error).toBeNull()
    expect(data!.allowed_mime_types).toEqual([...TIPOS_PERMITIDOS])
    // Y la policy aplicada en la base lleva cada uno.
    const pol = psql(`select with_check from pg_policies where schemaname = 'storage' and policyname = 'kaze_captura_insert'`)
    for (const t of TIPOS_PERMITIDOS) expect(pol, t).toContain(`'${t}'`)
  })

  it('TUS (subida reanudable): pasa con un tipo permitido y el bucket rechaza uno activo', async () => {
    const tus = async (nombre: string, tipo: string) => {
      const p = `procesos/${procesoId}/${randomUUID()}/${nombre}`
      subidos.push(p)
      const b64 = (v: string) => Buffer.from(v).toString('base64')
      const crea = await fetch(`${API}/storage/v1/upload/resumable`, { method: 'POST', headers: { ...(await cabeceras(miembro)),
        'tus-resumable': '1.0.0', 'upload-length': '3',
        'upload-metadata': `bucketName ${b64(BUCKET)},objectName ${b64(p)},contentType ${b64(tipo)}` } })
      return { p, crea }
    }
    const ok = await tus('tus.pdf', 'application/pdf')
    expect(ok.crea.status).toBe(201)
    const parche = await fetch(ok.crea.headers.get('location')!, { method: 'PATCH', headers: { ...(await cabeceras(miembro)),
      'tus-resumable': '1.0.0', 'upload-offset': '0', 'content-type': 'application/offset+octet-stream' }, body: 'abc' })
    expect(parche.status).toBe(204)
    const { data, error } = await adminDb().storage.from(BUCKET).download(ok.p)
    expect(error).toBeNull()
    expect(await data!.text()).toBe('abc')
    const malo = await tus('tus.svg', 'image/svg+xml')
    expect(malo.crea.ok).toBe(false)
    expect(existe(malo.p)).toBe(false)
  })
})

describe('copiar no esquiva el bucket (la policy rechaza toda copia)', () => {
  // /object/copy no valida allowed_mime_types y deja fijar el content-type del destino: una copia
  // de un text/plain con un SVG dentro saldría servida como image/svg+xml. La app nunca copia.
  it('ninguna variante de copia entra, y no queda nada en el destino', async () => {
    const { path: origen, put } = await subir(miembro, 'origen.txt', bytes('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'text/plain')
    expect(put.status).toBe(200)
    const variantes = [
      {}, { copyMetadata: false }, { copyMetadata: true },
      { copyMetadata: false, metadata: { contentType: 'image/svg+xml' } },
      { copyMetadata: false, metadata: { mimetype: 'image/svg+xml' } },
      { metadata: { contentType: 'application/xhtml+xml' } },
      { copyMetadata: false, metadata: { contentType: 'application/pdf' } },
    ]
    for (const v of variantes) {
      const destino = `procesos/${procesoId}/${randomUUID()}/copia.pdf`
      const r = await fetch(`${API}/storage/v1/object/copy`, { method: 'POST',
        headers: { ...(await cabeceras(miembro)), 'content-type': 'application/json' },
        body: JSON.stringify({ bucketId: BUCKET, sourceKey: origen, destinationKey: destino, ...v }) })
      if (r.ok) subidos.push(destino)
      const cuerpo = await r.text()
      expect(r.ok, `${JSON.stringify(v)} ${cuerpo}`).toBe(false)
      expect(cuerpo, JSON.stringify(v)).toMatch(RLS)
      expect(existe(destino), JSON.stringify(v)).toBe(false)
    }
    const destino = `procesos/${procesoId}/${randomUUID()}/copia.txt`
    const js = await miembro.storage.from(BUCKET).copy(origen, destino)
    if (!js.error) subidos.push(destino)
    expect(js.error?.message).toMatch(RLS)
    expect(existe(destino)).toBe(false)
  })
})

describe('validación previa: falla sin llamar a Storage', () => {
  it('urlSubida: nombre vacío o de más de 200, procesoId que no es uuid', async () => {
    const malos: [string, string][] = [
      [randomUUID(), ''],
      [randomUUID(), '   '],
      [randomUUID(), 'a'.repeat(201)],
      ['no-es-uuid', 'a.pdf'],
      ['------------------------------------', 'a.pdf'],
      [randomUUID().toUpperCase(), 'a.pdf'],
      [randomUUID() + '/x', 'a.pdf'],
      ['../' + randomUUID(), 'a.pdf'],
    ]
    for (const [id, nombre] of malos) {
      const { espia, db } = storageEspia()
      await expect(urlSubida(db, id, nombre), `${id} · ${nombre}`).rejects.toThrow(/Datos inválidos/)
      expect(espia.llamadas).toBe(0)
    }
    // 200 justos sí pasan la validación (y llegan a Storage).
    const { espia, db } = storageEspia()
    await expect(urlSubida(db, randomUUID(), 'a'.repeat(196) + '.pdf')).rejects.toThrow(/Storage no debía/)
    expect(espia.llamadas).toBe(1)
  })

  it('urlDescarga: rutas fuera de procesos/, con traversal o con otra forma', async () => {
    const id = randomUUID(), sub = randomUUID()
    const malas = [
      '', 'otros/x.pdf', `procesos/${id}/../../otros/x.pdf`, `procesos/${id}/${sub}/../x.pdf`,
      `procesos/../${id}/${sub}/x.pdf`, `/procesos/${id}/${sub}/x.pdf`, `procesos/${id}/x.pdf`,
      `procesos/${id}/${sub}/x.pdf/y`, `procesos/${id}/${sub}/X.pdf`, `procesos/${id}/${sub}/x.pdf\n`,
      `procesos/${id}/${sub}/%2e%2e`, `procesos/${id}/${sub}/`, `procesos/no-es-uuid/${sub}/x.pdf`,
    ]
    for (const p of malas) {
      const { espia, db } = storageEspia()
      await expect(urlDescarga(db, p, 'x.pdf'), JSON.stringify(p)).rejects.toThrow(/Datos inválidos/)
      expect(espia.llamadas).toBe(0)
    }
    for (const nombre of ['', '  ', 'a'.repeat(201)]) {
      const { espia, db } = storageEspia()
      await expect(urlDescarga(db, `procesos/${id}/${sub}/x.pdf`, nombre)).rejects.toThrow(/Datos inválidos/)
      expect(espia.llamadas).toBe(0)
    }
  })
})

describe('no miembro (ajeno) y anónimo', () => {
  let path: string
  beforeAll(async () => {
    const r = await subir(miembro, 'privado.txt', bytes('secreto'), 'text/plain')
    expect(r.put.status).toBe(200)
    path = r.path
  })

  it('ajeno no consigue URL de subida ni de descarga', async () => {
    await expect(urlSubida(ajeno, procesoId, 'intruso.txt')).rejects.toThrow(RLS)
    await expect(urlDescarga(ajeno, path, 'privado.txt')).rejects.toThrow()
  })

  it('ajeno y anónimo no listan, no bajan, no suben, no mueven ni borran por la API de Storage', async () => {
    for (const [quien, db] of [['ajeno', ajeno], ['anon', anonDb()]] as const) {
      const s = db.storage.from(BUCKET)
      for (const prefijo of [`procesos/${procesoId}`, path.split('/').slice(0, 3).join('/')]) {
        const lista = await s.list(prefijo)
        expect(lista.error, `${quien} list ${prefijo}`).toBeNull()
        expect(lista.data, `${quien} list ${prefijo}`).toEqual([])
      }
      const baja = await s.download(path)
      expect(baja.data, quien).toBeNull()
      expect(baja.error, quien).not.toBeNull()
      const firma = await s.createSignedUrl(path, 60)
      expect(firma.error, quien).not.toBeNull()
      const intruso = `procesos/${procesoId}/${randomUUID()}/intruso.txt`
      const sube = await s.upload(intruso, bytes('x'), { contentType: 'text/plain' })
      if (!sube.error) subidos.push(intruso)   // si un defecto lo deja entrar, que no quede en el bucket
      expect(sube.error?.message, quien).toMatch(RLS)
      const robado = `procesos/${procesoId}/${randomUUID()}/robado.txt`
      const mueve = await s.move(path, robado)
      if (!mueve.error) subidos.push(robado)
      expect(mueve.error, quien).not.toBeNull()
      const borra = await s.remove([path])
      expect(borra.error, quien).toBeNull()
      expect(borra.data, quien).toEqual([])
    }
    // Sigue ahí, intacto.
    const { data, error } = await adminDb().storage.from(BUCKET).download(path)
    expect(error).toBeNull()
    expect(await data!.text()).toBe('secreto')
  })

  it('el bucket es privado: la URL pública no sirve el objeto', async () => {
    const { data } = anonDb().storage.from(BUCKET).getPublicUrl(path)
    const r = await fetch(data.publicUrl)
    expect(r.ok).toBe(false)
    const { data: b } = await adminDb().storage.getBucket(BUCKET)
    expect(b).toMatchObject({ public: false, file_size_limit: 25 * 1024 * 1024 })
  })
})

describe('escritura única: un miembro no reemplaza, no mueve ni borra lo subido', () => {
  it('ni repetir la URL (con o sin x-upsert), ni firmar con upsert, ni upload/update, ni borrar y volver a subir, ni mover', async () => {
    const { path, signedUrl, put } = await subir(miembro, 'anexo.pdf', bytes('original'), 'application/pdf')
    expect(put.status).toBe(200)
    const s = miembro.storage.from(BUCKET)
    const otra = bytes('falsificado')
    for (const extra of [{}, { 'x-upsert': 'true' }] as Record<string, string>[]) {
      const r = await fetch(signedUrl, { method: 'PUT', body: otra, headers: { 'content-type': 'application/pdf', ...extra } })
      expect(r.ok, JSON.stringify(extra)).toBe(false)
      expect(await r.json(), JSON.stringify(extra)).toMatchObject({ statusCode: '409' })
    }
    const firma = await s.createSignedUploadUrl(path, { upsert: true })
    expect(firma.error?.message).toMatch(RLS)
    const up = await s.upload(path, otra, { upsert: true, contentType: 'application/pdf' })
    expect(up.error?.message).toMatch(RLS)
    const upd = await s.update(path, otra, { contentType: 'application/pdf' })
    expect(upd.error?.message).toMatch(RLS)
    const borra = await s.remove([path])
    expect(borra.error).toBeNull()
    expect(borra.data).toEqual([])
    const otraVez = await s.upload(path, otra, { contentType: 'application/pdf' })
    expect(otraVez.error).toMatchObject({ statusCode: '409' })
    const destino = `procesos/${procesoId}/${randomUUID()}/movido.pdf`
    const mueve = await s.move(path, destino)
    if (!mueve.error) subidos.push(destino)
    expect(mueve.error).not.toBeNull()
    const { data, error } = await adminDb().storage.from(BUCKET).download(path)
    expect(error).toBeNull()
    expect(await data!.text()).toBe('original')
  })

  it('en storage.objects solo hay policies kaze_captura de select e insert (y la ruta es PATRON_RUTA)', () => {
    const r = spawnSync('docker', ['exec', 'supabase_db_cota', 'psql', '-U', 'postgres', '-d', 'postgres', '-At', '-F', '|',
      '-c', `select policyname, cmd, regexp_replace(coalesce(with_check, ''), '\\s+', ' ', 'g') from pg_policies
             where schemaname = 'storage' and tablename = 'objects' and policyname like 'kaze_captura%' order by 1`],
    { encoding: 'utf8' })
    if (r.error) throw r.error
    const filas = r.stdout.trim().split('\n').map(l => l.split('|'))
    expect(filas.map(f => [f[0], f[1]])).toEqual([['kaze_captura_insert', 'INSERT'], ['kaze_captura_select', 'SELECT']])
    // La expresión aplicada en la base es la de lib/data (la del with check y la del case).
    expect(filas[0][2].split(`'${PATRON_RUTA}'`).length - 1).toBe(2)
  })

  it('la migración usa PATRON_RUTA, tal cual, en cada sitio donde mira la ruta', () => {
    const usos = [...MIGRACION.matchAll(/'(\^procesos\/[^']*)'/g)].map(m => m[1])
    expect(usos).toHaveLength(2)
    for (const u of usos) expect(u).toBe(PATRON_RUTA)
    expect(new RegExp(PATRON_RUTA).source.replace(/\\\//g, '/')).toBe(PATRON_RUTA)
  })
})

describe('la base exige la forma de la ruta (aunque se salte lib/data)', () => {
  it('un miembro no sube fuera de procesos/<uuid>/<uuid>/<nombre>', async () => {
    const s = miembro.storage.from(BUCKET)
    const sub = randomUUID()
    const malas = [
      'suelto.txt', 'otros/x.txt', `procesos/${procesoId}/x.txt`, `procesos/${procesoId}/${sub}/X.txt`,
      `procesos/${procesoId}/${sub}/con espacio.txt`, `procesos/${procesoId}/${sub}/a/b.txt`,
      `procesos/${procesoId}/no-uuid/x.txt`, `procesos/${procesoId}/${sub}/-x.txt`,
      `procesos/${procesoId}/${sub}/x.extensionlarga`, `procesos/zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz/${sub}/x.txt`,
    ]
    for (const p of malas) {
      const r = await s.upload(p, bytes('x'), { contentType: 'text/plain' })
      if (!r.error) subidos.push(p)
      expect(r.error?.message, p).toMatch(RLS)
      const firma = await s.createSignedUploadUrl(p)
      expect(firma.error?.message, `firma ${p}`).toMatch(RLS)
    }
  })

  it('un miembro no sube bajo un proceso que no existe', async () => {
    await expect(urlSubida(miembro, randomUUID(), 'a.pdf')).rejects.toThrow(RLS)
    const p = `procesos/${randomUUID()}/${randomUUID()}/a.pdf`
    const r = await miembro.storage.from(BUCKET).upload(p, bytes('x'), { contentType: 'application/pdf' })
    if (!r.error) subidos.push(p)
    expect(r.error?.message).toMatch(RLS)
  })

  it('cada policy decide por sí sola (SQL directo, sin la de select de por medio)', async () => {
    // Por la API de Storage, la policy de select tapa a las otras: el insert lleva RETURNING y el
    // move/remove leen la fila. Aquí, como `authenticated` con el sub de cada uno y SIN leer filas
    // (insert sin returning, update/delete sin leer columnas), solo decide la policy del comando.
    const { path, put } = await subir(miembro, 'sql.txt', bytes('s'), 'text/plain')
    expect(put.status).toBe(200)
    const insertar = (nombre: string) => `insert into storage.objects (bucket_id, name) values ('${BUCKET}', '${nombre}')`
    const nueva = `procesos/${procesoId}/${randomUUID()}/sql.txt`

    // insert: ajeno no, ni aunque kaze.procesos se le abriera (la existencia del proceso no basta:
    // la policy lleva su propio es_miembro()); el miembro sí (control).
    expect(comoSql(ajenoId, insertar(nueva))).toMatch(/new row violates row-level security policy for table "objects"/)
    const procesosAbierto = [`create policy tmp_todos on kaze.procesos for select to authenticated using (true)`]
    const control = comoSql(ajenoId, `select count(*) as visibles from kaze.procesos where id = '${procesoId}'`, { previo: procesosAbierto })
    expect(control).toMatch(/^\s+1$/m)
    expect(comoSql(ajenoId, insertar(nueva), { previo: procesosAbierto })).toMatch(/new row violates row-level security policy for table "objects"/)
    expect(comoSql(miembroId, insertar(nueva))).toMatch(/^INSERT 0 1$/m)

    // Un nombre mal formado se rechaza por RLS, sin romper con un cast a uuid.
    for (const mal of [`procesos/zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz/${randomUUID()}/a.txt`, `procesos/x/${randomUUID()}/a.txt`,
      `procesos/${procesoId}x/${randomUUID()}/a.txt`, 'procesos//a.txt', 'a']) {
      const out = comoSql(miembroId, insertar(mal))
      expect(out, mal).toMatch(/new row violates row-level security policy for table "objects"/)
      expect(out, mal).not.toMatch(/invalid input syntax/)
    }

    // metadata: lo que Storage pasa a la comprobación de RLS (storage-api v1.65.1, comprobado):
    // upload directo y TUS → {mimetype, contentLength}; firmar una URL de subida → los de la PROPIA
    // petición de firma (supabase-js: application/json); copiar → TODO el metadata del origen (eTag,
    // size, lastModified…) más lo que pida el cliente. Solo las dos primeras formas entran.
    const conMetadata = (m: string) =>
      `insert into storage.objects (bucket_id, name, metadata) values ('${BUCKET}', '${nueva}', '${m}'::jsonb)`
    const entran = ['{"mimetype": "application/pdf", "contentLength": 3}', '{"mimetype": "application/json", "contentLength": 2}',
      '{"contentLength": 2}', '{}']
    for (const m of entran) expect(comoSql(miembroId, conMetadata(m)), m).toMatch(/^INSERT 0 1$/m)
    const noEntran = [
      '{"eTag": "\\"x\\"", "size": 4, "mimetype": "text/plain", "cacheControl": "max-age=3600", "lastModified": "2026-12-01T00:00:00Z", "contentLength": 4, "httpStatusCode": 200}',
      '{"mimetype": "text/plain", "contentType": "image/svg+xml", "contentLength": 4}',
      '{"mimetype": "image/svg+xml", "contentLength": 4}', '{"mimetype": "text/html", "contentLength": 4}',
      '{"mimetype": "text/plain;charset=UTF-8", "contentLength": 4}', '{"mimetype": "application/pdf", "cacheControl": "max-age=1"}',
      '[]', '"x"', 'null',
    ]
    for (const m of noEntran) {
      const out = comoSql(miembroId, conMetadata(m))
      expect(out, m).toMatch(/new row violates row-level security policy for table "objects"/)
    }

    // update y delete: nadie con sesión (escritura única). service_role, que se salta RLS, es el control.
    for (const sql of [`update storage.objects set metadata = '{}'::jsonb`, `delete from storage.objects`]) {
      const cmd = sql.split(' ')[0].toUpperCase()
      expect(comoSql(ajenoId, sql), sql).toMatch(new RegExp(`^${cmd} 0$`, 'm'))
      expect(comoSql(miembroId, `${sql} where name = '${path}'`), sql).toMatch(new RegExp(`^${cmd} 0$`, 'm'))
      expect(comoSql(miembroId, `${sql} where name = '${path}'`, { rol: 'service_role' }), sql).toMatch(new RegExp(`^${cmd} 1$`, 'm'))
    }
    // Todo fue en transacciones deshechas: el objeto sigue ahí.
    const { error } = await adminDb().storage.from(BUCKET).download(path)
    expect(error).toBeNull()
  })
})
