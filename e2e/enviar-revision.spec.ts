import { test, expect, type Page } from '@playwright/test'
import {
  aprobarTodosE2E, borrarProcesoE2E, crearProcesoE2E, enviarARevisionE2E, escribirDocumentoE2E, guardarComoOtroE2E,
  leerProcesoE2E, numerosE2E, retirarE2E, solicitudesE2E,
} from './_datos'
import { controlarWorkers } from './_workers'
import type { Version } from '@/lib/captura/tipos'

/* Task 7.1 · «Enviar a revisión» desde la pestaña Aprobación (spec §6.1). Lo que es de esta tarea: la puerta (los
   bloqueos del prototipo y el aviso de sin correo), que la revisión que bloquea es la de la copia que se envía y no
   la del editor (la lección de la 6.3), el envío (la versión queda en revisión, la pestaña recarga la solicitud, el
   Word la encuentra y deshacer no toca lo enviado) y el conflicto de rev. Los escenarios K1–K8 de punta a punta son
   de la 7.7. Cada prueba crea su proceso y lo borra con sus solicitudes. Corre en los dos proyectos. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const enviar = (page: Page) => page.getByRole('button', { name: 'Enviar As-Is v1 a revisión', exact: true })
const etapa = (page: Page, nombre: string) => page.getByRole('group', { name: nombre, exact: true })
const chips = (page: Page, nombre: string) => etapa(page, nombre).locator('.selper__chip')
const brindis = (page: Page) => page.locator('.brindis')
const estadoCabecera = (page: Page) => page.locator('.kz-head__estado .kz-chip')
const panel = (page: Page) => page.locator('.kz-appr')
const fila = (page: Page, nombre: string) => panel(page).locator('.kz-appr__item').filter({ hasText: nombre })
const tieneMotivo = async (page: Page, motivo: string) => {
  await expect(enviar(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(enviar(page)).toHaveAccessibleDescription(motivo)
}
const nombreFase = (page: Page, fase: string) => page.getByRole('region', { name: fase }).getByRole('textbox', { name: 'Nombre de la fase' })

/** Las server actions de la página (llevan la cabecera `next-action`): las que terminaron y las que viajan. */
function contarAcciones(page: Page) {
  let enVuelo = 0, terminadas = 0
  const esAccion = (r: { headers(): Record<string, string> }) => 'next-action' in r.headers()
  page.on('request', r => { if (esAccion(r)) enVuelo += 1 })
  const fin = (r: { headers(): Record<string, string> }) => { if (esAccion(r)) { enVuelo -= 1; terminadas += 1 } }
  page.on('requestfinished', fin)
  page.on('requestfailed', fin)
  return { enVuelo: () => enVuelo, terminadas: () => terminadas }
}

async function abrirAprobacion(page: Page, procesoId: string) {
  await page.goto(`/procesos/${procesoId}?tab=aprobacion`)
  await expect(page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })).toBeVisible()
}

/** Cambia el documento guardado (sin subir el rev: se usa antes de abrir el editor). */
async function cambiarDocumento(procesoId: string, f: (d: Record<string, unknown> & { participantes: { id: string; correo: string }[]; versiones: { asis: Version } }) => void) {
  const doc = (await leerProcesoE2E(procesoId)).documento as Parameters<typeof f>[0]
  f(doc)
  await escribirDocumentoE2E(procesoId, doc)
}

