import { test, expect } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E } from './_datos'

/* ESCENARIOS B1–B4 (cabecera del editor), la carga y el 404. B5–B6, N1, N2 y el de sesión caducada
   necesitan un campo editable: van con la 4.7, cuando Resumen da los campos.
   Corre en los dos proyectos (escritorio y móvil): cada corrida crea su propio proceso. */

const NOMBRE = 'E2E · Cabecera'
let id: string
test.beforeAll(async () => { id = await crearProcesoE2E(NOMBRE) })
test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })

test('el editor carga el proceso con sus pestañas', async ({ page }) => {
  const errores: string[] = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
  await page.goto(`/procesos/${id}`)
  await expect(page.getByRole('heading', { level: 1, name: NOMBRE })).toBeVisible()
  const pestanas = page.getByRole('tablist', { name: 'Vistas del proceso' })
  await expect(pestanas.getByRole('tab')).toHaveText([/^Resumen/, /^Fases\s*3/, /^Actividades\s*9/, /^Diagrama/, /^Aprobación/])
  await expect(pestanas.getByRole('tab', { name: /^Resumen/ })).toHaveAttribute('aria-selected', 'true')
  // Recién abierto no hay nada en vuelo: el indicador dice «Guardado», con la fecha de la fila.
  await expect(page.locator('.kz-head .kz-save__txt')).toHaveText(/^Guardado/)
  // A 400 px el texto se oculta a la vista, pero no a un lector de pantalla (sigue en la región viva).
  expect(await page.locator('.kz-head .kz-save__txt').evaluate(e => getComputedStyle(e).display)).not.toBe('none')
  // El contador va separado en el nombre accesible: «Actividades 9». (En Chromium pasa también sin el
  // espacio de Pestanas, porque separa los hijos de un flex: este expect no lo vigila, solo fija el nombre.)
  await expect(pestanas.getByRole('tab', { name: 'Actividades 9', exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  // Un ciclo por las pestañas, y sin errores en la consola (ESCENARIOS: «todo escenario termina…»).
  for (const t of ['Fases', 'Actividades', 'Diagrama', 'Aprobación', 'Resumen']) {
    await pestanas.getByRole('tab', { name: new RegExp('^' + t) }).click()
    await expect(pestanas.getByRole('tab', { name: new RegExp('^' + t) })).toHaveAttribute('aria-selected', 'true')
  }
  expect(errores).toEqual([])
})

test('un id mal formado o inexistente da 404', async ({ page }) => {
  for (const malo of ['-'.repeat(36), 'no-es-un-uuid', '00000000-0000-4000-8000-000000000000']) {
    const r = await page.goto(`/procesos/${malo}`)
    expect(r?.status(), malo).toBe(404)
    await expect(page.getByText('This page could not be found.')).toBeVisible()
  }
})

test('B1 · migas, estado arriba a la derecha y CTA naranja', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio', 'la posición del estado se mide a 1440 px')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/procesos/${id}`)
  await expect(page.locator('.kz-head__crumbs')).toHaveText(/Captura de procesos\s*\/\s*E2E · Cabecera/)
  const estado = page.locator('.kz-head__estado')
  await expect(estado).toHaveText(/Estado\s*Borrador/)
  const caja = (await estado.boundingBox())!
  expect(caja.x + caja.width).toBeGreaterThan(1300)
  expect(caja.y).toBeLessThan(60)
  // Y el CTA: naranja con texto blanco, el último de las acciones, a la altura del título.
  const cta = page.getByRole('button', { name: 'Exportar documento' })
  await expect(cta).toHaveCSS('background-color', 'rgb(217, 58, 0)')
  await expect(cta).toHaveCSS('color', 'rgb(255, 255, 255)')
  const c = (await cta.boundingBox())!
  const selector = (await page.getByRole('button', { name: /^Versión:/ }).boundingBox())!
  expect(c.x).toBeGreaterThan(selector.x + selector.width)
  expect(c.x + c.width).toBeGreaterThan(1300)
})

test('B2 · íconos con nombre accesible y palabra al pasar el mouse', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  await expect(page.locator('.kz-head .kz-ibtn')).toHaveCount(2)
  expect(await page.locator('.kz-head .kz-ibtn').evaluateAll(e => e.map(x => x.getAttribute('aria-label'))))
    .toEqual(['Deshacer (Ctrl+Z)', 'Historial'])
  // Sin cambios no hay nada que deshacer.
  await expect(page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' })).toBeDisabled()
  const historial = page.getByRole('button', { name: 'Historial', exact: true })
  await historial.hover()
  await page.waitForTimeout(450)
  const tip = await historial.evaluate(el => { const s = getComputedStyle(el, '::after'); return { t: s.content, o: Number(s.opacity) } })
  expect(tip.t).toBe('"Historial"')
  expect(tip.o).toBeGreaterThan(0.9)
  // El panel de la sesión se abre y se cierra desde el ícono.
  await historial.click()
  await expect(historial).toHaveAttribute('aria-expanded', 'true')
  const panel = page.getByRole('dialog', { name: 'Historial de cambios' })
  await expect(panel).toContainText('Aún no hay cambios.')
  // Es un diálogo: recibe el foco, Esc lo cierra y el foco vuelve al ícono.
  await expect(panel).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(historial).toBeFocused()
  await historial.click()
  await panel.getByRole('button', { name: 'Cerrar historial' }).click()
  await expect(panel).toBeHidden()
  await expect(historial).toHaveAttribute('aria-expanded', 'false')
  await expect(historial).toBeFocused()
})

test('B3 · «Exportar documento» es el CTA naranja y abre el documento (Task 6.3)', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  const cta = page.getByRole('button', { name: 'Exportar documento' })
  await expect(cta).toHaveCSS('background-color', 'rgb(217, 58, 0)')
  await expect(cta).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(cta).toBeEnabled()
  await cta.click()
  await expect(page.getByRole('dialog', { name: 'Exportar documento del proceso' })).toBeVisible()
})

test('B4 · selector de versión con teclado', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  const boton = page.getByRole('button', { name: 'Versión: Actual · As-Is v1' })
  await boton.click()
  const actual = page.getByRole('option', { name: /Actual · As-Is v1\s*Borrador/ })
  const crear = page.getByRole('option', { name: '+ Crear To-Be desde el As-Is' })
  await expect(actual).toBeVisible()
  await expect(actual).toHaveAttribute('aria-selected', 'true')
  await expect(crear).toBeVisible()
  await expect(actual).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(crear).toBeFocused()
  const menu = (await page.getByRole('listbox', { name: 'Versión del proceso' }).boundingBox())!
  const ancho = page.viewportSize()!.width
  expect(menu.x).toBeGreaterThanOrEqual(0)
  expect(menu.x + menu.width).toBeLessThanOrEqual(ancho)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(boton).toBeFocused()
})

test('la pestaña y la versión viajan en la URL', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  await page.getByRole('tab', { name: /^Fases/ }).click()
  await expect(page).toHaveURL(/[?&]tab=fases(&|$)/)
  await page.reload()
  await expect(page.getByRole('tab', { name: /^Fases/ })).toHaveAttribute('aria-selected', 'true')
  // Lo que no existe no se respeta: sin To-Be, `v=tobe` abre el As-Is; una pestaña desconocida, Resumen.
  await page.goto(`/procesos/${id}?v=tobe&tab=inventada`)
  await expect(page.getByRole('button', { name: 'Versión: Actual · As-Is v1' })).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Resumen/ })).toHaveAttribute('aria-selected', 'true')
  // …y la URL queda limpia: con `v=tobe` ahí, el editor creería estar en un To-Be que no existe.
  await expect(page).toHaveURL(new RegExp(`/procesos/${id}$`))
  await page.goto(`/procesos/${id}?v=tobe`)
  await expect(page).toHaveURL(new RegExp(`/procesos/${id}$`))
})
