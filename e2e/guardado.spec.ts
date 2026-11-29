import { test, expect, type Page, type Request } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, leerProcesoE2E, guardarComoOtroE2E, crearTobeE2E, idDeAccion } from './_datos'

/* Task 4.7b · El camino del guardado de punta a punta, ahora que Resumen da campos (ESCENARIOS B5–B6 y N1,
   N2, N5): guardar, deshacer y rehacer, el Historial, persistir, el conflicto entre pestañas con el foco
   puesto, Atrás/Adelante (pestaña, versión y conciliación al montar), la ventana de conciliación tras Atrás
   y el aviso al cerrar con un campo a medio escribir. Corre en los dos proyectos (escritorio y móvil); cada
   prueba crea su propio proceso. */

let id: string
let nombre: string
test.beforeEach(async ({}, info) => {
  nombre = `E2E · Guardado ${info.project.name} ${Date.now()}`
  id = await crearProcesoE2E(nombre)
})
test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

const AVISO_CONFLICTO = 'Alguien más actualizó este proceso: ves la versión más reciente.'
const objetivo = (page: Page) => page.getByLabel('Objetivo', { exact: true })
const alcance = (page: Page) => page.getByLabel('Alcance', { exact: true })
const disparador = (page: Page) => page.getByLabel('Evento que lo inicia', { exact: true })
const indicador = (page: Page) => page.locator('.kz-head .kz-save__txt')
const brindis = (page: Page) => page.locator('.brindis')
const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const doc = async () => (await leerProcesoE2E(id)).documento
/** Fuera de cualquier campo: Ctrl+Z y Ctrl+Y son del editor solo ahí (dentro de un campo, son del campo). */
const soltarFoco = (page: Page) => page.evaluate(() => { const a = document.activeElement; if (a instanceof HTMLElement) a.blur() })
const esAccion = (r: Request, accion: string | null) => r.method() === 'POST' && !!accion && r.headers()['next-action'] === accion

async function abrir(page: Page) {
  await page.goto(`/procesos/${id}`)
  await expect(objetivo(page)).toBeVisible()
}

/** Lista → editor por un enlace (navegación de cliente): así Atrás/Adelante restauran el editor de la caché
 *  del router de Next, con el `inicial` (y el enlace) de esta carga. */
async function abrirDesdeLista(page: Page) {
  await page.goto('/procesos')
  await page.getByRole('link', { name: nombre, exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: nombre })).toBeVisible()
  await expect(objetivo(page)).toBeVisible()
}

