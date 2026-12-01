import { test, expect, type Page, type Request } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, guardarComoOtroE2E, idDeAccion } from './_datos'

/* Task 4.13 (de la 4.6c) · Los límites de error del editor: `LimitePestana` (lo que revienta dentro de una pestaña)
   y `procesos/[id]/error.tsx` (lo que revienta en la raíz del editor).

   Sin ninguna puerta de pruebas en el código: el documento hostil lo pone la prueba en la RESPUESTA de una server
   action, reescribiendo en el navegador el texto de la respuesta RSC. El servidor normaliza lo que lee (4.6c), así que
   solo así llega al editor un documento con otra forma: es el caso de un bug del cliente.

   El camino: otra persona guarda (sube el rev) y aquí se cambia el prefijo; la acción responde conflicto, el editor
   recarga (`recargarProcesoAction`) y adopta lo del servidor. Esa recarga es la que llega estropeada. Se eligió
   porque, cuando el documento entra, NO queda ninguna server action en vuelo: con una en vuelo, Next 16.2.10 deja
   roto su `Router` (React #310) y el siguiente cambio de URL muestra «This page couldn't load» aunque el límite haya
   atrapado el error (la última prueba lo fija; detalle en el plan, Task 4.13).
   Corre en los dos proyectos: cada prueba crea su propio proceso. */

