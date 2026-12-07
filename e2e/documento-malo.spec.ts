import { test, expect, type Page } from '@playwright/test'
import * as M from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { procesoRealista } from '../tests/captura/_procesos-grandes'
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

/* Task 7.4b, fix round 1 (m4): un proceso guardado con los topes de antes (más actividades, decisiones y eventos que los de
   ahora) en el que una decisión, un evento y una nota apuntan a una actividad que el recorte quita. Se abre con las primeras
   de cada lista y sin errores: lo que apuntaba a la recortada se suelta al cargar (tests/captura/documento.test.ts). */
test('con más actividades que el tope y referencias a una que se recorta, se abre con las primeras', async ({ page }) => {
  test.slow()
  const doc = procesoRealista(TOPES.actividades + 10)
  doc.nombre = 'E2E · Documento malo'
  const m = doc.versiones.asis
  const claves = Object.keys(m.actividades)
  const fuera = claves[TOPES.actividades + 3]
  m.decisiones[1].origen = fuera
  m.decisiones[2].salidas[0].destino = fuera
  m.actividades[claves[3]].eventos.unshift({ ...M.nuevoEvento('limite'), id: 'e_va', destino: fuera })
  m.diagrama = { v: 2, notas: [{ id: 'Nota_tarea', texto: 'Ojo', ancla: 'Act_' + fuera, rx: 10, ry: -40, x: 100, y: 80 }] }
  await escribirDocumentoE2E(id, doc)
  const pestanas = await abrirSinErrores(page)
  await expect(page.getByRole('heading', { level: 1, name: 'E2E · Documento malo' })).toBeVisible()
  await expect(pestanas.getByRole('tab', { name: /^Actividades/ })).toHaveText(new RegExp('^Actividades\\s*' + TOPES.actividades + '(?!\\d)'))
})