test('la puerta: la RACI prellenada; una persona en las dos etapas y sin aprobador final bloquean con su motivo; sin correo solo avisa', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar puerta')
  await cambiarDocumento(id, d => { d.participantes.find(c => c.id === 'u_laura')!.correo = 'laura@' })
  await abrirAprobacion(page, id)
  await expect(page.getByRole('checkbox', { name: 'Pedir primero el visto bueno de las áreas que intervienen' })).toBeChecked()
  await expect(chips(page, '1 · Visto bueno de las áreas')).toHaveText([/^Marta Ríos · Analista contable/, /^Carlos Méndez · Jefe de tesorería/])
  await expect(chips(page, '2 · Aprobación final')).toHaveText([/^Rosa Álvarez · Jefe de contabilidad/, /^Laura Gómez · Gerente financiera/])
  // Sin correo válido avisa con el copy de §6.1, pero deja enviar.
  await expect(page.getByText('Sin correo válido: Laura Gómez. Puedes enviar igual y registrar su respuesta a mano, o agregarlo en el Resumen.')).toBeVisible()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  // Ni rastro de los datos del remitente: es el usuario de la sesión.
  await expect(page.getByLabel('Tu nombre')).toHaveCount(0)
  await expect(page.getByLabel('Tu correo')).toHaveCount(0)

  // Marta también en la final: bloquea, con el texto del prototipo.
  await page.getByLabel('2 · Aprobación final').selectOption({ label: 'Marta Ríos · Analista contable (da visto bueno)' })
  const repetida = 'Una persona no puede estar en las dos etapas: Marta Ríos.'
  await expect(page.getByText(repetida, { exact: true })).toBeVisible()
  await tieneMotivo(page, repetida)
  await enviar(page).click({ force: true })
  await page.waitForTimeout(800)
  expect(await solicitudesE2E(id)).toEqual([])
  await etapa(page, '2 · Aprobación final').getByRole('button', { name: 'Quitar a Marta Ríos' }).click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')

  // Sin visto bueno, la final pasa a ser la única etapa; sin nadie en ella, «Elige quién aprueba al final.».
  await page.getByRole('checkbox', { name: 'Pedir primero el visto bueno de las áreas que intervienen' }).uncheck()
  await expect(etapa(page, '1 · Visto bueno de las áreas')).toHaveCount(0)
  for (const n of ['Rosa Álvarez', 'Laura Gómez']) await etapa(page, 'Aprobación final').getByRole('button', { name: 'Quitar a ' + n }).click()
  await tieneMotivo(page, 'Elige quién aprueba al final.')
  await expect(page.getByText('Elige quién aprueba al final.', { exact: true })).toBeVisible()
  // El foco no cayó al body al quitar el último chip.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
  expect(await solicitudesE2E(id)).toEqual([])
})

test('un diagrama con errores bloquea el envío, con «Ver en el diagrama»', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar con errores')
  // Una actividad sin nombre: un error del diagrama (revisarDiagrama).
  await cambiarDocumento(id, d => { Object.values(d.versiones.asis.actividades)[0].nombre = '' })
  await abrirAprobacion(page, id)
  const aviso = page.getByText(/^El diagrama tiene un error: corrígelos antes de enviarlo\. Una versión aprobada no se puede editar, y con errores no se podría exportar\.$/)
  await expect(aviso).toBeVisible()
  await tieneMotivo(page, 'El diagrama tiene un error: corrígelos antes de enviarlo.')
  await enviar(page).click({ force: true })
  await page.waitForTimeout(800)
  expect(await solicitudesE2E(id)).toEqual([])
  await page.getByRole('button', { name: 'Ver en el diagrama' }).click()
  await expect(pestana(page, 'Diagrama')).toHaveAttribute('aria-selected', 'true')
})

