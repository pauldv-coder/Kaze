import { test, expect, type Page } from '@playwright/test'
import { borrarProcesoE2E, crearProcesoE2E, crearTobeE2E, enviarConVoboE2E, leerProcesoE2E, responderE2E } from './_datos'
import { diaDelNegocio } from '@/lib/data/metrics'
import { fechaCorta } from '@/lib/captura/modelo'

/* Task 7.4 · «Cambios pedidos en la aprobación» (spec §6.9): el Resumen enseña los comentarios de quien pidió cambios
   (quién, cuándo y qué), y «Copiar a preguntas» los pasa a las preguntas como una edición normal (se guarda y se
   deshace). Desde la pestaña Aprobación, el aviso de cambios pedidos lleva a esa sección. Task 7.4b (§6.9 enmendado): la
   sección es el historial de todas las rondas de la versión que terminaron en cambios, la más reciente primero, cada una
   con su número, su fecha y su «Copiar a preguntas». Cada prueba crea su proceso y lo borra con sus solicitudes. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const seccion = (page: Page) => page.getByRole('region', { name: 'Cambios pedidos en la aprobación' })
const preguntas = (page: Page) => page.locator('.preguntas > li')
const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const selector = (page: Page) => page.locator('.kz-versel__btn')
const opcion = (page: Page, nombre: RegExp | string) => page.getByRole('listbox', { name: 'Versión del proceso' }).getByRole('option', { name: nombre })
const ronda = (page: Page, nombre: string) => seccion(page).getByRole('group', { name: nombre, exact: true })
const preguntasGuardadas = async (procesoId: string) =>
  ((await leerProcesoE2E(procesoId)).documento.preguntas as { texto: string; origen: string }[]).map(q => q.texto + ' · ' + q.origen)

test('el Resumen enseña quién pidió cambios, cuándo y qué; «Copiar a preguntas» los pasa una vez, como una edición que se guarda y se deshace', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Cambios pedidos')
  const sol = await enviarConVoboE2E(id)
  // El documento de ejemplo ya trae preguntas: se comparan contra las de antes.
  const antes = await preguntasGuardadas(id)
  await page.goto(`/procesos/${id}?tab=resumen`)
  await expect(page.getByRole('heading', { name: 'Preguntas para la próxima sesión' })).toBeVisible()
  // En revisión nadie ha pedido cambios: no hay sección.
  await expect(seccion(page)).toHaveCount(0)

  await responderE2E(sol, 'Marta Ríos', 'cambios', 'Falta el paso de conciliación bancaria')
  await page.reload()
  await expect(seccion(page)).toBeVisible()
  const hoy = fechaCorta(diaDelNegocio(new Date()))
  await expect(seccion(page).getByRole('group')).toHaveCount(1)
  await expect(ronda(page, 'Ronda 1 · ' + hoy)).toBeVisible()
  const item = seccion(page).getByRole('listitem')
  await expect(item).toHaveCount(1)
  await expect(item).toContainText('Marta Ríos (Analista contable)')
  await expect(item).toContainText(hoy)
  await expect(item).toContainText('Falta el paso de conciliación bancaria')

  const copiar = seccion(page).getByRole('button', { name: 'Copiar a preguntas' })
  await expect(copiar).not.toHaveAttribute('aria-disabled')
  await copiar.click()
  const texto = 'Marta Ríos (Analista contable) pide: Falta el paso de conciliación bancaria'
  const pregunta = preguntas(page).filter({ hasText: texto })
  await expect(pregunta).toHaveCount(1)
  await expect(pregunta).toContainText('Aprobación')
  await expect(page.locator('.brindis')).toHaveText('Los cambios pedidos pasaron a las preguntas.')
  // Ya copiadas: el botón se apaga con su motivo sin soltar el foco, y pulsarlo no agrega otra
  // (`force`: Playwright no pulsa un aria-disabled, una persona sí puede).
  await expect(copiar).toBeFocused()
  await expect(copiar).toHaveAttribute('aria-disabled', 'true')
  await expect(copiar).toHaveAccessibleDescription('Ya están en las preguntas.')
  await copiar.click({ force: true })
  await expect(pregunta).toHaveCount(1)
  await expect.poll(() => preguntasGuardadas(id!)).toEqual([...antes, texto + ' · aprobacion'])

  // Es una edición más: se deshace, y el botón vuelve a servir.
  await page.keyboard.press('Control+z')
  await expect(pregunta).toHaveCount(0)
  await expect(copiar).not.toHaveAttribute('aria-disabled')
  await expect.poll(() => preguntasGuardadas(id!)).toEqual(antes)
  // La sección es de solo lectura: el comentario sigue ahí.
  await expect(item).toContainText('Falta el paso de conciliación bancaria')
})

test('en la pestaña Aprobación, el aviso de cambios pedidos lleva a la sección del Resumen, con el foco en ella', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Cambios pedidos ir')
  const sol = await enviarConVoboE2E(id)
  await responderE2E(sol, 'Marta Ríos', 'cambios', 'Falta un paso')
  await page.goto(`/procesos/${id}?tab=aprobacion`)
  await expect(page.getByText('Marta Ríos pidió cambios: edita esta versión y vuelve a enviarla.')).toBeVisible()
  await page.getByRole('button', { name: 'Ver en el Resumen' }).click()
  await expect(pestana(page, 'Resumen')).toHaveAttribute('aria-selected', 'true')
  await expect(seccion(page).getByRole('heading', { name: 'Cambios pedidos en la aprobación' })).toBeFocused()
  await expect(seccion(page)).toContainText('Falta un paso')
})

// Fix round 1 de la 7.2–7.4 (C-m7): el ancla es de la llegada desde el aviso. Cambiar de versión la olvida: si no, la
// pestaña de la otra versión (otro montaje) volvería a llevarse el foco, a la sección o a la pestaña.
test('el ancla es de la llegada: al cambiar de versión y volver, el foco se queda en el selector', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Cambios pedidos ancla')
  const sol = await enviarConVoboE2E(id)
  await responderE2E(sol, 'Marta Ríos', 'cambios', 'Falta un paso')
  await crearTobeE2E(id)
  await page.goto(`/procesos/${id}?tab=aprobacion`)
  await page.getByRole('button', { name: 'Ver en el Resumen' }).click()
  await expect(seccion(page).getByRole('heading', { name: 'Cambios pedidos en la aprobación' })).toBeFocused()
  await selector(page).click()
  await opcion(page, /To-Be v1/).click()
  await expect(selector(page)).toHaveAccessibleName(/To-Be v1/)
  await expect(selector(page)).toBeFocused()
  await selector(page).click()
  await opcion(page, /As-Is v1/).click()
  await expect(selector(page)).toHaveAccessibleName(/As-Is v1/)
  await expect(seccion(page)).toBeVisible()
  await page.waitForTimeout(300)
  await expect(selector(page)).toBeFocused()
})

test('el historial: cada ronda que terminó en cambios, la más reciente primero, con su número y fecha, también reenviada; «Copiar a preguntas» por ronda, sin duplicar', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Cambios pedidos historial')
  const conciliacion = 'Falta el paso de conciliación bancaria'
  const r1 = await enviarConVoboE2E(id)
  await responderE2E(r1, 'Marta Ríos', 'cambios', conciliacion)
  const r2 = await enviarConVoboE2E(id)
  await responderE2E(r2, 'Marta Ríos', 'aprobado')
  await responderE2E(r2, 'Rosa Álvarez', 'cambios', 'Revisar el plazo del cierre')
  const r3 = await enviarConVoboE2E(id)
  await responderE2E(r3, 'Marta Ríos', 'cambios', conciliacion)          // lo mismo que en la ronda 1
  await enviarConVoboE2E(id)                                              // ronda 4: en revisión, la traza sigue
  const antes = await preguntasGuardadas(id)
  const hoy = fechaCorta(diaDelNegocio(new Date()))
  await page.goto(`/procesos/${id}?tab=resumen`)
  await expect(seccion(page)).toBeVisible()
  await expect(seccion(page).getByRole('group')).toHaveCount(3)
  await expect(seccion(page).getByRole('group').nth(0)).toHaveAccessibleName('Ronda 3 · ' + hoy)
  await expect(seccion(page).getByRole('group').nth(1)).toHaveAccessibleName('Ronda 2 · ' + hoy)
  await expect(seccion(page).getByRole('group').nth(2)).toHaveAccessibleName('Ronda 1 · ' + hoy)
  await expect(ronda(page, 'Ronda 3 · ' + hoy).getByRole('listitem')).toHaveText(['Marta Ríos (Analista contable) · ' + hoy + conciliacion])
  await expect(ronda(page, 'Ronda 2 · ' + hoy).getByRole('listitem')).toHaveText(['Rosa Álvarez (Jefe de contabilidad) · ' + hoy + 'Revisar el plazo del cierre'])
  await expect(ronda(page, 'Ronda 1 · ' + hoy).getByRole('listitem')).toHaveText(['Marta Ríos (Analista contable) · ' + hoy + conciliacion])

  // Cada ronda copia lo suyo. Lo de la ronda 1 ya cubre lo de la 3 (el mismo texto): no se duplica.
  const copiar = (n: number) => ronda(page, 'Ronda ' + n + ' · ' + hoy).getByRole('button', { name: 'Copiar a preguntas' })
  await copiar(1).click()
  const q1 = 'Marta Ríos (Analista contable) pide: ' + conciliacion
  await expect(preguntas(page).filter({ hasText: q1 })).toHaveCount(1)
  await expect(copiar(1)).toBeFocused()
  for (const n of [1, 3]) {
    await expect(copiar(n)).toHaveAttribute('aria-disabled', 'true')
    await expect(copiar(n)).toHaveAccessibleDescription('Ya están en las preguntas.')
  }
  await copiar(3).click({ force: true })
  await expect(preguntas(page).filter({ hasText: q1 })).toHaveCount(1)
  await expect(copiar(2)).not.toHaveAttribute('aria-disabled')
  await copiar(2).click()
  const q2 = 'Rosa Álvarez (Jefe de contabilidad) pide: Revisar el plazo del cierre'
  await expect(preguntas(page).filter({ hasText: q2 })).toHaveCount(1)
  await expect(copiar(2)).toHaveAttribute('aria-disabled', 'true')
  await expect.poll(() => preguntasGuardadas(id!)).toEqual([...antes, q1 + ' · aprobacion', q2 + ' · aprobacion'])
})
