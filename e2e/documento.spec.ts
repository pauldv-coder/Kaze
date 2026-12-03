import { test, expect, type Page, type Download } from '@playwright/test'
import {
  crearProcesoE2E, borrarProcesoE2E, borrarArchivosE2E, escribirDocumentoE2E, leerProcesoE2E, subirArchivoE2E, enviarConVoboE2E,
  aprobarTodosE2E, guardarComoOtroE2E, idDeAccion, abrirSolicitudSinRevE2E,
} from './_datos'
import { entradasZip, leerEntradaZip, parrafosDocx, titulosDocx } from './_zip'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import type { ArchivoFormato, Version } from '@/lib/captura/tipos'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

/* Task 6.3 · El documento Word y el .zip con anexos (ESCENARIOS §I, I1–I7). Corre contra `next start` (el build): el
   generador (`docx`) va en su propio chunk, que se busca en .next/static por una cadena que solo tiene esa librería.
   Cada grupo crea su proceso (en `beforeAll`, o en `beforeEach` si tiene más de un escenario: ver abajo) y lo borra con
   sus archivos del bucket. */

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

/** Nada se sale a lo ancho (también a 400 px, el proyecto móvil): ni la página ni el modal, cuya caja recorta lo que
 *  se sale (`overflow: hidden`) y cuyo cuerpo lo desplazaría de lado. */
async function sinDesborde(page: Page) {
  expect(await page.evaluate(() => {
    const sale = (sel: string) => { const el = document.querySelector(sel); return !!el && el.scrollWidth > el.clientWidth }
    return { pagina: document.documentElement.scrollWidth > window.innerWidth, caja: sale('.modal__caja'), cuerpo: sale('.modal__cuerpo'), pie: sale('.modal__pie') }
  })).toEqual({ pagina: false, caja: false, cuerpo: false, pie: false })
}

async function abrir(page: Page, id: string) {
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeVisible()
  await cta(page).click()
  await expect(modal(page)).toBeVisible()
  await sinDesborde(page)
}

/** Los Web Workers de la página, controlados desde el test (un `Worker` propio, instalado antes que la página):
 *  - `retener()`: lo que la página manda a los workers que ya existen se guarda sin enviar hasta `soltar()`. Con el
 *    del editor, su revisión «todavía se calcula» y el editor sigue mostrando la anterior.
 *  - `retenerNuevos()`: lo mismo con los que se creen desde ahora (hasta `soltar()`).
 *  - `fallar(n)`: los n workers siguientes que se creen contestan a cada pedido `{ ok: false }`, sin calcular.
 *  - `creados()` y `recibidos()`: los workers creados y las respuestas que llegaron. */