test('la puerta es la revisión de la copia que se envía, no la del editor (que mientras recalcula enseña la anterior)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar revisión vieja')
  const w = await controlarWorkers(page)
  await page.goto(`/procesos/${id}?tab=actividades&sub=caracterizar`)
  await expect(page.locator('.ficha__t')).toBeVisible()
  await expect.poll(() => w.recibidos()).toBeGreaterThan(0)
  // Desde aquí, lo que se le pide al worker del editor queda retenido: el editor sigue con la revisión sin errores.
  await w.retener()
  // Una decisión sin caminos: errores del diagrama que la revisión del editor todavía no ve.
  const rotulo = 'Enviar informe de conciliación al cliente'
  if ((page.viewportSize()?.width ?? 1280) > 860) await page.getByRole('navigation', { name: 'Actividades por caracterizar' }).locator('.lf__i').filter({ hasText: rotulo }).click()
  else await page.getByRole('combobox', { name: 'Actividad', exact: true }).selectOption({ label: 'ACT-07 · ' + rotulo })
  await expect(page.locator('.ficha__t')).toHaveText(rotulo)
  const decision = page.locator('article.ficha').getByRole('region', { name: 'Decisión', exact: true })
  await decision.getByRole('button', { name: '+ Agregar decisión' }).click()
  await decision.getByRole('form', { name: 'Editar decisión' }).getByLabel('¿Qué se decide?').fill('¿El cliente pidió el informe en PDF?')
  await decision.getByRole('form', { name: 'Editar decisión' }).getByLabel('¿Qué se decide?').press('Enter')
  await expect(decision.locator('.kz-dec__q')).toHaveText(['¿El cliente pidió el informe en PDF?'])
  await expect(pestana(page, 'Diagrama').locator('.tab__alerta')).toHaveCount(0)

  await pestana(page, 'Aprobación').click()
  await expect(page.getByText(/^El diagrama tiene \d+ errores: corrígelos antes de enviarlo\./)).toBeVisible({ timeout: 30_000 })
  await expect(enviar(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(enviar(page)).toHaveAccessibleDescription(/^El diagrama tiene \d+ errores: corrígelos antes de enviarlo\.$/)
  await enviar(page).click({ force: true })
  await page.waitForTimeout(1500)
  expect(await solicitudesE2E(id)).toEqual([])
  await w.soltar()
  await expect(pestana(page, 'Diagrama').locator('.tab__alerta')).toHaveCount(1)
})

test('enviar: lo pendiente se guarda antes, la versión queda en revisión con su solicitud, el foco no cae, el Word la encuentra y deshacer no la toca', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', e => errores.push(e.message))
  id = await crearProcesoE2E('E2E · Enviar')
  const antes = await numerosE2E(id)
  await page.goto(`/procesos/${id}?tab=fases`)
  // Un cambio que todavía no se guardó cuando se pulsa «Enviar»: sale antes, y la fotografía lo lleva.
  await nombreFase(page, 'Fase 1: Preparación').fill('Alistamiento')
  await nombreFase(page, 'Fase 1: Preparación').press('Tab')
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()

  const titulo = page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })
  await expect(titulo).toBeVisible()
  await expect(titulo).toBeFocused()
  await expect(estadoCabecera(page)).toHaveText('En revisión')
  await expect(panel(page).getByRole('heading', { name: 'Aprobación de As-Is v1' })).toBeVisible()
  for (const n of ['Marta Ríos', 'Carlos Méndez', 'Rosa Álvarez', 'Laura Gómez']) await expect(fila(page, n)).toContainText('Pendiente')
  await expect(panel(page).locator('.kz-appr__etapa-e')).toHaveText(['En curso', 'En espera'])
  await expect(panel(page).getByText('Se abre cuando lleguen todos los vistos buenos.')).toBeVisible()
  await expect(enviar(page)).toHaveCount(0)

  const [s, ...otras] = await solicitudesE2E(id)
  expect(otras).toEqual([])
  expect(s).toMatchObject({ estado: 'revision', ronda: 1, con_vobo: true })
  expect(s.personas.map(p => [p.etapa, p.nombre])).toEqual([['vobo', 'Marta Ríos'], ['vobo', 'Carlos Méndez'], ['final', 'Rosa Álvarez'], ['final', 'Laura Gómez']])
  // El SVG del diagrama, dibujado en el navegador y saneado en el servidor; la fotografía, con lo guardado antes.
  expect(s.diagrama_svg).toMatch(/^<svg[\s>]/)
  expect(s.diagrama_svg).toContain('Alistamiento')
  expect(JSON.stringify(s.fotografia)).toContain('Alistamiento')
  expect((await numerosE2E(id)).rev).toBeGreaterThanOrEqual(antes.rev + 2)   // el guardado y el envío

  // Deshacer no cruza la versión enviada (4.12): lo dice y no cambia nada.
  await page.keyboard.press('Control+z')
  await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
  await page.waitForTimeout(1200)
  expect(((await leerProcesoE2E(id)).documento as unknown as { versiones: { asis: Version } }).versiones.asis.fases[0].nombre).toBe('Alistamiento')

  // La lista del editor ya trae la solicitud: el Word de la versión en revisión sale de su fotografía.
  await page.getByRole('button', { name: 'Exportar documento' }).click()
  const word = page.getByRole('dialog', { name: 'Exportar documento del proceso' }).getByRole('button', { name: 'Descargar Word', exact: true })
  await expect(word).not.toHaveAttribute('aria-disabled', { timeout: 30_000 })
  await expect(page.getByText('No se encontró la versión enviada', { exact: false })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Exportar documento del proceso' })).toHaveCount(0)
  await pestana(page, 'Actividades').click()
  await expect(page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen.', { exact: false })).toBeVisible()
  expect(errores).toEqual([])
})

