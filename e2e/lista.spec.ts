import { test, expect } from '@playwright/test'

/* ESCENARIOS A1–A2 de la lista de Captura de procesos.
   Por debajo de 768 px la sidebar se colapsa a un header y su <nav> queda oculto
   (`hidden … md:flex` en app/(app)/_components/sidebar.tsx): con display:none el enlace
   no está en el árbol de accesibilidad y getByRole no lo ve. El ítem activo solo se
   comprueba, entonces, en el proyecto de escritorio. */
const ESCRITORIO = 768

test('A1 · la lista y el ítem activo', async ({ page }) => {
  await page.goto('/procesos')
  if ((page.viewportSize()?.width ?? 0) >= ESCRITORIO) {
    await expect(page.getByRole('link', { name: 'Captura de procesos' })).toHaveClass(/font-semibold/)
  }
  await expect(page.getByRole('heading', { name: 'Captura de procesos' })).toBeVisible()
  // A 400 px nada desborda a lo ancho: la tabla scrollea dentro de su propio contenedor.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('A2 · nuevo proceso con cliente obligatorio y A3 filtrado', async ({ page }) => {
  // Nombre único por corrida: el proceso queda en la base y este archivo corre en DOS
  // proyectos (escritorio y móvil). Con un nombre fijo, la segunda corrida encontraría
  // dos filas y el modo estricto de Playwright fallaría en el último expect.
  const nombre = `E2E · Radicación de facturas ${Date.now()}`
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const dialogo = page.getByRole('dialog')
  await dialogo.getByLabel('Nombre del proceso').fill(nombre)
  await expect(dialogo.getByRole('button', { name: 'Crear proceso' })).toBeDisabled()
  await dialogo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  await expect(dialogo.getByLabel('Proyecto A3 (opcional)').locator('option')).toContainText(['A3-014'])
  await dialogo.getByRole('button', { name: 'Crear proceso' }).click()
  // El editor llega en F4: por ahora la URL del proceso existe aunque la ruta aún no.
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)
  await page.goto('/procesos')
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toContainText('Borrador')
})
