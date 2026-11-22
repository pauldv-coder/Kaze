import { test, expect, type Page } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, escribirDocumentoE2E } from './_datos'

/* Task 4.6c: un documento con otra forma, escrito directo en la base (un bug del cliente, una pestaña
   vieja tras un deploy o un PATCH a mano a PostgREST), dejaba el proceso inservible para todos: el SSR
   del editor lanzaba un TypeError y se veía «No pudimos cargar esta pantalla». Ahora se abre.
   Corre en los dos proyectos (escritorio y móvil): cada corrida crea su propio proceso. */

let id: string
test.beforeAll(async () => { id = await crearProcesoE2E('E2E · Documento malo') })
test.afterAll(async () => { if (id) await borrarProcesoE2E(id) })

async function abrirSinErrores(page: Page) {
  const errores: string[] = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
  const r = await page.goto(`/procesos/${id}`)
  expect(r?.status()).toBe(200)
  await expect(page.getByText(/No pudimos/)).toHaveCount(0)
  const pestanas = page.getByRole('tablist', { name: 'Vistas del proceso' })
  for (const t of ['Fases', 'Actividades', 'Diagrama', 'Aprobación', 'Resumen']) {
    await pestanas.getByRole('tab', { name: new RegExp('^' + t) }).click()
    await expect(pestanas.getByRole('tab', { name: new RegExp('^' + t) })).toHaveAttribute('aria-selected', 'true')
  }
  await expect(page.getByText(/No pudimos/)).toHaveCount(0)
  expect(errores).toEqual([])
  return pestanas
}

test('el documento de la revisión adversarial ({ versiones: { asis: {}, tobe: null } }) se abre vacío', async ({ page }) => {
  await escribirDocumentoE2E(id, { versiones: { asis: {}, tobe: null } })
  const pestanas = await abrirSinErrores(page)
  await expect(pestanas.getByRole('tab', { name: /^Fases/ })).toHaveText(/^Fases\s*0/)
  await expect(pestanas.getByRole('tab', { name: /^Actividades/ })).toHaveText(/^Actividades\s*0/)
})

test('con basura en fases, actividades, decisiones y diagrama, se abre con lo que vale', async ({ page }) => {
  await escribirDocumentoE2E(id, {
    nombre: 'E2E · Documento malo', participantes: 'x', inicio: null,
    versiones: {
      asis: {
        fases: [{ id: 'f_1', nombre: 'Única', actividades: ['a_1', 'no_existe', 'a_1', 'constructor'] }, null, 'x'],
        sinFase: { 0: 'a_2' },
        actividades: { a_1: { clave: 'a_1', nombre: 'Revisar extracto', eventos: 5, formatos: [null], ciclo: 'x' }, a_2: null, constructor: {} },
        decisiones: [{ clave: 'd_1', origen: 'a_1', tipo: 'rara', salidas: null }, 7],
        diagrama: { notas: 'x', rutas: { F: { puntos: [null] } } },
      },
      tobe: 'x',
    },
  })
  const pestanas = await abrirSinErrores(page)
  await expect(page.getByRole('heading', { level: 1, name: 'E2E · Documento malo' })).toBeVisible()
  await expect(pestanas.getByRole('tab', { name: /^Fases/ })).toHaveText(/^Fases\s*1/)
  await expect(pestanas.getByRole('tab', { name: /^Actividades/ })).toHaveText(/^Actividades\s*1/)
})
