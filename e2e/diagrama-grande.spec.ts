import { test, expect, type Page } from '@playwright/test'
import { dentroDeTopes, procesoRealista } from '../tests/captura/_procesos-grandes'
import { crearProcesoE2E, borrarProcesoE2E, escribirDocumentoE2E, guardarComoOtroE2E, leerProcesoE2E } from './_datos'

/* Task 4.7b (de la 4.6c) · El diagrama no congela la escritura. En un proceso realista de 200 pasos,
   generarBPMN + revisarDiagrama tardan ~0,5 s; el editor los calcula en un Web Worker, así que tras cada
   cambio el hilo principal no se queda ocupado ese medio segundo. Se mide con las tareas largas del
   navegador (PerformanceObserver `longtask`, > 50 ms) mientras se escribe. */

const NOMBRE = 'E2E · Diagrama grande'
const SIN_NOMBRE = 'a_0042'
let id: string
test.beforeEach(async ({}, info) => {
  id = await crearProcesoE2E(`${NOMBRE} ${info.project.name}`)
  // Dentro de los topes (Task 7.4b, fix round 1: 30 decisiones; el realista de 200 trae 40, y 33 eventos de los 40).
  const doc = dentroDeTopes(procesoRealista(200))
  doc.nombre = `${NOMBRE} ${info.project.name}`
  doc.versiones.asis.actividades[SIN_NOMBRE].nombre = ''   // un error del diagrama, para ver que la revisión llega
  await escribirDocumentoE2E(id, doc)
})
test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

const objetivo = (page: Page) => page.getByLabel('Objetivo', { exact: true })
const alcance = (page: Page) => page.getByLabel('Alcance', { exact: true })
const errorDiagrama = (page: Page) => page.getByRole('button', { name: /^El diagrama tiene un error:/ })

/** Las tareas largas del hilo principal desde ahora (ms). */
async function medirTareasLargas(page: Page): Promise<() => Promise<number[]>> {
  await page.evaluate(() => {
    const largas: number[] = []
    Object.assign(window, { __tareasLargas: largas })
    new PerformanceObserver(l => { for (const e of l.getEntries()) largas.push(Math.round(e.duration)) }).observe({ type: 'longtask' })
  })
  return () => page.evaluate(() => (window as unknown as { __tareasLargas: number[] }).__tareasLargas.slice())
}

test('escribir en un proceso de 200 pasos no espera al diagrama', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto(`/procesos/${id}`)
  await expect(objetivo(page)).toBeVisible()
  // La revisión llega (calculada fuera del hilo): la pestaña y el Resumen muestran el error.
  const diagrama = page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: /^Diagrama/ })
  await expect(diagrama.locator('.tab__alerta')).toBeVisible({ timeout: 30_000 })
  await expect(errorDiagrama(page)).toBeVisible()

  const tareas = await medirTareasLargas(page)
  // Cada vuelta cambia el documento (y pide otra revisión) y sigue escribiendo enseguida en otro campo.
  for (let i = 0; i < 5; i++) {
    await objetivo(page).fill('Objetivo ' + i)
    await alcance(page).click()
    await alcance(page).pressSequentially('abc', { delay: 20 })
    await objetivo(page).click()
  }
  await page.waitForTimeout(2500)
  const largas = await tareas()
  console.log('tareas largas (ms):', JSON.stringify(largas))
  // Sin el worker (el cálculo en el hilo, como en la 4.6c), cada cambio deja una tarea de ~210–300 ms en
  // Chromium (medido en la 4.7b); con el worker, ninguna pasa de 50 ms. 150 deja margen a los dos lados.
  expect(Math.max(0, ...largas)).toBeLessThan(150)
  await expect(errorDiagrama(page)).toBeVisible()
  // Se calculó fuera del hilo principal.
  expect(page.workers().length).toBeGreaterThanOrEqual(1)

  // Y la revisión sigue al documento: si otra persona le pone nombre a la actividad, al llegar su versión
  // (por el conflicto) el error desaparece.
  const d = await leerProcesoE2E(id)
  const versiones = structuredClone(d.documento.versiones) as { asis: { actividades: Record<string, { nombre: string }> } }
  versiones.asis.actividades[SIN_NOMBRE].nombre = 'Revisar el paso 42'
  await guardarComoOtroE2E(id, { versiones })
  await objetivo(page).fill('Objetivo que choca')
  await objetivo(page).press('Tab')
  await expect(page.getByText('Alguien más actualizó este proceso: ves la versión más reciente.')).toBeVisible({ timeout: 10_000 })
  await expect(errorDiagrama(page)).toBeHidden({ timeout: 30_000 })
  await expect(diagrama.locator('.tab__alerta')).toHaveCount(0)
})
