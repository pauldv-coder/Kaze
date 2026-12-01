import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { adminDb, anonDb, sesionDe, crearProcesoPrueba, limpiarProcesos, type DB } from './_captura'
import { urlSubida, urlDescarga, MAX_ARCHIVO } from '@/lib/data/procesos-archivos'

// Adjuntos de formatos (§4.4): bucket privado `kaze-captura`, URLs firmadas y policies sobre
// storage.objects con `kaze.es_miembro()` y la forma de la ruta exigidas POR LA BASE.
const BUCKET = 'kaze-captura'
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

let miembro: DB, ajeno: DB, procesoId: string
const subidos: string[] = []
beforeAll(async () => {
  ({ db: miembro } = await sesionDe('carmen@cota.test'))
  ;({ db: ajeno } = await sesionDe('ajeno@cota.test'))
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

async function subir(db: DB, nombre: string, cuerpo: Uint8Array<ArrayBuffer>) {
  const r = await urlSubida(db, procesoId, nombre)
  subidos.push(r.path)
  const put = await fetch(r.signedUrl, { method: 'PUT', body: cuerpo })
  return { ...r, put }
}

describe('urlSubida / urlDescarga: miembro', () => {
  it('sube por URL firmada y baja los mismos bytes con el nombre original', async () => {
    const cuerpo = bytes('fecha;monto\n2026-12-01;1500\n')
    const { path, signedUrl, put } = await subir(miembro, 'Formato conciliación.xlsx', cuerpo)
    // nombreArchivo: solo ASCII, en minúsculas; la extensión se conserva en minúsculas.
    expect(path).toMatch(new RegExp(`^procesos/${procesoId}/${UUID}/formato-conciliacion\\.xlsx$`))
    expect(signedUrl).toMatch(/^http/)
    expect(put.status, await put.clone().text()).toBe(200)

    const url = await urlDescarga(miembro, path, 'Formato conciliación.xlsx')
    const r = await fetch(url)
    expect(r.status).toBe(200)
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(cuerpo)
    const cd = r.headers.get('content-disposition') ?? ''
    expect(cd).toMatch(/^attachment/)
    // El nombre viaja codificado (RFC 5987 / percent-encoding); decodificado, es el original con tildes.
    expect(decodeURIComponent(cd)).toContain('Formato conciliación.xlsx')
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
    const r = await subir(miembro, 'privado.txt', bytes('secreto'))
    expect(r.put.status).toBe(200)
    path = r.path
  })

  it('ajeno no consigue URL de subida ni de descarga', async () => {
    await expect(urlSubida(ajeno, procesoId, 'intruso.txt')).rejects.toThrow()
    await expect(urlDescarga(ajeno, path, 'privado.txt')).rejects.toThrow()
  })

  it('ajeno y anónimo no listan, no bajan, no suben, no mueven ni borran por la API de Storage', async () => {
    for (const [quien, db] of [['ajeno', ajeno], ['anon', anonDb()]] as const) {
      const s = db.storage.from(BUCKET)
      const lista = await s.list(`procesos/${procesoId}`)
      expect(lista.data ?? [], quien).toEqual([])
      const sub = await s.list(path.split('/').slice(0, 3).join('/'))
      expect(sub.data ?? [], quien).toEqual([])
      const baja = await s.download(path)
      expect(baja.data, quien).toBeNull()
      expect(baja.error, quien).not.toBeNull()
      const firma = await s.createSignedUrl(path, 60)
      expect(firma.error, quien).not.toBeNull()
      const sube = await s.upload(`procesos/${procesoId}/${randomUUID()}/intruso.txt`, bytes('x'))
      expect(sube.error, quien).not.toBeNull()
      const mueve = await s.move(path, `procesos/${procesoId}/${randomUUID()}/robado.txt`)
      expect(mueve.error, quien).not.toBeNull()
      const borra = await s.remove([path])
      expect(borra.data ?? [], quien).toEqual([])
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

describe('la base exige la forma de la ruta (aunque se salte lib/data)', () => {
  it('un miembro no sube fuera de procesos/<uuid>/<uuid>/<nombre>', async () => {
    const s = miembro.storage.from(BUCKET)
    const sub = randomUUID()
    const malas = [
      'suelto.txt', 'otros/x.txt', `procesos/${procesoId}/x.txt`, `procesos/${procesoId}/${sub}/X.txt`,
      `procesos/${procesoId}/${sub}/con espacio.txt`, `procesos/${procesoId}/${sub}/a/b.txt`,
      `procesos/${procesoId}/no-uuid/x.txt`, `procesos/${procesoId}/${sub}/-x.txt`,
      `procesos/${procesoId}/${sub}/x.extensionlarga`,
    ]
    for (const p of malas) {
      const r = await s.upload(p, bytes('x'))
      if (!r.error) subidos.push(p)
      expect(r.error, p).not.toBeNull()
      const firma = await s.createSignedUploadUrl(p)
      expect(firma.error, `firma ${p}`).not.toBeNull()
    }
  })

  it('un miembro no sube bajo un proceso que no existe', async () => {
    await expect(urlSubida(miembro, randomUUID(), 'a.pdf')).rejects.toThrow()
    const p = `procesos/${randomUUID()}/${randomUUID()}/a.pdf`
    const r = await miembro.storage.from(BUCKET).upload(p, bytes('x'))
    if (!r.error) subidos.push(p)
    expect(r.error).not.toBeNull()
  })

  it('un miembro no mueve un objeto a una ruta fuera de forma', async () => {
    const { path, put } = await subir(miembro, 'mover.txt', bytes('m'))
    expect(put.status).toBe(200)
    const r = await miembro.storage.from(BUCKET).move(path, 'otros/mover.txt')
    if (!r.error) subidos.push('otros/mover.txt')
    expect(r.error).not.toBeNull()
  })
})