test('conflicto: otra persona guardó antes; no se envía, se ve lo suyo y el siguiente intento entra', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar conflicto')
  const acciones = contarAcciones(page)
  await abrirAprobacion(page, id)
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  // La comprobación del rev al montar el editor y la recarga de la pestaña ya volvieron: lo de la otra persona no
  // llega con ellas (se adoptaría antes de pulsar) sino con el envío.
  await expect.poll(() => acciones.terminadas()).toBeGreaterThanOrEqual(2)
  await expect.poll(() => acciones.enVuelo()).toBe(0)
  await guardarComoOtroE2E(id, { objetivo: 'Objetivo escrito por otra persona' })
  await enviar(page).click()
  await expect(brindis(page)).toContainText('Alguien más actualizó este proceso: no se envió As-Is v1 a revisión. Vuelve a intentarlo.')
  expect(await solicitudesE2E(id)).toEqual([])
  // Lo de la otra persona entra (nada propio en juego) y el foco vuelve al botón.
  await expect(page.locator('.kz-head__sub')).toHaveText('Objetivo escrito por otra persona')
  await expect(enviar(page)).toBeFocused()
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  await enviar(page).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const [s] = await solicitudesE2E(id)
  expect(s.estado).toBe('revision')
  expect(JSON.stringify(s.fotografia)).toContain('Objetivo escrito por otra persona')
})

test('la pestaña recarga la solicitud al volver a ella y con «Actualizar» (con el estado de la versión)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar seguimiento')
  const sol = await enviarARevisionE2E(id)                 // solo Rosa Álvarez, en la aprobación final
  await page.goto(`/procesos/${id}?tab=aprobacion`)
  await expect(page.getByRole('heading', { name: 'Aprobación final' })).toBeVisible()
  await expect(fila(page, 'Rosa Álvarez')).toContainText('Pendiente')
  // La retiran (sin subir el rev): al volver a la pestaña, la versión está en borrador y se puede enviar de nuevo.
  await pestana(page, 'Resumen').click()
  await retirarE2E(sol)
  await pestana(page, 'Aprobación').click()
  await expect(page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })).toBeVisible()
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  await enviar(page).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const nueva = (await solicitudesE2E(id)).find(s => s.estado === 'revision')!
  // Responden todos por el enlace: «Actualizar» trae las respuestas y el estado de la versión.
  await aprobarTodosE2E(nueva.id)
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(fila(page, 'Laura Gómez')).toContainText('Aprobó')
  await expect(fila(page, 'Marta Ríos')).toContainText('Dio su visto bueno')
  await expect(estadoCabecera(page)).toHaveText('Aprobado')
  await expect(page.getByRole('heading', { name: 'Versiones aprobadas' })).toBeVisible()
  await expect(page.getByText(/As-Is v1 · aprobada el .+ por Rosa Álvarez \(Jefe de contabilidad\) y Laura Gómez \(Gerente financiera\), con el visto bueno de Marta Ríos \(Analista contable\) y Carlos Méndez \(Jefe de tesorería\)/)).toBeVisible()
})
