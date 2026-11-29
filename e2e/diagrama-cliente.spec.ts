import { test, expect } from '@playwright/test'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { crearProcesoE2E, borrarProcesoE2E, escribirDocumentoE2E } from './_datos'

/* Spec §5.3 (Task 4.6c): el editor no calcula el diagrama en el render del servidor. generarBPMN y
   revisarDiagrama corren solo en el cliente, diferidos: el HTML del servidor llega sin la alerta de la
   pestaña Diagrama, y la alerta aparece cuando el cliente termina de revisar. */

let id: string
test.beforeAll(async () => {
  id = await crearProcesoE2E('E2E · Diagrama en el cliente')
  // La semilla con una actividad sin nombre: un error del diagrama («ACT-01 no tiene nombre»), y
  // ninguna alerta en Actividades (las decisiones están bien).
  const crudo = JSON.parse(readFileSync(path.resolve(process.cwd(), 'reference/captura/ejemplos/semilla.json'), 'utf8'))
  const doc = documentoDesdePrototipo(crudo, {})
  doc.nombre = 'E2E · Diagrama en el cliente'
  doc.versiones.asis.actividades.a_descargar.nombre = ''
  await escribirDocumentoE2E(id, doc)
})
test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })

test('el HTML del servidor no trae la revisión del diagrama; el cliente la pinta al terminar', async ({ page }) => {
  const r = await page.request.get(`/procesos/${id}`)
  expect(r.status()).toBe(200)
  const html = await r.text()
  expect(html).toContain('E2E · Diagrama en el cliente')
  expect(html).not.toContain('tab__alerta')

  await page.goto(`/procesos/${id}`)
  const diagrama = page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: /^Diagrama/ })
  await expect(diagrama.locator('.tab__alerta')).toBeVisible()
  await expect(diagrama).toHaveAccessibleName(/hay algo por revisar/)
  // El «!» es decoración (aria-hidden): un lector oye «Diagrama (hay algo por revisar)», no «Diagrama!».
  await expect(diagrama).toHaveAccessibleName('Diagrama (hay algo por revisar)')
  await expect(diagrama.locator('.tab__alerta [aria-hidden="true"]')).toHaveText('!')
})

test('si el cálculo de la revisión falla, se dice, la pestaña lo marca y no se ve «Nada pendiente»', async ({ page }) => {
  // El worker de la revisión, cambiado por uno que responde que el cálculo falló (como si revisionDe lanzara).
  let pedido = false
  await page.route('**/_next/static/chunks/turbopack-worker-*', async route => {
    pedido = true
    await route.fulfill({ contentType: 'application/javascript',
      body: 'self.onmessage = e => self.postMessage({ id: e.data.id, ok: false, error: "prueba e2e" })' })
  })
  await page.goto(`/procesos/${id}`)
  await expect.poll(() => pedido).toBe(true)
  const revision = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Revisión', exact: true }) })
  await expect(revision.getByText('No se pudo revisar el diagrama.')).toBeVisible()
  await expect(revision.getByText('Nada pendiente en esta versión.')).toHaveCount(0)
  const diagrama = page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: /^Diagrama/ })
  await expect(diagrama).toHaveAccessibleName('Diagrama (hay algo por revisar)')
})
