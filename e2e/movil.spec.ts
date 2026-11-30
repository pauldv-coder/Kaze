import { test, expect, type Page } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, crearTobeE2E } from './_datos'

/* ESCENARIOS M1–M2 y B4 a 400 px (Task 4.13): el editor en el teléfono. Solo en el proyecto `movil` (400 × 860).
   Todo escenario termina sin errores en la consola y sin desborde horizontal de la página. */

let id: string
let errores: string[] = []
test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'movil', 'se mide a 400 px')
  id = await crearProcesoE2E(`E2E · Móvil ${Date.now()}`)
  errores = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
})
test.afterEach(async ({ page }, info) => {
  if (info.project.name !== 'movil') return
  expect(errores).toEqual([])
  expect(await sinDesborde(page)).toBe(true)
  if (id) await borrarProcesoE2E(id)
})

const sinDesborde = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('M1 · en Listar el tablero se desplaza de lado dentro de su caja, sin desbordar la página', async ({ page }) => {
  await page.goto(`/procesos/${id}?tab=actividades&sub=listar`)
  const tablero = page.locator('.kz-board')
  await expect(tablero).toBeVisible()
  const m = await tablero.evaluate(el => ({ ancho: el.scrollWidth, visible: el.clientWidth, ov: getComputedStyle(el).overflowX, der: el.getBoundingClientRect().right }))
  // Las tres fases y «Sin fase» no caben en 400 px: el tablero tiene más contenido que caja, y se desplaza él.
  expect(m.ancho).toBeGreaterThan(m.visible)
  expect(m.ov).toBe('auto')
  expect(m.der).toBeLessThanOrEqual(400)
  expect(await sinDesborde(page)).toBe(true)
  await tablero.evaluate(b => { b.scrollLeft = b.scrollWidth })
  await expect.poll(() => tablero.evaluate(b => b.scrollLeft)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.scrollX)).toBe(0)
  expect(await sinDesborde(page)).toBe(true)
})

test('M1 · en Caracterizar hay un selector en lugar de la lista, y la ficha se ve completa', async ({ page }) => {
  await page.goto(`/procesos/${id}?tab=actividades&sub=caracterizar`)
  await expect(page.locator('.ficha__t')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Actividades por caracterizar' })).toBeHidden()
  const selector = page.getByRole('combobox', { name: 'Actividad', exact: true })
  await expect(selector).toBeVisible()
  expect(await selector.evaluate(e => e.tagName)).toBe('SELECT')
  await selector.selectOption({ label: 'ACT-04 · Investigar diferencias' })
  await expect(page.locator('.ficha__t')).toHaveText('Investigar diferencias')
  // La ficha entera dentro del ancho: ni su caja ni ninguna de sus secciones se sale por la derecha.
  const fuera = await page.locator('article.ficha').evaluate(f => [f, ...Array.from(f.querySelectorAll<HTMLElement>('.ficha__sec'))]
    .map(e => e.getBoundingClientRect()).filter(r => r.left < 0 || r.right > window.innerWidth).length)
  expect(fuera).toBe(0)
})

test('M2 · migas reducidas, estado arriba a la derecha, «Guardado» como punto y el CTA en su propia línea', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  const cab = page.locator('.kz-head')
  // Migas: solo «‹ Captura de procesos» (la miga actual repite el título).
  const miga = cab.getByRole('button', { name: 'Captura de procesos' })
  await expect(miga).toBeVisible()
  expect(await miga.evaluate(e => getComputedStyle(e, '::before').content)).toBe('"‹ "')
  await expect(cab.locator('.miga-act')).toBeHidden()
  await expect(cab.locator('.kz-head__crumbs > span')).toBeHidden()
  // Estado arriba a la derecha: a la altura de las migas y pegado al borde derecho (16 px de margen).
  const estado = (await cab.locator('.kz-head__estado').boundingBox())!
  const migaCaja = (await miga.boundingBox())!
  const titulo = (await cab.getByRole('heading', { level: 1 }).boundingBox())!
  expect(estado.x + estado.width).toBeGreaterThan(400 - 16 - 4)
  expect(estado.x).toBeGreaterThan(migaCaja.x + migaCaja.width)
  expect(estado.y + estado.height).toBeLessThanOrEqual(titulo.y + 1)
  // «Guardado» como punto: el punto se ve; el texto, solo para el lector de pantalla (sigue en la región viva).
  const guardado = cab.locator('.kz-save')
  await expect(guardado).toHaveAttribute('role', 'status')
  await expect(guardado.locator('.kz-save__dot')).toBeVisible()
  await expect(guardado.locator('.kz-save__txt')).toHaveText(/^Guardado/)
  const txt = (await guardado.locator('.kz-save__txt').boundingBox())!
  expect(txt.width).toBeLessThanOrEqual(1)
  // El CTA, solo en su línea: debajo de las herramientas y del selector de versión, y nada más a su altura.
  const cta = (await cab.getByRole('button', { name: 'Exportar documento' }).boundingBox())!
  const herr = (await cab.locator('.cab-herr').boundingBox())!
  const selector = (await cab.getByRole('button', { name: /^Versión:/ }).boundingBox())!
  expect(cta.y).toBeGreaterThanOrEqual(Math.max(herr.y + herr.height, selector.y + selector.height))
  expect(cta.x + cta.width).toBeLessThanOrEqual(400)
})