/** A la lista por las migas (router.push), como el usuario. */
async function irALista(page: Page) {
  await page.locator('.kz-head__crumbs').getByRole('button', { name: 'Captura de procesos' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Captura de procesos' })).toBeVisible()
}

/** Las peticiones de la página del editor (un GET o el RSC de una navegación): con Atrás no debe haber
 *  ninguna, porque Next restaura de su caché. Si las hubiera, estas pruebas no probarían la restauración. Los
 *  prefetch del `<Link>` de la lista no cuentan: no son la restauración, y su momento depende del navegador. */
function pedidosDeLaPagina(page: Page): string[] {
  const vistos: string[] = []
  page.on('request', r => {
    const u = new URL(r.url())
    const h = r.headers()
    const prefetch = 'next-router-prefetch' in h || 'next-router-segment-prefetch' in h
    if (r.method() === 'GET' && u.pathname === `/procesos/${id}` && !prefetch) vistos.push(u.pathname + u.search)
  })
  return vistos
}

test('B5–B6, N1 · guardar, deshacer y rehacer fuera de los campos, Historial y persistir', async ({ page }) => {
  await abrir(page)
  const original = await objetivo(page).inputValue()
  const alcanceOriginal = await alcance(page).inputValue()
  await expect(page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' })).toBeDisabled()
  await objetivo(page).fill('Objetivo E2E')
  await objetivo(page).press('Tab')
  // B6: «Guardando…» mientras corre la demora y viaja; «Guardado · ahora» al volver.
  await expect(indicador(page)).toHaveText('Guardando…')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  expect((await doc()).objetivo).toBe('Objetivo E2E')
  await expect(page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' })).toBeEnabled()

  // B5: dentro de un campo, Ctrl+Z es del campo (el deshacer nativo del navegador), no del editor: no hay
  // «Deshecho», no se guarda nada y la historia no cambia. (El deshacer nativo de Chromium es de todo el
  // documento: lleva el foco al campo donde se escribió y deshace ahí; ese campo queda con un borrador sin
  // guardar, como si el usuario lo hubiera borrado a mano. Esc lo descarta.)
  await disparador(page).focus()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(1200)
  await expect(brindis(page)).toHaveText('')
  expect((await doc()).objetivo).toBe('Objetivo E2E')
  await expect(indicador(page)).toHaveText(/^Guardado/)
  await page.keyboard.press('Escape')
  await expect(objetivo(page)).toHaveValue('Objetivo E2E')
  await soltarFoco(page)
  await page.keyboard.press('Control+z')
  await expect(objetivo(page)).toHaveValue(original)
  await expect(brindis(page)).toHaveText('Deshecho: Editó el objetivo.')
  await expect.poll(async () => (await doc()).objetivo).toBe(original)
  await page.keyboard.press('Control+y')
  await expect(objetivo(page)).toHaveValue('Objetivo E2E')
  await page.keyboard.press('Control+z')
  await expect(objetivo(page)).toHaveValue(original)
  await page.keyboard.press('Control+Shift+z')
  await expect(objetivo(page)).toHaveValue('Objetivo E2E')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await expect.poll(async () => (await doc()).objetivo).toBe('Objetivo E2E')

  // Historial: un segundo cambio y «Volver a antes» del segundo deja el primero.
  await alcance(page).fill('Alcance E2E')
  await alcance(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await page.getByRole('button', { name: 'Historial', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Historial de cambios' })
  await expect(panel.getByRole('listitem')).toHaveCount(2)
  // Cabe en la pantalla (a 400 px se salía por la izquierda).
  const caja = (await panel.boundingBox())!
  expect(caja.x).toBeGreaterThanOrEqual(0)
  expect(caja.x + caja.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await expect(panel.getByRole('listitem').first()).toContainText('Editó el alcance')
  await panel.getByRole('listitem').filter({ hasText: 'Editó el alcance' }).getByRole('button', { name: 'Volver a antes' }).click()
  await expect(panel).toBeHidden()
  await expect(alcance(page)).toHaveValue(alcanceOriginal)
  await expect(objetivo(page)).toHaveValue('Objetivo E2E')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await expect.poll(async () => { const d = await doc(); return [d.objetivo, d.alcance] }).toEqual(['Objetivo E2E', alcanceOriginal])

  // N1: persiste tras recargar.
  await page.reload()
  await expect(objetivo(page)).toHaveValue('Objetivo E2E')
  await expect(alcance(page)).toHaveValue(alcanceOriginal)
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
})

test('N2 · dos pestañas: la segunda recibe el conflicto y, con el foco en el campo que cambió la primera, no la pisa', async ({ page, context }) => {
  const b = await context.newPage()
  await abrir(page)
  await abrir(b)
  const objetivoOriginal = await objetivo(b).inputValue()
  // A cambia «Evento que lo inicia» y guarda.
  await disparador(page).fill('Desde A')
  await disparador(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  // B cambia el objetivo y pasa (con un clic, no con Tab) al campo que cambió A, que en B aún dice lo viejo.
  await objetivo(b).fill('Objetivo de B')
  await disparador(b).click()
  await expect(disparador(b)).toBeFocused()
  // El guardado de B sale con el rev viejo y vuelve con el conflicto MIENTRAS el foco sigue en el campo.
  await expect(b.getByText(AVISO_CONFLICTO)).toBeVisible({ timeout: 10_000 })
  await expect(disparador(b)).toBeFocused()
  // El borrador del campo con el foco pasó al valor nuevo: lo de A, no lo que B tenía en pantalla.
  await expect(disparador(b)).toHaveValue('Desde A')
  await expect(objetivo(b)).toHaveValue(objetivoOriginal)
  // Al salir del campo no hay nada que guardar: no se pisa lo de A.
  await disparador(b).press('Tab')
  await b.waitForTimeout(2000)
  await expect(indicador(b)).toHaveText(/^Guardado/)
  const d = await doc()
  expect([d.disparador, d.objetivo]).toEqual(['Desde A', objetivoOriginal])
  await b.close()
})

test('N2 · si la otra pestaña no cambió el campo con el foco, lo que se está escribiendo se conserva y se guarda', async ({ page, context }) => {
  const b = await context.newPage()
  await abrir(page)
  await abrir(b)
  await alcance(page).fill('Alcance de A')
  await alcance(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await objetivo(b).fill('Objetivo de B')
  await disparador(b).click()
  await disparador(b).press('End')     // el clic deja el cursor donde cae
  await disparador(b).pressSequentially(' · Escrito por B')
  await expect(b.getByText(AVISO_CONFLICTO)).toBeVisible({ timeout: 10_000 })
  await expect(disparador(b)).toBeFocused()
  await expect(alcance(b)).toHaveValue('Alcance de A')
  // A no tocó este campo: el borrador sigue, y al salir es un cambio sobre la copia vigente.
  await expect(disparador(b)).toHaveValue(/Escrito por B$/)
  const escrito = await disparador(b).inputValue()
  await disparador(b).press('Tab')
  await expect.poll(async () => { const d = await doc(); return [d.alcance, d.disparador] }, { timeout: 10_000 }).toEqual(['Alcance de A', escrito])
  await expect(b.getByText(AVISO_CONFLICTO)).toHaveCount(0, { timeout: 6000 })
  await b.close()
})

test('Atrás/Adelante · conservan la pestaña y la versión, se ve lo guardado y se edita sin conflicto', async ({ page }) => {
  await crearTobeE2E(id)
  await abrirDesdeLista(page)
  await objetivo(page).fill('Objetivo antes de salir')
  await objetivo(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  // El To-Be y la pestaña Fases: van a la URL con replaceState.
  await page.getByRole('button', { name: 'Versión: Actual · As-Is v1' }).click()
  await page.getByRole('option', { name: /To-Be v1/ }).click()
  await expect(page.getByRole('button', { name: 'Versión: Propuesto · To-Be v1' })).toBeVisible()
  await pestana(page, 'Fases').click()
  await expect(page).toHaveURL(new RegExp(`/procesos/${id}\\?v=tobe&tab=fases$`))
  await irALista(page)
  const pedidos = pedidosDeLaPagina(page)
  // Atrás: Next restaura el editor de su caché, con el `inicial` y el `searchParams` de la primera carga.
  await page.goBack()
  await expect(pestana(page, 'Fases')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Versión: Propuesto · To-Be v1' })).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`/procesos/${id}\\?v=tobe&tab=fases$`))
  // Lo guardado antes de salir, no lo de la caché; y se edita sin conflicto contra la propia escritura.
  await pestana(page, 'Resumen').click()
  await expect(objetivo(page)).toHaveValue('Objetivo antes de salir')
  await objetivo(page).fill('Objetivo tras volver')
  await objetivo(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await expect.poll(async () => (await doc()).objetivo).toBe('Objetivo tras volver')
  // Y Adelante/Atrás otra vez, con la pestaña en la que se estaba.
  await expect(page).toHaveURL(new RegExp(`/procesos/${id}\\?v=tobe$`))
  await page.goBack()
  await expect(page.getByRole('heading', { level: 1, name: 'Captura de procesos' })).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('button', { name: 'Versión: Propuesto · To-Be v1' })).toBeVisible()
  await expect(pestana(page, 'Resumen')).toHaveAttribute('aria-selected', 'true')
  await expect(objetivo(page)).toHaveValue('Objetivo tras volver')
  expect(pedidos).toEqual([])
})

test('conciliar al montar · si otra persona guardó mientras se estaba fuera, al volver se ve lo suyo, sin conflicto', async ({ page }) => {
  await abrirDesdeLista(page)
  await irALista(page)
  await guardarComoOtroE2E(id, { objetivo: 'Lo escribió otra persona' })
  const pedidos = pedidosDeLaPagina(page)
  await page.goBack()
  // La caché trae el objetivo de la primera carga; la conciliación trae el del servidor (sin nada propio en juego).
  await expect(objetivo(page)).toHaveValue('Lo escribió otra persona')
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await alcance(page).fill('Alcance tras conciliar')
  await alcance(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await expect.poll(async () => { const d = await doc(); return [d.objetivo, d.alcance] }).toEqual(['Lo escribió otra persona', 'Alcance tras conciliar'])
  expect(pedidos).toEqual([])
})

test('tras Atrás, no se edita hasta conciliar: sin la ventana del conflicto contra la propia escritura', async ({ page }) => {
  const revision = idDeAccion('revisionProcesoAction')
  test.skip(!revision, 'sin manifiesto del build (correr contra `next start`)')
  await abrirDesdeLista(page)
  await objetivo(page).fill('Objetivo antes de salir')
  await objetivo(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await irALista(page)
  // La conciliación del editor restaurado se queda en vuelo hasta soltarla.
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  let retenida = false
  await page.route(`**/procesos/${id}**`, async route => {
    if (esAccion(route.request(), revision)) { retenida = true; await suelto }
    await route.continue()
  })
  await page.goBack()
  await expect.poll(() => retenida).toBe(true)
  // Mientras tanto se ve la copia de la caché y los campos no se pueden usar (`inert`).
  const contenido = page.locator('.captura .contenido')
  await expect(contenido).toHaveAttribute('inert', '')
  await expect(contenido).toHaveAttribute('aria-busy', 'true')
  await objetivo(page).focus()
  expect(await page.evaluate(() => document.activeElement?.id ?? null)).not.toBe('f-obj')
  soltar()
  await expect(contenido).not.toHaveAttribute('inert', '')
  await expect(objetivo(page)).toHaveValue('Objetivo antes de salir')
  await objetivo(page).fill('Objetivo tras conciliar')
  await objetivo(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await expect.poll(async () => (await doc()).objetivo).toBe('Objetivo tras conciliar')
})

test('en una carga nueva la conciliación no bloquea: lo cargado es del servidor', async ({ page }) => {
  const revision = idDeAccion('revisionProcesoAction')
  test.skip(!revision, 'sin manifiesto del build (correr contra `next start`)')
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  let retenida = false
  await page.route(`**/procesos/${id}**`, async route => {
    if (esAccion(route.request(), revision)) { retenida = true; await suelto }
    await route.continue()
  })
  await abrir(page)
  await expect.poll(() => retenida).toBe(true)
  await expect(page.locator('.captura .contenido')).not.toHaveAttribute('inert', '')
  // Se edita mientras la conciliación sigue en vuelo. (El guardado sale cuando ella vuelve: Next corre las
  // server actions de una en una.)
  await objetivo(page).fill('Objetivo sin esperar')
  await expect(objetivo(page)).toBeFocused()
  await objetivo(page).press('Tab')
  await expect(objetivo(page)).toHaveValue('Objetivo sin esperar')
  await expect(indicador(page)).toHaveText('Guardando…')
  soltar()
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await expect.poll(async () => (await doc()).objetivo).toBe('Objetivo sin esperar')
})

test('N5 · cerrar con un campo a medio escribir pide confirmación; sin nada pendiente, no', async ({ page }) => {
  await abrir(page)
  const dialogos: string[] = []
  page.on('dialog', d => { dialogos.push(d.type()); void d.dismiss() })
  // Recién abierto, nada pendiente: cerrar no pregunta (se prueba con una recarga, que también pasa por beforeunload).
  await page.reload()
  await expect(objetivo(page)).toBeVisible()
  expect(dialogos).toEqual([])
  // A medio escribir, con el foco en el campo: el texto no pasó por `cambiar`, y la cola no tiene nada. (El
  // clic da la activación de usuario sin la que Chromium no muestra el diálogo de beforeunload.)
  await objetivo(page).click()
  await objetivo(page).fill('Texto a medio escribir')
  await page.waitForTimeout(1200)
  await expect(indicador(page)).toHaveText(/^Guardado/)
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => dialogos).toEqual(['beforeunload'])
  // Se quedó: el texto sigue ahí y, al salir del campo, se guarda.
  expect(page.isClosed()).toBe(false)
  await expect(objetivo(page)).toHaveValue('Texto a medio escribir')
  await objetivo(page).press('Tab')
  await expect.poll(async () => (await doc()).objetivo, { timeout: 10_000 }).toBe('Texto a medio escribir')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  // Guardado y sin borradores: ya no pregunta.
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => page.isClosed()).toBe(true)
  expect(dialogos).toEqual(['beforeunload'])
})

test('«· hace N» no entra en la región viva del indicador (aria-hidden)', async ({ page }) => {
  await abrir(page)
  await objetivo(page).fill('Para el indicador')
  await objetivo(page).press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  const estado = page.locator('.kz-head .kz-save')
  await expect(estado.locator('[aria-hidden="true"]')).toHaveText(' · ahora')
  // Lo que oye un lector de pantalla: el estado, sin el reloj.
  await expect(estado).toMatchAriaSnapshot('- status: Guardado')
})

test('pasar por un campo vaciado («Nombre») no guarda nada ni pide confirmación al cerrar', async ({ page }) => {
  await abrir(page)
  // «Nombre» (modo texto) se guarda como '' al vaciarlo: lo leído del borrador vacío es null.
  const nombreF = page.locator('#f-nombre')
  await nombreF.click()
  await nombreF.fill('')
  await nombreF.press('Tab')
  await expect(indicador(page)).toHaveText('Guardado · ahora', { timeout: 10_000 })
  const rev = (await leerProcesoE2E(id)).rev
  // Otra vez por el campo, sin escribir: ni un guardado, ni un paso en la historia.
  await nombreF.click()
  await soltarFoco(page)
  await nombreF.click()
  await page.waitForTimeout(1500)
  expect((await leerProcesoE2E(id)).rev).toBe(rev)
  await expect(indicador(page)).toHaveText(/^Guardado/)
  await page.getByRole('button', { name: 'Historial', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Historial de cambios' }).getByRole('listitem')).toHaveCount(1)
  await page.keyboard.press('Escape')
  // Con el foco en el campo vacío y nada escrito, cerrar no pregunta.
  await nombreF.click()
  const dialogos: string[] = []
  page.on('dialog', d => { dialogos.push(d.type()); void d.dismiss() })
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => page.isClosed()).toBe(true)
  expect(dialogos).toEqual([])
})

test('si la conciliación tras Atrás no vuelve, a los 10 s se puede editar igual (tope)', async ({ page }) => {
  test.setTimeout(90_000)
  const revision = idDeAccion('revisionProcesoAction')
  test.skip(!revision, 'sin manifiesto del build (correr contra `next start`)')
  await abrirDesdeLista(page)
  await irALista(page)
  // La conciliación del editor restaurado no vuelve nunca.
  let retenida = false
  await page.route(`**/procesos/${id}**`, async route => {
    if (esAccion(route.request(), revision)) { retenida = true; return }
    await route.continue()
  })
  await page.goBack()
  await expect.poll(() => retenida).toBe(true)
  const desde = Date.now()
  const contenido = page.locator('.captura .contenido')
  await expect(contenido).toHaveAttribute('inert', '')
  await expect(contenido).not.toHaveAttribute('inert', '', { timeout: 20_000 })
  expect(Date.now() - desde).toBeGreaterThan(8000)
  await expect(contenido).not.toHaveAttribute('aria-busy', 'true')
  await objetivo(page).focus()
  expect(await page.evaluate(() => document.activeElement?.id ?? null)).toBe('f-obj')
})

test('si la conciliación trae otra versión con un campo a medio escribir, el campo pasa a lo nuevo y se avisa', async ({ page }) => {
  const revision = idDeAccion('revisionProcesoAction')
  test.skip(!revision, 'sin manifiesto del build (correr contra `next start`)')
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  let retenida = false
  await page.route(`**/procesos/${id}**`, async route => {
    if (esAccion(route.request(), revision)) { retenida = true; await suelto }
    await route.continue()
  })
  // Carga nueva (no se bloquea): mientras la conciliación viaja, otra persona guarda y aquí se escribe en el
  // mismo campo, sin salir de él.
  await abrir(page)
  await expect.poll(() => retenida).toBe(true)
  await guardarComoOtroE2E(id, { objetivo: 'Lo cambió otra persona' })
  await objetivo(page).click()
  await objetivo(page).fill('A medio escribir')
  soltar()
  await expect(page.getByText(AVISO_CONFLICTO)).toBeVisible({ timeout: 10_000 })
  await expect(objetivo(page)).toBeFocused()
  await expect(objetivo(page)).toHaveValue('Lo cambió otra persona')
  expect((await doc()).objetivo).toBe('Lo cambió otra persona')
})
