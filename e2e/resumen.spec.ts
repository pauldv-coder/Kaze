import { test, expect, type Page } from '@playwright/test'
import {
  crearProcesoE2E, borrarProcesoE2E, escribirDocumentoE2E, leerProcesoE2E, crearSolicitudRetiradaE2E, guardarComoOtroE2E,
} from './_datos'

/* Task 4.7a · La pestaña Resumen (ESCENARIOS C1–C6): ficha, contactos y RACI, vínculos (cliente y A3),
   el prefijo del código por `cola.exclusivo` y los topes del documento en la interfaz.
   Corre en los dos proyectos (escritorio y móvil). Cada prueba crea su propio proceso: casi todas lo
   cambian (prefijo, contactos, cliente). */

let id: string
test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Resumen ${info.project.name} ${Date.now()}`) })
test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

const AVISO_CONFLICTO = 'Alguien más actualizó este proceso: ves la versión más reciente.'
const contactos = (page: Page) => page.getByRole('region', { name: 'Contactos y RACI' })
const codigos = (page: Page) => contactos(page).locator('td.contactos__cod')
const prefijo = (page: Page) => page.getByRole('textbox', { name: 'Prefijo del código' })
const cambiarPrefijo = (page: Page) => page.getByRole('button', { name: 'Cambiar prefijo' })
const objetivo = (page: Page) => page.getByLabel('Objetivo', { exact: true })
const indicador = (page: Page) => page.locator('.kz-head .kz-save__txt')
const doc = async () => (await leerProcesoE2E(id)).documento

async function abrir(page: Page) {
  await page.goto(`/procesos/${id}`)
  await expect(contactos(page)).toBeVisible()
}

test('C1 · la tabla de contactos y un correo inválido', async ({ page }) => {
  await abrir(page)
  await expect(contactos(page).getByRole('columnheader')).toHaveText(['Nombre', 'Cargo', 'Área', 'Correo', 'Papel', 'Código', 'Acciones'])
  const correo = contactos(page).getByRole('textbox', { name: 'Correo' }).first()
  await expect(correo).toHaveValue('marta.rios@ejemplo.co')
  await expect(correo).not.toHaveAttribute('aria-invalid', 'true')
  await correo.fill('malo')
  await correo.press('Tab')
  await expect(correo).toHaveAttribute('aria-invalid', 'true')
  await expect(contactos(page).getByText('Revisa el correo')).toBeVisible()
  await expect.poll(async () => ((await doc()).participantes as { correo: string }[])[0].correo).toBe('malo')
})

test('C2 · los códigos de los contactos', async ({ page }) => {
  await abrir(page)
  const textos = await codigos(page).allTextContents()
  expect(textos).toHaveLength(5)
  for (const t of textos) expect(t).toMatch(/^CBM-0\d-[A-Z2-9]{4}$/)
  expect(textos[0]).toBe('CBM-01-P3GM')
})

test('C3 · «+ Contacto» toma el número siguiente, que solo crece', async ({ page }) => {
  await abrir(page)
  const agregar = contactos(page).getByRole('button', { name: '+ Contacto' })
  await agregar.click()
  await expect(codigos(page)).toHaveCount(6)
  await expect(codigos(page).nth(5)).toHaveText(/^CBM-06-[A-Z2-9]{4}$/)
  // Quitar el nuevo no devuelve su número: el siguiente es el 07.
  await contactos(page).getByRole('button', { name: 'Quitar', exact: true }).nth(5).click()
  await expect(codigos(page)).toHaveCount(5)
  await agregar.click()
  await expect(codigos(page).nth(5)).toHaveText(/^CBM-07-[A-Z2-9]{4}$/)
  await expect.poll(async () => (await doc()).numSiguiente).toBe(8)
  await page.reload()
  await expect(codigos(page).nth(5)).toHaveText(/^CBM-07-[A-Z2-9]{4}$/)
})

test('C4 · el prefijo cambia los códigos y se guarda', async ({ page }) => {
  await abrir(page)
  await expect(prefijo(page)).toHaveValue('CBM')
  // Uno inválido no sale.
  await prefijo(page).fill('x')
  await cambiarPrefijo(page).click()
  await expect(page.getByText('El prefijo lleva de 2 a 4 letras o números.')).toBeVisible()
  await expect(codigos(page).first()).toHaveText('CBM-01-P3GM')
  await prefijo(page).fill('cbx')
  await cambiarPrefijo(page).click()
  await expect(codigos(page).first()).toHaveText('CBX-01-P3GM')
  await expect(prefijo(page)).toHaveValue('CBX')
  await expect.poll(async () => (await leerProcesoE2E(id)).prefijo).toBe('CBX')
  await page.reload()
  await expect(codigos(page).first()).toHaveText('CBX-01-P3GM')
})

test('C4 · con una edición pendiente, el prefijo espera a que se guarde: sin conflicto', async ({ page }) => {
  await abrir(page)
  // El prefijo tarda más que la demora del guardado (800 ms): si saliera sin vaciar antes la cola, el
  // guardado pendiente saldría durante el viaje con el rev viejo y daría conflicto.
  const orden: string[] = []
  await page.route(`**/procesos/${id}**`, async route => {
    const req = route.request()
    const cuerpo = req.postData() ?? ''
    if (req.method() === 'POST' && req.headers()['next-action']) {
      if (cuerpo.includes('"CBZ"')) { orden.push('prefijo'); await new Promise(r => setTimeout(r, 1500)) }
      else if (cuerpo.includes('Objetivo antes del prefijo')) orden.push('guardado')
    }
    await route.continue()
  })
  await objetivo(page).fill('Objetivo antes del prefijo')
  await objetivo(page).press('Tab')
  // Sin esperar la demora: la edición sigue pendiente cuando se pide el prefijo.
  await prefijo(page).fill('CBZ')
  await cambiarPrefijo(page).click()
  await expect(codigos(page).first()).toHaveText('CBZ-01-P3GM')
  // La cola guardó primero lo pendiente y después corrió la acción.
  expect(orden).toEqual(['guardado', 'prefijo'])
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await expect.poll(async () => { const p = await leerProcesoE2E(id); return [p.prefijo, p.documento.objetivo] })
    .toEqual(['CBZ', 'Objetivo antes del prefijo'])
  await expect(indicador(page)).toHaveText(/^Guardado/)
})

test('C4 · lo que se edita mientras viaja el prefijo sale después, con el rev nuevo', async ({ page }) => {
  await abrir(page)
  const orden: string[] = []
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  const esAccion = (m: string, h: Record<string, string>) => m === 'POST' && !!h['next-action']
  await page.route(`**/procesos/${id}**`, async route => {
    const req = route.request()
    const cuerpo = req.postData() ?? ''
    if (esAccion(req.method(), req.headers()) && cuerpo.includes('"CBY"')) {
      orden.push('prefijo sale')
      await suelto
    } else if (esAccion(req.method(), req.headers()) && cuerpo.includes('Durante el prefijo')) {
      orden.push('guardado sale')
    }
    await route.continue()
  })
  page.on('response', r => { if ((r.request().postData() ?? '').includes('"CBY"')) orden.push('prefijo vuelve') })
  await prefijo(page).fill('CBY')
  await cambiarPrefijo(page).click()
  await expect.poll(() => orden).toEqual(['prefijo sale'])
  await objetivo(page).fill('Durante el prefijo')
  await objetivo(page).press('Tab')
  // Más que la demora del guardado: la cola lo retiene mientras la acción tiene el rev.
  await page.waitForTimeout(1500)
  expect(orden).toEqual(['prefijo sale'])
  soltar()
  await expect(codigos(page).first()).toHaveText('CBY-01-P3GM')
  await expect.poll(async () => { const p = await leerProcesoE2E(id); return [p.prefijo, p.documento.objetivo] })
    .toEqual(['CBY', 'Durante el prefijo'])
  expect(orden).toEqual(['prefijo sale', 'prefijo vuelve', 'guardado sale'])
  await expect(page.getByText(AVISO_CONFLICTO)).toHaveCount(0)
  await expect(indicador(page)).toHaveText(/^Guardado/)
})

test('C4 · si otra persona guardó antes, el prefijo no cambia y se ve lo de la otra persona', async ({ page }) => {
  await abrir(page)
  await guardarComoOtroE2E(id, { objetivo: 'Lo escribió otra persona' })
  await prefijo(page).fill('CBW')
  await cambiarPrefijo(page).click()
  await expect(page.getByText('Alguien más actualizó este proceso: el prefijo no se cambió. Vuelve a intentarlo.')).toBeVisible()
  await expect(codigos(page).first()).toHaveText('CBM-01-P3GM')
  await expect(objetivo(page)).toHaveValue('Lo escribió otra persona')
  expect((await leerProcesoE2E(id)).prefijo).toBe('CBM')
  // Con lo vigente a la vista, el segundo intento entra.
  await cambiarPrefijo(page).click()
  await expect(codigos(page).first()).toHaveText('CBW-01-P3GM')
  await expect.poll(async () => (await leerProcesoE2E(id)).prefijo).toBe('CBW')
})

test('C4 · si lo pendiente choca con otra persona, el prefijo no sale', async ({ page }) => {
  await abrir(page)
  await guardarComoOtroE2E(id, { alcance: 'Alcance de otra persona' })
  await objetivo(page).fill('Mi objetivo')
  await objetivo(page).press('Tab')
  await prefijo(page).fill('CBV')
  await cambiarPrefijo(page).click()
  await expect(page.getByText('El prefijo no se cambió: alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.')).toBeVisible()
  await expect(page.getByLabel('Alcance', { exact: true })).toHaveValue('Alcance de otra persona')
  await expect(codigos(page).first()).toHaveText('CBM-01-P3GM')
  expect((await leerProcesoE2E(id)).prefijo).toBe('CBM')
})

test('C4 · con un envío hecho, el prefijo queda fijo', async ({ page }) => {
  await crearSolicitudRetiradaE2E(id)
  await abrir(page)
  await expect(prefijo(page)).toBeDisabled()
  await expect(cambiarPrefijo(page)).toBeDisabled()
  await expect(page.getByText('Fijo desde el primer envío: los códigos ya salieron por correo.')).toBeVisible()
})

test('C5 · vínculos: cambiar el cliente vacía el A3, y el A3 solo lista los del cliente', async ({ page }) => {
  await abrir(page)
  const vinculos = page.getByRole('region', { name: 'Vínculos' })
  const cliente = vinculos.getByLabel('Cliente', { exact: true })
  const a3 = vinculos.getByLabel('Proyecto A3', { exact: true })
  await expect(cliente.locator('option:checked')).toHaveText('Despacho Andrade & Vega')
  await expect(a3.locator('option:checked')).toHaveText('Sin proyecto A3')
  await expect(a3.locator('option', { hasText: 'A3-014' })).toHaveCount(1)
  await expect(a3.locator('option', { hasText: 'A3-018' })).toHaveCount(0)
  const antes = await leerProcesoE2E(id)
  await a3.selectOption({ label: 'A3-014 · Reducir reprocesos en conciliaciones' })
  await expect.poll(async () => (await leerProcesoE2E(id)).projectId).not.toBeNull()
  await expect(a3.locator('option:checked')).toHaveText('A3-014 · Reducir reprocesos en conciliaciones')
  await cliente.selectOption({ label: 'Logística Sur' })
  await expect(a3.locator('option:checked')).toHaveText('Sin proyecto A3')
  await expect(a3.locator('option', { hasText: 'A3-018' })).toHaveCount(1)
  await expect(a3.locator('option', { hasText: 'A3-014' })).toHaveCount(0)
  await expect.poll(async () => { const p = await leerProcesoE2E(id); return [p.clientId !== antes.clientId, p.projectId] }).toEqual([true, null])
  // Son columnas, no documento: no entran en deshacer ni suben el rev.
  await expect(page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' })).toBeDisabled()
  expect((await leerProcesoE2E(id)).rev).toBe(antes.rev)
  await page.reload()
  await expect(cliente.locator('option:checked')).toHaveText('Logística Sur')
  await expect(a3.locator('option:checked')).toHaveText('Sin proyecto A3')
})

test('C6 · preguntas para la próxima sesión', async ({ page }) => {
  await abrir(page)
  const preguntas = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Preguntas para la próxima sesión' }) })
  await expect(preguntas.getByText('¿Qué pasa si el banco no publica el extracto a tiempo para el cierre?')).toBeVisible()
  await expect(preguntas.locator('.preguntas__dato').filter({ hasText: 'Investigar diferencias' })).toHaveCount(1)
  const nueva = preguntas.getByPlaceholder('Nueva pregunta…')
  await nueva.fill('¿Quién firma si falta la jefa?')
  await preguntas.getByRole('button', { name: 'Agregar' }).click()
  await expect(preguntas.getByText('¿Quién firma si falta la jefa?')).toBeVisible()
  await expect(nueva).toHaveValue('')
  await expect.poll(async () => ((await doc()).preguntas as { texto: string }[]).map(q => q.texto)).toContain('¿Quién firma si falta la jefa?')
})

test('topes · los campos llevan maxlength y «+ Contacto» se apaga al tope', async ({ page }) => {
  await escribirDocumentoE2E(id, { ...(await doc()), numSiguiente: 1_000_000 })
  await abrir(page)
  await expect(objetivo(page)).toHaveAttribute('maxlength', '50000')
  await expect(page.locator('#f-nombre')).toHaveAttribute('maxlength', '50000')
  await expect(contactos(page).getByRole('textbox', { name: 'Nombre' }).first()).toHaveAttribute('maxlength', '50000')
  await expect(page.getByPlaceholder('Nueva pregunta…')).toHaveAttribute('maxlength', '50000')
  await expect(prefijo(page)).toHaveAttribute('maxlength', '4')
  await expect(contactos(page).getByRole('button', { name: '+ Contacto' })).toBeDisabled()
})

test('topes · si aun así un campo pasa del tope, el aviso dice cuál', async ({ page }) => {
  await abrir(page)
  const alcance = page.getByLabel('Alcance', { exact: true })
  await alcance.evaluate(e => e.removeAttribute('maxlength'))
  await alcance.fill('x'.repeat(50_001))
  await alcance.press('Tab')
  await expect(indicador(page)).toHaveText('No se pudo guardar · «Alcance» pasa del tope', { timeout: 10_000 })
  await expect(page.locator('.brindis')).toContainText('«Alcance» pasa del tope (50.000 caracteres)')
  // Al recortarlo, se guarda.
  await alcance.fill('Alcance corto')
  await alcance.press('Tab')
  await expect.poll(async () => (await doc()).alcance).toBe('Alcance corto')
  await expect(indicador(page)).toHaveText(/^Guardado/)
})
