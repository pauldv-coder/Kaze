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
  const opciones = dialogo.getByLabel('Proyecto A3 (opcional)').locator('option')
  // No basta con que A3-014 esté: `toContainText` casa por SUBSECUENCIA y pasaría igual SIN filtrar.
  // El seed trae 8 proyectos, 2 de Despacho Andrade & Vega → «Sin proyecto A3» + esos 2.
  // Los 2 los fija tests/data/procesos.test.ts, para que un cambio del seed falle allí con su porqué.
  await expect(opciones).toContainText(['A3-014'])
  await expect(opciones).toHaveCount(3)
  await dialogo.getByRole('button', { name: 'Crear proceso' }).click()
  // El editor llega en F4: por ahora la URL del proceso existe aunque la ruta aún no.
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)
  await page.goto('/procesos')
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toContainText('Borrador')
})

/* Crea su propio proceso y lo borra: autocontenido, porque corre en los dos proyectos.
   Un proceso recién creado no tiene solicitudes, así que su fila SÍ ofrece «Eliminar».
   El caso contrario (con solicitudes no aparece el enlace) necesita una solicitud, que
   hoy solo se puede fabricar escribiendo en la base a mano: queda para la 8.1 con el seed. */
test('A3 · eliminar un proceso desde la lista', async ({ page }) => {
  const nombre = `E2E · Proceso desechable ${Date.now()}`
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const nuevo = page.getByRole('dialog')
  await nuevo.getByLabel('Nombre del proceso').fill(nombre)
  await nuevo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  await nuevo.getByRole('button', { name: 'Crear proceso' }).click()
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)

  await page.goto('/procesos')
  const fila = page.getByRole('row', { name: new RegExp(nombre) })
  await expect(fila).toBeVisible()
  await fila.getByRole('button', { name: 'Eliminar' }).click()

  // alertdialog, no dialog: es una confirmación destructiva y así no se confunde con el
  // diálogo de «Nuevo proceso». El foco por defecto es «Cancelar», nunca el destructivo.
  const confirmar = page.getByRole('alertdialog')
  await expect(confirmar).toContainText(`¿Eliminar «${nombre}»? No se puede deshacer.`)
  await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await confirmar.getByRole('button', { name: 'Eliminar' }).click()

  // eliminarProcesoAction ya hace revalidatePath + redirect('/procesos'): la fila se va sola.
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toHaveCount(0)
})