let id: string
test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Límites ${info.project.name} ${Date.now()}`) })
test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

const esAccion = (r: Request, accion: string | null) => r.method() === 'POST' && !!accion && r.headers()['next-action'] === accion
const noCargo = (page: Page) => page.getByRole('heading', { name: /This page couldn.t load/ })
const titulo = (page: Page) => page.getByRole('heading', { level: 1 })

/** Abre el editor y espera a que vuelva la conciliación del montaje (`revisionProcesoAction`): si lo de la otra
 *  persona llegara antes, el editor lo adoptaría por ese camino y no por el del prefijo. */
async function abrir(page: Page) {
  const revision = idDeAccion('revisionProcesoAction')
  test.skip(!revision, 'sin manifiesto del build (correr contra `next start`)')
  const conciliada = page.waitForResponse(r => esAccion(r.request(), revision))
  await page.goto(`/procesos/${id}`)
  await expect(titulo(page)).toBeVisible()
  await conciliada
}

/** Las respuestas de esa acción pasan por `estropear` (el texto de la respuesta RSC). */
async function estropearRespuestas(page: Page, accion: string, estropear: (texto: string) => string) {
  const idAccion = idDeAccion(accion)
  test.skip(!idAccion, 'sin manifiesto del build (correr contra `next start`)')
  await page.route(`**/procesos/${id}**`, async route => {
    if (!esAccion(route.request(), idAccion)) return route.continue()
    const r = await route.fetch()
    const texto = await r.text()
    const malo = estropear(texto)
    expect(malo, 'la respuesta no traía lo que se iba a estropear').not.toBe(texto)
    await route.fulfill({ response: r, body: malo })
  })
}

/** Otra persona guarda y aquí se cambia el prefijo: conflicto, y el editor recarga el proceso. */
async function recargarPorPrefijo(page: Page) {
  await guardarComoOtroE2E(id, { objetivo: 'Lo escribió otra persona' })
  await page.getByRole('textbox', { name: 'Prefijo del código' }).fill('CBX')
  await page.getByRole('button', { name: 'Cambiar prefijo' }).click()
}

// Los contactos llegan con otra forma: Resumen revienta al pintarlos (la cabecera no los lee).
const contactosRotos = (t: string) => t.replace('"participantes":[', '"participantes":{"length":1},"_participantes":[')
// Las actividades del As-Is llegan nulas: la raíz las recorre (la secuencia, el contador de la pestaña) y revienta.
const actividadesNulas = (t: string) => t.replace('"actividades":{', '"actividades":null,"_actividades":{')

test('si una pestaña revienta al pintar, sale su aviso y el resto del editor sigue en pie', async ({ page }) => {
  await abrir(page)
  await estropearRespuestas(page, 'recargarProcesoAction', contactosRotos)
  await recargarPorPrefijo(page)
  await expect(page.getByText(/^No pudimos mostrar el resumen\. Lo que cambiaste se sigue guardando/)).toBeVisible({ timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  // La cabecera sigue ahí, con el indicador de guardado y las pestañas.
  await expect(titulo(page)).toBeVisible()
  await expect(page.locator('.kz-head .kz-save')).toBeVisible()
  // Las otras pestañas se pintan (y el cambio de URL que eso hace no tumba la página).
  await page.getByRole('tab', { name: /^Fases/ }).click()
  await expect(page).toHaveURL(/[?&]tab=fases(&|$)/)
  await expect(page.locator('.fases-ed')).toBeVisible()
  await expect(page.getByText(/^No pudimos mostrar/)).toHaveCount(0)
  await expect(noCargo(page)).toHaveCount(0)
  // Al volver a Resumen el límite empieza limpio (la `key` es por pestaña) y, con el documento aún roto, vuelve el aviso.
  await page.getByRole('tab', { name: /^Resumen/ }).click()
  await expect(page.getByText(/^No pudimos mostrar el resumen\./)).toBeVisible()
  await expect(noCargo(page)).toHaveCount(0)
})

test('si la raíz del editor revienta al pintar, sale el límite del proceso, y «Reintentar» lo vuelve a abrir', async ({ page }) => {
  await abrir(page)
  await estropearRespuestas(page, 'recargarProcesoAction', actividadesNulas)
  await recargarPorPrefijo(page)
  await expect(page.getByRole('heading', { name: 'No pudimos abrir este proceso' })).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText('Algo en sus datos no se pudo mostrar. Reintenta; si persiste, avisa al equipo.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Volver a procesos' })).toHaveAttribute('href', '/procesos')
  // Reintentar vuelve a pedir la página al servidor: el editor se abre con lo vigente (lo de la otra persona).
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByLabel('Objetivo', { exact: true })).toHaveValue('Lo escribió otra persona', { timeout: 10_000 })
  await expect(page.getByRole('heading', { name: 'No pudimos abrir este proceso' })).toHaveCount(0)
  await expect(noCargo(page)).toHaveCount(0)
})

test('Next 16.2.10 (React #310): si revienta con una server action en vuelo, el siguiente cambio de URL tumba la página', async ({ page }) => {
  // FALLO CONOCIDO, fijado tal como es HOY. Un conflicto de guardado mete el documento de la otra persona y, en el
  // mismo instante, sale `recargarProcesoAction`: la pestaña revienta con esa acción en vuelo. `LimitePestana` lo
  // atrapa (los pasos de antes pasan), pero el `Router` de Next queda con menos hooks de los que pide su próximo render,
  // y al cambiar de pestaña (`replaceState`) sale «This page couldn’t load». Reproducido en una app mínima con 16.2.10
  // y 16.2.12; no pasa con 16.3.0 ni después (Task 4.13).
  // CUANDO SE ACTUALICE NEXT (≥ 16.3, con `unstable_catchError` → `catchError` y `unstable_retry` → `retry` en
  // limite-pestana.tsx y error.tsx), esta prueba se pondrá en rojo: se invierte el final y pasa a exigir que Fases se
  // pinte y que «This page couldn’t load» no salga.
  await abrir(page)
  await estropearRespuestas(page, 'guardarProcesoAction', contactosRotos)
  await guardarComoOtroE2E(id, { objetivo: 'Lo escribió otra persona' })
  const alcance = page.getByLabel('Alcance', { exact: true })
  await alcance.fill('Alcance que choca')
  await alcance.press('Tab')
  // Lo que funciona: el límite de la pestaña atrapa el error y el resto del editor sigue.
  await expect(page.getByText(/^No pudimos mostrar el resumen\./)).toBeVisible({ timeout: 10_000 })
  await expect(titulo(page)).toBeVisible()
  // Lo que está roto (React #310): el cambio de pestaña tumba la página entera.
  await page.getByRole('tab', { name: /^Fases/ }).click()
  await expect(noCargo(page)).toBeVisible()
  await expect(page.locator('.fases-ed')).toHaveCount(0)
})
