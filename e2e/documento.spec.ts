import { test, expect, type Page, type Download } from '@playwright/test'
import {
  crearProcesoE2E, borrarProcesoE2E, borrarArchivosE2E, escribirDocumentoE2E, leerProcesoE2E, subirArchivoE2E, enviarConVoboE2E,
  aprobarTodosE2E, guardarComoOtroE2E,
} from './_datos'
import { entradasZip, leerEntradaZip, parrafosDocx, titulosDocx } from './_zip'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { ArchivoFormato, Version } from '@/lib/captura/tipos'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/* Task 6.3 · El documento Word y el .zip con anexos (ESCENARIOS §I, I1–I7). Corre contra `next start` (el build): el
   generador (`docx`) va en su propio chunk, que se busca en .next/static por una cadena que solo tiene esa librería.
   Cada grupo crea su proceso en `beforeAll` y lo borra (con sus archivos del bucket) en `afterAll`. */

/** Los chunks del build que traen la librería `docx` (sus nombres de archivo). */
function chunksDocx(): string[] {
  const raiz = path.resolve(process.cwd(), '.next/static/chunks')
  const out: string[] = []
  const recorrer = (dir: string) => {
    for (const n of readdirSync(dir)) {
      const p = path.join(dir, n)
      if (statSync(p).isDirectory()) recorrer(p)
      // Solo la librería escribe el espacio de nombres de WordprocessingML con el prefijo `w:` de sus elementos.
      else if (n.endsWith('.js') && readFileSync(p, 'utf8').includes('schemas.openxmlformats.org/wordprocessingml/2006/main')) out.push(n)
    }
  }
  if (existsSync(raiz)) recorrer(raiz)
  return out
}
const esChunkDocx = (url: string, chunks: string[]): boolean => chunks.some(c => new URL(url).pathname.endsWith('/' + c))

const modal = (page: Page) => page.getByRole('dialog', { name: 'Exportar documento del proceso' })
const cta = (page: Page) => page.getByRole('button', { name: 'Exportar documento' })
const word = (page: Page) => modal(page).getByRole('button', { name: 'Descargar Word', exact: true })
const conAnexos = (page: Page) => modal(page).getByRole('button', { name: 'Word con anexos (.zip)', exact: true })
const pestanaDiagrama = (page: Page) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: /^Diagrama/ })

async function abrir(page: Page, id: string) {
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeVisible()
  await cta(page).click()
  await expect(modal(page)).toBeVisible()
}

/** Descarga y devuelve los bytes, el nombre y lo que tardó desde el clic (ms). */
async function bajar(page: Page, boton: ReturnType<typeof word>): Promise<{ nombre: string; datos: Buffer; ms: number; d: Download }> {
  const t0 = Date.now()
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), boton.click()])
  const datos = readFileSync((await d.path())!)
  return { nombre: d.suggestedFilename(), datos, ms: Date.now() - t0, d }
}
const documentoXml = (docx: Buffer): string => leerEntradaZip(docx, 'word/document.xml')!.toString('utf8')

/* Todo escenario termina sin errores en la consola. */
let errores: string[] = []
test.beforeEach(async ({ page }) => {
  errores = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
})

type Doc = { versiones: { asis: Version } }

