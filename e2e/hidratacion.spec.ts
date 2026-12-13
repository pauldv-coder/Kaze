import { test, expect } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E } from './_datos'

/* Task 8.2 (carry) · «Guardado · hace N s» no rompe la hidratación (React #418).
   El texto relativo tiene resolución de 1 s entre 10 y 60 s tras una escritura: el HTML del servidor y el primer
   render del cliente (unos cientos de ms después) pueden decir «hace 11 s» y «hace 12 s». Para que la prueba no
   dependa de la suerte, el reloj del NAVEGADOR se adelanta 3 s (`page.clock`) con el proceso escrito hace ~11 s: el
   servidor dice «hace 11 s» y el cliente, «hace 14 s», siempre. Corre en los dos proyectos. */

let id: string
test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Hidratación ${info.project.name} ${Date.now()}`) })
test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

test('abrir el editor 10–60 s después de una escritura no da errores de hidratación (React #418)', async ({ page }) => {
  test.setTimeout(90_000)
  await page.waitForTimeout(11_000) // el proceso se escribió al crearlo: el servidor dirá «hace 11 s»
  await page.clock.install({ time: new Date(Date.now() + 3000) })
  const errores: string[] = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeVisible()
  await page.waitForTimeout(1500) // la hidratación y sus errores recuperables
  expect(errores.filter(e => /#418|#423|#425|hydrat/i.test(e)), errores.join('\n')).toEqual([])
  // Tras montar, el texto relativo sí aparece (se calcula con el reloj del navegador).
  await expect(page.locator('.kz-head .kz-save__txt')).toContainText(/^Guardado · (ahora|hace \d+ s)/)
})

test('la lista de procesos tampoco: su columna «Actualizado» no rompe la hidratación', async ({ page }) => {
  test.setTimeout(90_000)
  await page.waitForTimeout(11_000)
  await page.clock.install({ time: new Date(Date.now() + 3000) })
  const errores: string[] = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
  await page.goto('/procesos')
  await expect(page.getByRole('heading', { level: 1, name: 'Captura de procesos' })).toBeVisible()
  await page.waitForTimeout(1500)
  expect(errores.filter(e => /#418|#423|#425|hydrat/i.test(e)), errores.join('\n')).toEqual([])
})