interface WorkersE2E { retener(): void; retenerNuevos(): void; soltar(): void; fallar(n: number): void; creados(): number; recibidos(): number }
async function controlarWorkers(page: Page) {
  await page.addInitScript(() => {
    // Sin campos de clase: la función viaja como texto (`toString`) y un helper del transpilador no existiría allí.
    const W = window.Worker
    const estado = new Map<Worker, { retenido: unknown[][] | null; falla: boolean }>()
    let porFallar = 0
    let recibidos = 0
    let nuevosRetenidos = false
    class Controlado extends W {
      constructor(url: string | URL, op?: WorkerOptions) {
        super(url, op)
        estado.set(this, { retenido: nuevosRetenidos ? [] : null, falla: porFallar > 0 })
        if (porFallar > 0) porFallar -= 1
        this.addEventListener('message', () => { recibidos += 1 })
      }
      postMessage(...a: unknown[]): void {
        const e = estado.get(this)
        if (e?.retenido) { e.retenido.push(a); return }
        if (e?.falla) {
          const id = (a[0] as { id?: number } | null)?.id ?? 0
          setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id, ok: false, error: 'falla de prueba' } })), 0)
          return
        }
        ;(W.prototype.postMessage as (...x: unknown[]) => void).apply(this, a)
      }
    }
    window.Worker = Controlado
    const control: WorkersE2E = {
      retener: () => { estado.forEach(e => { e.retenido = e.retenido ?? [] }) },
      retenerNuevos: () => { nuevosRetenidos = true },
      soltar: () => { nuevosRetenidos = false; estado.forEach((e, w) => { const r = e.retenido; e.retenido = null; r?.forEach(a => w.postMessage(...(a as [unknown]))) }) },
      fallar: n => { porFallar = n },
      creados: () => estado.size,
      recibidos: () => recibidos,
    }
    ;(window as unknown as { __kzWorkers: WorkersE2E }).__kzWorkers = control
  })
  const llamar = (que: keyof WorkersE2E, n?: number) => page.evaluate(([q, x]) => {
    const c = (window as unknown as { __kzWorkers: WorkersE2E }).__kzWorkers
    return q === 'fallar' ? (c.fallar(x as number), 0) : q === 'creados' ? c.creados() : q === 'recibidos' ? c.recibidos() : (c[q](), 0)
  }, [que, n] as const)
  return {
    retener: () => llamar('retener'), retenerNuevos: () => llamar('retenerNuevos'), soltar: () => llamar('soltar'), fallar: (n: number) => llamar('fallar', n),
    creados: () => llamar('creados'), recibidos: () => llamar('recibidos'),
  }
}

/** Retiene la llamada a la acción `nombre` (POST con `next-action`, el id del manifiesto del build) hasta `soltar()`. */
async function retenerAccion(page: Page, nombre: string) {
  const accion = idDeAccion(nombre)
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  const estado = { retenidas: 0, soltar: () => soltar() }
  await page.route(u => u.pathname.startsWith('/procesos/'), async route => {
    if (route.request().method() !== 'POST' || route.request().headers()['next-action'] !== accion) return route.fallback()
    estado.retenidas++
    await suelto
    await route.continue()
  })
  return estado
}