test.describe('la semilla', () => {
  let id: string
  let nombre: string
  const pdf = Buffer.from('%PDF-1.4\n% Formato de conciliación (e2e)\n%%EOF\n')
  test.beforeAll(async ({}, info) => {
    nombre = `E2E · Documento ${info.project.name}`
    id = await crearProcesoE2E(nombre)
    // Dos formatos con archivo: FT-CON-01 (ACT-06) está en el bucket; el de FT-CON-02 (ACT-05) ya no (su objeto no existe).
    const ruta = await subirArchivoE2E(id, 'conciliacion.pdf', pdf, 'application/pdf')
    const d = await leerProcesoE2E(id)
    const versiones = structuredClone(d.documento.versiones) as Doc['versiones']
    const a = (path: string, nombreArchivo: string, tamano: number): ArchivoFormato => ({ id: 'ar_' + nombreArchivo.replace(/\W/g, ''), path, nombre: nombreArchivo, tipo: 'application/pdf', tamano })
    versiones.asis.actividades.a_revisar.formatos[0].archivo = a(ruta, 'conciliacion.pdf', pdf.length)
    versiones.asis.actividades.a_registrar.formatos[0].archivo = a(`procesos/${id}/00000000-0000-4000-8000-000000000000/partidas.pdf`, 'partidas.pdf', 10)
    await escribirDocumentoE2E(id, { ...d.documento, versiones })
  })
  test.afterAll(async () => {
    if (!id) return
    await borrarArchivosE2E(id)
    await borrarProcesoE2E(id)
  })
  test.afterEach(() => { expect(errores).toEqual([]) })

  test('I1 · el generador de Word no se carga al abrir el proceso, solo al exportar', async ({ page }) => {
    const chunks = chunksDocx()
    expect(chunks.length, 'el build tiene un chunk con la librería docx').toBeGreaterThan(0)
    const pedidos: string[] = []
    page.on('request', r => pedidos.push(r.url()))
    await abrir(page, id)
    await expect(word(page)).toBeVisible()
    await page.waitForLoadState('networkidle')
    expect(pedidos.filter(u => esChunkDocx(u, chunks))).toEqual([])
    // Tampoco en la línea de tiempo de recursos del navegador.
    const recursos = await page.evaluate(() => performance.getEntriesByType('resource').map(e => e.name))
    expect(recursos.filter(u => esChunkDocx(u, chunks))).toEqual([])
    // Al exportar sí se pide (lo que prueba que la búsqueda reconoce el chunk).
    await bajar(page, word(page))
    expect(pedidos.filter(u => esChunkDocx(u, chunks)).length).toBeGreaterThan(0)
  })

  test('I2 · el modal: papel, una hoja por fase, «Antes de exportar» y los dos botones', async ({ page }) => {
    await abrir(page, id)
    const m = modal(page)
    await expect(m.getByText(/Un documento Word de As-Is v1 que cuenta el proceso como un relato/)).toBeVisible()
    await expect(m.getByText(/^8 actividades en 3 fases · 2 formatos \(2 con archivo\) · \d+ referencias?$/)).toBeVisible()
    const papel = m.getByRole('group', { name: 'Tamaño de página' })
    await expect(papel.getByRole('button', { name: 'Carta' })).toHaveAttribute('aria-pressed', 'true')
    await expect(papel.getByRole('button', { name: 'A4' })).toHaveAttribute('aria-pressed', 'false')
    await papel.getByRole('button', { name: 'A4' }).click()
    await expect(papel.getByRole('button', { name: 'A4' })).toHaveAttribute('aria-pressed', 'true')
    await expect(papel.getByRole('button', { name: 'Carta' })).toHaveAttribute('aria-pressed', 'false')
    await expect(m.getByRole('checkbox', { name: /Agregar una hoja por fase con el diagrama ampliado/ })).toBeVisible()
    await expect(m.getByRole('heading', { name: 'Antes de exportar' })).toBeVisible()
    await expect(m.locator('.doc-notas li').filter({ hasText: /«por confirmar»/ })).toHaveCount(1)
    await expect(word(page)).toBeVisible()
    await expect(conAnexos(page)).toBeVisible()
    await expect(m.getByText('Si al abrirlo Word pregunta si actualiza los campos, acepta: así el contenido muestra los números de página.')).toBeVisible()
    // Esc cierra y el foco vuelve al CTA.
    await page.keyboard.press('Escape')
    await expect(modal(page)).toBeHidden()
    await expect(cta(page)).toBeFocused()
  })

  test('I3 · el Word de la semilla baja en menos de 5 s, con sus secciones', async ({ page }) => {
    await abrir(page, id)
    const r = await bajar(page, word(page))
    console.log('Word de la semilla: ' + r.ms + ' ms')
    expect(r.ms).toBeLessThan(5000)
    expect(r.nombre).toBe(`PR-CON-01 ${nombre} - As-Is v1.docx`)
    const xml = documentoXml(r.datos)
    expect(titulosDocx(xml).filter(t => t.startsWith('1 '))).toEqual([
      '1 1. Objetivo', '1 2. Alcance', '1 3. SIPOC', '1 4. Diagrama del proceso', '1 5. El proceso paso a paso', '1 6. Anexos', '1 7. Referencias',
    ])
    // El diagrama entra como imagen (la hoja horizontal y, por defecto, una por fase si no se lee).
    expect((xml.match(/<w:drawing>/g) || []).length).toBeGreaterThan(4)
    await expect(modal(page).getByRole('status').filter({ hasText: `Archivo entregado: PR-CON-01 ${nombre} - As-Is v1.docx.` })).toBeVisible()
    await expect(word(page)).toBeFocused()
  })

  test('I3 · el .zip en A4 lleva el documento y la carpeta Anexos; el archivo que ya no está se avisa', async ({ page }) => {
    await abrir(page, id)
    await modal(page).getByRole('group', { name: 'Tamaño de página' }).getByRole('button', { name: 'A4' }).click()
    const r = await bajar(page, conAnexos(page))
    const base = `PR-CON-01 ${nombre} - As-Is v1`
    expect(r.nombre).toBe(base + '.zip')
    expect(entradasZip(r.datos).map(e => e.nombre)).toEqual([base + '.docx', 'Anexos/Anexo 02 - FT-CON-01 conciliacion.pdf'])
    expect(leerEntradaZip(r.datos, 'Anexos/Anexo 02 - FT-CON-01 conciliacion.pdf')).toEqual(pdf)
    const docx = leerEntradaZip(r.datos, base + '.docx')!
    const xml = documentoXml(docx)
    // A4: 11906 × 16838 DXA.
    expect(xml).toContain('w:w="11906"')
    expect(xml).toContain('w:h="16838"')
    const parrafos = parrafosDocx(xml)
    expect(parrafos).toContain('Formatos que se usan en los pasos. Los archivos van en la carpeta «Anexos», junto a este documento.')
    expect(parrafos).toContain('Anexo 02 - FT-CON-01 conciliacion.pdf')
    await expect(modal(page).getByRole('status').filter({ hasText: `Archivo entregado: ${base}.zip. 1 archivo adjunto no se pudo traer y no va en el .zip.` })).toBeVisible()
  })

  test('I5 · si no carga el generador, lo dice y se puede reintentar', async ({ page }) => {
    const chunks = chunksDocx()
    expect(chunks.length).toBeGreaterThan(0)
    await page.route(u => esChunkDocx(u.toString(), chunks), r => r.abort())
    await abrir(page, id)
    await word(page).click()
    const alerta = modal(page).getByRole('alert')
    await expect(alerta).toHaveText(/^No se pudo cargar el generador de Word\. Revisa tu conexión y vuelve a intentarlo\./)
    const reintentar = alerta.getByRole('button', { name: 'Reintentar' })
    await expect(reintentar).toBeVisible()
    // La red vuelve: «Reintentar» baja el Word.
    await page.unrouteAll({ behavior: 'wait' })
    errores = errores.filter(e => !/docx|chunk|Failed to load|ERR_FAILED/i.test(e))
    const r = await bajar(page, reintentar)
    expect(r.nombre).toBe(`PR-CON-01 ${nombre} - As-Is v1.docx`)
    await expect(modal(page).getByRole('alert')).toHaveCount(0)
    // El foco no cae al body: queda en «Descargar Word».
    await expect(word(page)).toBeFocused()
    errores = errores.filter(e => !/docx|chunk|Failed to load|ERR_FAILED/i.test(e))
  })
})