test('M2 · un error de guardado se lee escrito, no solo como punto rojo, y al resolverse vuelve el punto', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  const txt = page.locator('.kz-head .kz-save__txt')
  const alcance = page.getByLabel('Alcance', { exact: true })
  // Un campo que pasa del tope (como en resumen.spec.ts): el guardado se para con el motivo.
  await alcance.evaluate(e => e.removeAttribute('maxlength'))
  await alcance.fill('x'.repeat(50_001))
  await alcance.press('Tab')
  await expect(txt).toHaveText('No se pudo guardar · «Alcance» pasa del tope', { timeout: 10_000 })
  // Se ve: con ancho y alto de texto, dentro de la pantalla, y sigue en la región viva del indicador.
  const caja = (await txt.boundingBox())!
  expect(caja.width).toBeGreaterThan(40)
  expect(caja.height).toBeGreaterThan(8)
  expect(caja.x).toBeGreaterThanOrEqual(0)
  expect(caja.x + caja.width).toBeLessThanOrEqual(400)
  expect(await txt.evaluate(e => getComputedStyle(e).clipPath)).toBe('none')
  await expect(page.locator('.kz-head .kz-save[role="status"]')).toContainText('No se pudo guardar')
  expect(await sinDesborde(page)).toBe(true)
  // Al recortarlo, se guarda y vuelve a ser solo el punto.
  await alcance.fill('Alcance corto')
  await alcance.press('Tab')
  await expect(txt).toHaveText(/^Guardado/, { timeout: 10_000 })
  expect((await txt.boundingBox())!.width).toBeLessThanOrEqual(1)
})

test('B4 · a 400 px la lista del selector de versión cabe en la pantalla (con As-Is y To-Be)', async ({ page }) => {
  await crearTobeE2E(id)
  await page.goto(`/procesos/${id}?v=tobe`)
  const boton = page.getByRole('button', { name: 'Versión: Propuesto · To-Be v1' })
  await boton.click()
  const menu = page.getByRole('listbox', { name: 'Versión del proceso' })
  await expect(menu.getByRole('option')).toHaveCount(2)
  const caja = (await menu.boundingBox())!
  expect(caja.x).toBeGreaterThanOrEqual(0)
  expect(caja.x + caja.width).toBeLessThanOrEqual(400)
  expect(caja.y + caja.height).toBeLessThanOrEqual(860)
  for (const o of await menu.getByRole('option').all()) {
    const r = (await o.boundingBox())!
    expect(r.x + r.width).toBeLessThanOrEqual(400)
  }
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(boton).toBeFocused()
})