/* El editor, para el escenario de la copia que se exporta (I1 de la revisión de 6.2+6.3). */
const tituloFicha = (page: Page) => page.locator('.ficha__t')
async function irA(page: Page, rotulo: string) {
  if ((page.viewportSize()?.width ?? 1280) > 860) await page.getByRole('navigation', { name: 'Actividades por caracterizar' }).locator('.lf__i').filter({ hasText: rotulo.split(' · ')[1] }).click()
  else await page.getByRole('combobox', { name: 'Actividad', exact: true }).selectOption({ label: rotulo })
  await expect(tituloFicha(page)).toHaveText(rotulo.split(' · ')[1])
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
/* …y sin desborde a lo ancho, con el modal en el estado en que quedó (fix round 1, M7c). */
test.afterEach(async ({ page }) => { await sinDesborde(page) })

type Doc = { versiones: { asis: Version } }

/* Los grupos con más de un escenario crean su proceso en cada uno (`beforeEach`): así el editor se abre antes de 10 s
   desde la última escritura, cuando el indicador dice «Guardado · ahora». Entre 10 y 60 s dice «hace N s», con el
   segundo exacto, y si entre el render del servidor y la hidratación cambia de segundo, React avisa del texto distinto
   (#418, anotado en los informes de la 6.3 y de su ronda 1): un escenario que tardaba en llegar ahí (o con una ruta
   interceptada, que hace la carga más lenta) fallaba por la consola sin que su comportamiento tuviera nada que ver. */
test.describe('la semilla', () => {
  let id: string
  let nombre: string
  const pdf = Buffer.from('%PDF-1.4\n% Formato de conciliación (e2e)\n%%EOF\n')
  test.beforeEach(async ({}, info) => {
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
  test.afterEach(() => { expect(errores).toEqual([]) })
  test.afterEach(async () => {
    if (!id) return
    await borrarArchivosE2E(id)
    await borrarProcesoE2E(id)
  })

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

test.describe('la revisión del documento: reintentar, cerrar y una copia que cambia', () => {
  let id: string
  let nombre: string
  test.beforeEach(async ({}, info) => {
    nombre = `E2E · Documento reintentar ${info.project.name}`
    id = await crearProcesoE2E(nombre)
  })
  test.afterEach(() => { expect(errores).toEqual([]) })
  test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

  test('I5 · si no se pudo revisar el diagrama del documento, no baja; «Reintentar» lo vuelve a calcular', async ({ page }) => {
    const w = await controlarWorkers(page)
    await page.goto(`/procesos/${id}`)
    await expect(page.getByLabel('Objetivo', { exact: true })).toBeVisible()
    await expect.poll(() => w.creados()).toBeGreaterThan(0)   // el del editor
    // El worker que crea el modal (el diagrama y la revisión de la copia que se exporta) contesta con un fallo.
    await w.fallar(1)
    await cta(page).click()
    const m = modal(page)
    const alerta = m.getByRole('alert').filter({ hasText: 'No se pudo revisar el diagrama' })
    await expect(alerta).toHaveText(/^No se pudo revisar el diagrama: mientras tanto no se puede exportar el proceso\./)
    await expect(word(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(word(page)).toHaveAccessibleDescription('No se pudo revisar el diagrama: mientras tanto no se puede exportar el proceso.')
    let descargas = 0
    page.on('download', () => { descargas += 1 })
    await word(page).click({ force: true })
    await page.waitForTimeout(1000)
    expect(descargas).toBe(0)
    // «Reintentar» vuelve a calcular (un worker nuevo); el foco pasa a «Descargar Word», que ya baja.
    await alerta.getByRole('button', { name: 'Reintentar' }).click()
    await expect(word(page)).toBeFocused()
    await expect(m.getByRole('alert')).toHaveCount(0)
    await expect(word(page)).not.toHaveAttribute('aria-disabled')
    const r = await bajar(page, word(page))
    expect(r.nombre).toBe(`PR-CON-01 ${nombre} - As-Is v1.docx`)
    errores = errores.filter(e => !/falla de prueba/.test(e))
  })

  test('cerrar el modal mientras se arma el Word no baja nada', async ({ page }) => {
    const chunks = chunksDocx()
    expect(chunks.length).toBeGreaterThan(0)
    let soltar!: () => void
    const suelto = new Promise<void>(r => { soltar = r })
    let pedidos = 0
    await page.route(u => esChunkDocx(u.toString(), chunks), async r => { pedidos++; await suelto; await r.continue() })
    let descargas = 0
    page.on('download', () => { descargas += 1 })
    await abrir(page, id)
    await word(page).click()
    await expect.poll(() => pedidos).toBeGreaterThan(0)
    await expect(modal(page).locator('.pensando')).toHaveText('Cargando el generador de Word…')
    await page.keyboard.press('Escape')
    await expect(modal(page)).toBeHidden()
    const respuesta = page.waitForResponse(r => esChunkDocx(r.url(), chunks))
    soltar()
    await respuesta
    // Lo que tarda en armarse el Word de la semilla (~1 s), con margen.
    await page.waitForTimeout(4000)
    expect(descargas).toBe(0)
  })

  test('I4 · si con el modal abierto la versión pasa a revisión, se espera a revisar la copia de su fotografía', async ({ page }) => {
    test.skip(!idDeAccion('guardarProcesoAction'), 'sin manifiesto del build (correr contra `next start`)')
    const w = await controlarWorkers(page)
    const guardado = await retenerAccion(page, 'guardarProcesoAction')
    await page.goto(`/procesos/${id}?tab=actividades&sub=caracterizar`)
    await expect(tituloFicha(page)).toBeVisible()
    // Un cambio en la versión sale a guardarse (retenido) y, mientras tanto, otra persona la envía a revisión.
    await page.getByLabel('Departamento', { exact: true }).fill('Tesorería')
    await page.getByLabel('Departamento', { exact: true }).press('Tab')
    await expect.poll(() => guardado.retenidas).toBe(1)
    await abrirSolicitudSinRevE2E(id)
    await cta(page).click()
    await expect(word(page)).not.toHaveAttribute('aria-disabled')   // la copia viva, revisada
    // Lo que se calcule desde aquí queda retenido, y la fotografía también.
    await w.retenerNuevos()
    const foto = await retenerAccion(page, 'fotografiaSolicitudAction')
    guardado.soltar()
    // El guardado vuelve con `bloqueada`: el editor adopta la versión en revisión, con el modal abierto.
    await expect(word(page)).toHaveAccessibleDescription('Trayendo la versión enviada…')
    await expect.poll(() => foto.retenidas).toBe(1)
    foto.soltar()
    // Con la fotografía, la copia es otra: hasta revisarla, nada (no la revisión de la copia de antes).
    await expect(word(page)).toHaveAccessibleDescription('Revisando el diagrama…')
    await expect(word(page)).toHaveAttribute('aria-disabled', 'true')
    await w.soltar()
    await expect(word(page)).not.toHaveAttribute('aria-disabled')
    // Sale de la fotografía (la de esta solicitud se escribió vacía: sin nombre ni código).
    const r = await bajar(page, word(page))
    expect(r.nombre).toBe('Proceso - As-Is v1.docx')
  })
})

test.describe('la copia que se exporta', () => {
  let id: string
  test.beforeAll(async ({}, info) => { id = await crearProcesoE2E(`E2E · Documento copia ${info.project.name}`) })
  test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })
  test.afterEach(() => { expect(errores).toEqual([]) })

  test('I4 · la puerta es la revisión de la copia que se exporta, no la del editor (que aún no llega)', async ({ page }) => {
    const w = await controlarWorkers(page)
    await page.goto(`/procesos/${id}?tab=actividades&sub=caracterizar`)
    await expect(tituloFicha(page)).toBeVisible()
    // La revisión del editor llegó (sin errores) y desde aquí lo que se le pide queda retenido: sigue mostrando esa.
    await expect.poll(() => w.recibidos()).toBeGreaterThan(0)
    await w.retener()
    // Una decisión sin caminos: errores del diagrama que la revisión del editor todavía no ve.
    await irA(page, 'ACT-07 · Enviar informe de conciliación al cliente')
    const decision = page.locator('article.ficha').getByRole('region', { name: 'Decisión', exact: true })
    await decision.getByRole('button', { name: '+ Agregar decisión' }).click()
    await decision.getByRole('form', { name: 'Editar decisión' }).getByLabel('¿Qué se decide?').fill('¿El cliente pidió el informe en PDF?')
    await decision.getByRole('form', { name: 'Editar decisión' }).getByLabel('¿Qué se decide?').press('Enter')
    await expect(decision.locator('.kz-dec__q')).toHaveText(['¿El cliente pidió el informe en PDF?'])
    await expect(pestanaDiagrama(page).locator('.tab__alerta')).toHaveCount(0)

    let descargas = 0
    page.on('download', () => { descargas += 1 })
    await cta(page).click()
    const m = modal(page)
    const bloqueo = m.locator('.doc-bloqueo')
    await expect(bloqueo).toBeVisible({ timeout: 30_000 })
    await expect(bloqueo.getByText(/^No se puede exportar: el diagrama tiene \d+ errores\./)).toBeVisible()
    await expect(bloqueo.locator('.revd__i--error').filter({ hasText: '¿El cliente pidió el informe en PDF?' }).first()).toBeVisible()
    await expect(word(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(word(page)).toHaveAccessibleDescription(/^No se puede exportar: el diagrama tiene \d+ errores\.$/)
    await word(page).click({ force: true })
    await page.waitForTimeout(1500)
    expect(descargas).toBe(0)
    // Cuando la del editor llega, dice lo mismo.
    await w.soltar()
    await expect(pestanaDiagrama(page).locator('.tab__alerta')).toHaveCount(1)
    await expect(word(page)).toHaveAttribute('aria-disabled', 'true')
  })
})

test.describe('una versión en revisión', () => {
  let id: string
  let objetivoEnviado: string
  test.beforeEach(async ({}, info) => {
    id = await crearProcesoE2E(`E2E · Documento en revisión ${info.project.name}`)
    objetivoEnviado = String((await leerProcesoE2E(id)).documento.objetivo)
    await enviarConVoboE2E(id)
    // La ficha se sigue editando con la versión en revisión (§5.4): el Word sale de la fotografía de la solicitud abierta.
    await guardarComoOtroE2E(id, { objetivo: 'Un objetivo escrito después de enviar' })
  })
  test.afterEach(() => { expect(errores).toEqual([]) })
  test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

  test('I6 · mientras llega la versión enviada los botones esperan; el Word sale de su fotografía', async ({ page }) => {
    test.skip(!idDeAccion('fotografiaSolicitudAction'), 'sin manifiesto del build (correr contra `next start`)')
    const foto = await retenerAccion(page, 'fotografiaSolicitudAction')
    await abrir(page, id)
    await expect.poll(() => foto.retenidas).toBe(1)
    await expect(word(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(word(page)).toHaveAccessibleDescription('Trayendo la versión enviada…')
    foto.soltar()
    await expect(word(page)).not.toHaveAttribute('aria-disabled')
    const r = await bajar(page, word(page))
    const p = parrafosDocx(documentoXml(r.datos))
    expect(p[p.indexOf('Estado') + 1]).toBe('En revisión')
    expect(p).toContain(objetivoEnviado)
    expect(p).not.toContain('Un objetivo escrito después de enviar')
  })

  test('I6 · si la versión enviada no llega, lo dice y no baja; al volver a abrir el documento, sí', async ({ page }) => {
    const accion = idDeAccion('fotografiaSolicitudAction')
    test.skip(!accion, 'sin manifiesto del build (correr contra `next start`)')
    const esAccion = (q: { method(): string; headers(): Record<string, string> }) => q.method() === 'POST' && q.headers()['next-action'] === accion
    // Sin red.
    await page.route(u => u.pathname.startsWith('/procesos/'), r => (esAccion(r.request()) ? r.abort() : r.fallback()))
    await abrir(page, id)
    const m = modal(page)
    const sinRed = 'No se pudo traer la versión enviada. Revisa tu conexión y vuelve a abrir el documento.'
    await expect(m.getByRole('alert')).toHaveText(sinRed)
    await expect(word(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(word(page)).toHaveAccessibleDescription(sinRed)
    await sinDesborde(page)
    await page.keyboard.press('Escape')
    await page.unrouteAll({ behavior: 'wait' })
    errores = errores.filter(e => !/Failed to load|Failed to fetch|ERR_FAILED/i.test(e))
    // La solicitud ya no está (la acción responde `{ ok: false }`): se le pregunta por otra que no existe.
    await page.route(u => u.pathname.startsWith('/procesos/'), r => (esAccion(r.request())
      ? r.continue({ postData: JSON.stringify(['00000000-0000-4000-8000-000000000000']) }) : r.fallback()))
    await cta(page).click()
    const yaNo = 'La versión enviada ya no está. Vuelve a abrir el documento.'
    await expect(m.getByRole('alert')).toHaveText(yaNo)
    await expect(word(page)).toHaveAccessibleDescription(yaNo)
    await page.keyboard.press('Escape')
    await page.unrouteAll({ behavior: 'wait' })
    // Con todo en orden, al volver a abrir ya se puede.
    await cta(page).click()
    await expect(m.getByRole('alert')).toHaveCount(0)
    await expect(word(page)).not.toHaveAttribute('aria-disabled')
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
