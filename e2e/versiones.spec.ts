import { test, expect, type Page } from '@playwright/test'
import {
  abrirSolicitudSinRevE2E, aprobarE2E, borrarProcesoE2E, crearProcesoE2E, enviarARevisionE2E, estadosSolicitudesE2E, leerProcesoE2E, numerosE2E,
} from './_datos'
import type { Version } from '@/lib/captura/tipos'

/* Task 4.12 · ESCENARIOS J1–J3 (versiones) y, de su «Antes de empezar», el bloqueo que llega mientras se
   edita: la recarga suelta la copia rechazada (`descartar()`), el indicador no se queda en rojo y «Crear
   As-Is v2 para editar» corre. El As-Is se pone en revisión con `aprobacion_enviar` y se aprueba con
   `aprobacion_registrar`, por el cliente de servicio. Corre en los dos proyectos; cada prueba crea su proceso. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const selector = (page: Page) => page.locator('.kz-versel__btn')
const opcion = (page: Page, nombre: RegExp | string) => page.getByRole('listbox', { name: 'Versión del proceso' }).getByRole('option', { name: nombre })
const indicador = (page: Page) => page.locator('.kz-head .kz-save__txt')
const brindis = (page: Page) => page.locator('.brindis')
const alta = (page: Page) => page.getByRole('textbox', { name: /^Agregar actividad en / })
const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const tobeDe = async () => ((await leerProcesoE2E(id!)).documento as unknown as { versiones: { tobe: Version | null } }).versiones.tobe

test('J1 y J3 · en revisión, el tablero y la ficha son de solo lectura; «Crear As-Is v2 para editar» abre la v2 en borrador', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', e => errores.push(e.message))
  id = await crearProcesoE2E('E2E · Versiones revisión')
  const solicitud = await enviarARevisionE2E(id)
  await page.goto(`/procesos/${id}?tab=actividades`)
  const aviso = page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen. Una versión nueva deberá aprobarse otra vez.')
  await expect(aviso).toBeVisible()
  // J1: sin altas ni asas, y un clic abre la ficha sin poder editarla.
  await expect(page.locator('.kz-board--lectura')).toBeVisible()
  await expect(alta(page)).toHaveCount(0)
  await expect(page.locator('.kz-grip')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ Nueva fase' })).toHaveCount(0)
  await page.locator('[data-clave]').first().click()
  await expect(page.getByLabel('Nombre (verbo + objeto)')).toBeDisabled()
  await expect(page.getByLabel('Responsable (rol)', { exact: true })).toBeDisabled()

  // J3: la versión siguiente, en borrador, y la solicitud abierta queda retirada.
  const antes = await numerosE2E(id)
  await page.getByRole('button', { name: 'Crear As-Is v2 para editar' }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v2')
  await expect(aviso).toBeHidden()
  await expect(page.getByLabel('Nombre (verbo + objeto)')).toBeEnabled()
  await expect(indicador(page)).toHaveText(/^Guardado/)
  expect(await numerosE2E(id)).toEqual({ asis: 2, tobe: null, rev: antes.rev + 1 })
  expect(await estadosSolicitudesE2E(id)).toEqual([{ id: solicitud, numero: 1, estado: 'retirada' }])
  await selector(page).click()
  await expect(opcion(page, /Actual · As-Is v2\s*Borrador/)).toBeVisible()
  await page.keyboard.press('Escape')
  // El editor quedó con el rev nuevo: un cambio se guarda sin conflicto.
  await pestana(page, 'Resumen').click()
  await page.getByLabel('Objetivo', { exact: true }).fill('Objetivo de la v2')
  await page.getByLabel('Objetivo', { exact: true }).press('Tab')
  await expect.poll(async () => (await leerProcesoE2E(id!)).documento.objetivo).toBe('Objetivo de la v2')
  await expect(brindis(page)).not.toContainText('Alguien más')
  expect(errores).toEqual([])
})

test('J2 · con el As-Is aprobado, «+ Crear To-Be desde el As-Is» pide confirmación y crea el To-Be v1 en borrador', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones aprobado')
  await aprobarE2E(await enviarARevisionE2E(id))
  await page.goto(`/procesos/${id}`)
  await expect(page.getByText('As-Is v1 está aprobada: nadie la edita. Una versión nueva deberá aprobarse otra vez.')).toBeVisible()
  const confirmacion = page.getByText('El To-Be empieza como copia del As-Is v1. Las mejoras se registran ahí; el As-Is no cambia.')
  // Cancelar no crea nada.
  await selector(page).click()
  await opcion(page, '+ Crear To-Be desde el As-Is').click()
  await expect(confirmacion).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirmacion).toBeHidden()
  expect((await numerosE2E(id)).tobe).toBeNull()

  const antes = await numerosE2E(id)
  await selector(page).click()
  await opcion(page, '+ Crear To-Be desde el As-Is').click()
  await page.getByRole('button', { name: 'Crear To-Be', exact: true }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Propuesto · To-Be v1')
  await expect(confirmacion).toBeHidden()
  await selector(page).click()
  await expect(opcion(page, /Propuesto · To-Be v1\s*Borrador/)).toBeVisible()
  await expect(opcion(page, /Actual · As-Is v1\s*Aprobado/)).toBeVisible()
  await expect(opcion(page, '+ Crear To-Be desde el As-Is')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(await numerosE2E(id)).toEqual({ asis: 1, tobe: 1, rev: antes.rev + 1 })
  // Lo armó el servidor con crearTobe(): cada actividad del To-Be apunta a la del As-Is de la que sale.
  const tobe = await tobeDe()
  expect(Object.values(tobe!.actividades).length).toBe(9)
  expect(Object.values(tobe!.actividades).every(a => typeof a.origenClave === 'string')).toBe(true)
  // El To-Be se edita: el tablero tiene sus altas.
  await pestana(page, 'Actividades').click()
  await expect(alta(page).first()).toBeVisible()
  await expect(page).toHaveURL(/[?&]v=tobe/)
})

test('un bloqueo mientras se edita: la recarga suelta la copia rechazada, el indicador no queda en rojo y se puede crear la v2', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones bloqueo')
  await page.goto(`/procesos/${id}?tab=fases`)
  const nombre = page.getByRole('region', { name: 'Fase 1: Preparación' }).getByRole('textbox', { name: 'Nombre de la fase' })
  await expect(nombre).toBeEnabled()
  // Otra persona lo envió a revisión sin que el rev del editor lo sepa: su guardado recibe `bloqueada`.
  await abrirSolicitudSinRevE2E(id)
  await nombre.fill('Alistamiento')
  await nombre.press('Tab')
  await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
  // La recarga dejó lo del servidor: la fase vuelve, el indicador no se queda en «No se pudo guardar».
  await expect(page.getByRole('region', { name: 'Fase 1: Preparación' }).getByRole('textbox', { name: 'Nombre de la fase' })).toHaveValue('Preparación')
  await expect(indicador(page)).toHaveText(/^Guardado/)
  await expect(page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen.', { exact: false })).toBeVisible()
  // Deshacer no tiene nada que cruzar: la historia empezó de nuevo con la copia del servidor.
  await expect(page.getByRole('button', { name: /^Deshacer/ })).toBeDisabled()
  // Y la cola ya no retiene la copia rechazada: la versión siguiente corre.
  await page.getByRole('button', { name: 'Crear As-Is v2 para editar' }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v2')
  await expect(indicador(page)).toHaveText(/^Guardado/)
  expect((await numerosE2E(id)).asis).toBe(2)
  const n = page.getByRole('region', { name: 'Fase 1: Preparación' }).getByRole('textbox', { name: 'Nombre de la fase' })
  await n.fill('Alistamiento')
  await n.press('Tab')
  await expect.poll(async () => ((await leerProcesoE2E(id!)).documento as unknown as { versiones: { asis: Version } }).versiones.asis.fases[0].nombre).toBe('Alistamiento')
})