test.describe('con errores en el diagrama', () => {
  let id: string
  test.beforeAll(async ({}, info) => {
    id = await crearProcesoE2E(`E2E · Documento con errores ${info.project.name}`)
    const d = await leerProcesoE2E(id)
    const versiones = structuredClone(d.documento.versiones) as Doc['versiones']
    versiones.asis.actividades.a_registrar.nombre = ''   // una tarea sin nombre: error del diagrama
    await escribirDocumentoE2E(id, { ...d.documento, versiones })
  })
  test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })
  test.afterEach(() => { expect(errores).toEqual([]) })

  test('I4 · no baja; el aviso lista los errores y «Ver en el diagrama» muestra el diagrama', async ({ page }) => {
    let descargas = 0
    page.on('download', () => { descargas += 1 })
    await abrir(page, id)
    const m = modal(page)
    const bloqueo = m.locator('.doc-bloqueo')
    await expect(bloqueo).toBeVisible({ timeout: 30_000 })
    await expect(bloqueo.getByText(/^No se puede exportar: el diagrama tiene un error\./)).toBeVisible()
    await expect(bloqueo.locator('.revd__i--error')).toHaveCount(1)
    // Este proceso no tiene archivos: solo «Descargar Word».
    await expect(conAnexos(page)).toHaveCount(0)
    for (const b of [word(page)]) {
      await expect(b).toHaveAttribute('aria-disabled', 'true')
      const desc = await b.getAttribute('aria-describedby')
      expect(desc).toBeTruthy()
      await expect(page.locator('#' + desc!.split(' ')[0])).toHaveText(/el diagrama tiene un error/)
    }
    // Apagado con aria-disabled (sigue enfocable): el clic llega y no hace nada.
    await word(page).click({ force: true })
    await page.waitForTimeout(1500)
    expect(descargas).toBe(0)
    await expect(word(page)).toBeFocused()
    await expect(m.locator('.doc-notas')).toHaveCount(0)

    await m.getByRole('button', { name: 'Ver en el diagrama' }).click()
    await expect(modal(page)).toBeHidden()
    await expect(pestanaDiagrama(page)).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.lienzo')).toBeVisible()
    await expect(page.locator('.lienzo')).toBeInViewport()
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true)
  })
})

test.describe('una versión aprobada', () => {
  let id: string
  let objetivoAprobado: string
  test.beforeAll(async ({}, info) => {
    id = await crearProcesoE2E(`E2E · Documento aprobado ${info.project.name}`)
    objetivoAprobado = String((await leerProcesoE2E(id)).documento.objetivo)
    await aprobarTodosE2E(await enviarConVoboE2E(id))
    // Después de aprobar, la ficha sigue editándose (§5.4): el Word de la versión aprobada sale de la fotografía.
    await guardarComoOtroE2E(id, { objetivo: 'Un objetivo escrito después de aprobar' })
  })
  test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })
  test.afterEach(() => { expect(errores).toEqual([]) })

  test('I6 · portada con aprobaciones y «Elaboró», y «8. Control de cambios» con sus cargos', async ({ page }) => {
    await abrir(page, id)
    const r = await bajar(page, word(page))
    const xml = documentoXml(r.datos)
    const p = parrafosDocx(xml)
    // Portada: estado con la fecha, quién elaboró (quien envió: la semilla no tiene a nadie que «elabora») y las aprobaciones.
    const i = p.indexOf('Estado')
    expect(p[i + 1]).toMatch(/^Aprobado el \d{1,2} [a-z]+ \d{4}$/)
    expect(p[p.indexOf('Elaboró') + 1]).toBe('Carmen Vidal')
    expect(p).toContain('Aprobaciones')
    const tabla = p.slice(p.indexOf('Aprobaciones'), p.indexOf('Generado con Kaze · Captura de procesos.'))
    expect(tabla.slice(0, 5)).toEqual(['Aprobaciones', 'Etapa', 'Nombre', 'Decisión', 'Fecha'])
    expect(tabla.slice(5, 9)).toEqual(['Visto bueno', 'Marta Ríos · Analista contable', 'Dio su visto bueno', expect.stringMatching(/^\d{1,2} [a-z]+ \d{4}$/)])
    expect(tabla.slice(9, 13)).toEqual(['Aprobación', 'Rosa Álvarez · Jefe de contabilidad', 'Aprobó', expect.stringMatching(/^\d{1,2} [a-z]+ \d{4}$/)])
    // Control de cambios.
    expect(titulosDocx(xml)).toContain('1 8. Control de cambios')
    const c = p.slice(p.lastIndexOf('8. Control de cambios'))
    expect(c.slice(1, 4)).toEqual(['Versión', 'Fecha', 'Descripción'])
    expect(c[4]).toBe('As-Is v1')
    expect(c[6]).toBe('Aprobada por Rosa Álvarez (Jefe de contabilidad), con el visto bueno de Marta Ríos (Analista contable)')
    // La ficha es la de la fotografía, no la que se editó después.
    expect(p).toContain(objetivoAprobado)
    expect(p).not.toContain('Un objetivo escrito después de aprobar')
  })
})

test.describe('un proceso grande', () => {
  let id: string
  test.beforeAll(async ({}, info) => {
    const nombre = `E2E · Documento grande ${info.project.name}`
    id = await crearProcesoE2E(nombre)
    const crudo = JSON.parse(readFileSync(path.resolve(process.cwd(), 'reference/captura/ejemplos/grande.json'), 'utf8'))
    const doc = documentoDesdePrototipo(crudo, {})
    doc.nombre = nombre
    await escribirDocumentoE2E(id, doc)
  })
  test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })
  test.afterEach(() => { expect(errores).toEqual([]) })

  test('I7 · grande.json (35 actividades) exporta sin errores, con una hoja por fase', async ({ page }) => {
    test.setTimeout(120_000)
    await abrir(page, id)
    const m = modal(page)
    await expect(m.getByText(/^35 actividades en \d+ fases/)).toBeVisible()
    const porFase = m.getByRole('checkbox', { name: /Agregar una hoja por fase/ })
    await porFase.check()
    const r = await bajar(page, word(page))
    console.log('Word de grande.json: ' + r.ms + ' ms')
    const xml = documentoXml(r.datos)
    const titulos = titulosDocx(xml)
    expect(titulos).toContain('1 5. El proceso paso a paso')
    expect(titulos.filter(t => /^3 ACT-\d+ · /.test(t))).toHaveLength(35)
    expect(titulos.filter(t => /^2 4\.\d+ /.test(t)).length).toBeGreaterThan(1)
    await expect(m.getByRole('alert')).toHaveCount(0)
    await expect(m.getByRole('status').filter({ hasText: /^Archivo entregado: / })).toBeVisible()
  })
})
