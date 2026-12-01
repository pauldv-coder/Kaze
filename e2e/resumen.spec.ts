import { test, expect, type Locator, type Page } from '@playwright/test'
import {
  crearProcesoE2E, borrarProcesoE2E, escribirDocumentoE2E, leerProcesoE2E, crearSolicitudRetiradaE2E, guardarComoOtroE2E, idDeAccion,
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
const vinculosDe = (page: Page) => {
  const v = page.getByRole('region', { name: 'Vínculos' })
  return { cliente: v.getByLabel('Cliente', { exact: true }), a3: v.getByLabel('Proyecto A3', { exact: true }) }
}
const valorDe = async (sel: Locator, texto: string): Promise<string> => {
  const v = await sel.locator('option', { hasText: texto }).getAttribute('value')
  if (!v) throw new Error('Sin la opción ' + texto)
  return v
}
const esAccion = (m: string, h: Record<string, string>) => m === 'POST' && !!h['next-action']

/** Task 4.13: un control apagado por un tope se puede enfocar (`aria-disabled`, sin `disabled`) y dice por qué
 *  también al lector de pantalla (`aria-describedby`), no solo en el `title`. */
async function apagadoConMotivo(control: Locator, porque: string) {
  await expect(control).toHaveAttribute('aria-disabled', 'true')
  await expect(control).not.toHaveAttribute('disabled')
  await expect(control).toHaveAttribute('title', porque)
  await expect(control).toHaveAccessibleDescription(porque)
  await expect(control).toHaveAttribute('aria-describedby', /.+/)
}

async function abrir(page: Page) {
  await page.goto(`/procesos/${id}`)
  await expect(contactos(page)).toBeVisible()
}

/** Abre el editor y espera a que vuelva la conciliación del montaje (`revisionProcesoAction`), para las pruebas en que
 *  otra persona guarda justo después. Si esa conciliación leyera el rev DESPUÉS de la escritura ajena (un servidor
 *  lento: pasaba en la suite completa), el editor adoptaría lo de la otra persona en silencio (spec §5.2, correcto) y
 *  ya no habría conflicto que probar. Era la causa de que C4 fallara a veces (Task 4.13). */
async function abrirConciliado(page: Page) {
  const revision = idDeAccion('revisionProcesoAction')
  test.skip(!revision, 'sin manifiesto del build (correr contra `next start`)')
  const conciliada = page.waitForResponse(r => r.request().method() === 'POST' && r.request().headers()['next-action'] === revision)
  await abrir(page)
  await conciliada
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
  // Sin nada que cambiar, el botón queda apagado pero no suelta el foco.
  await expect(cambiarPrefijo(page)).toBeFocused()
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
  // Mientras viaja, el botón queda apagado sin soltar el foco, y el campo no se puede editar.
  await expect(cambiarPrefijo(page)).toBeFocused()
  await expect(cambiarPrefijo(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(prefijo(page)).toHaveAttribute('readonly', '')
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
  await abrirConciliado(page)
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
  await abrirConciliado(page)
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

test('C4 · con Enter, el prefijo no pierde el foco, y su error queda ligado al campo', async ({ page }) => {
  await abrir(page)
  await prefijo(page).fill('x')
  await prefijo(page).press('Enter')
  await expect(page.getByText('El prefijo lleva de 2 a 4 letras o números.')).toBeVisible()
  await expect(prefijo(page)).toBeFocused()
  await expect(prefijo(page)).toHaveAttribute('aria-invalid', 'true')
  await expect(prefijo(page)).toHaveAccessibleDescription(/El prefijo lleva de 2 a 4 letras o números\./)
  let sale = false
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  await page.route(`**/procesos/${id}**`, async route => {
    const req = route.request()
    if (esAccion(req.method(), req.headers()) && (req.postData() ?? '').includes('"CBT"')) { sale = true; await suelto }
    await route.continue()
  })
  await prefijo(page).fill('CBT')
  await expect(prefijo(page)).not.toHaveAttribute('aria-invalid', 'true')
  await prefijo(page).press('Enter')
  await expect.poll(() => sale).toBe(true)
  await expect(prefijo(page)).toBeFocused()
  await expect(prefijo(page)).toHaveAttribute('readonly', '')
  soltar()
  await expect(codigos(page).first()).toHaveText('CBT-01-P3GM')
  await expect(prefijo(page)).toBeFocused()
  await expect(prefijo(page)).not.toHaveAttribute('readonly', '')
})

test('C4 · si la acción del prefijo falla de forma inesperada, el campo no se queda bloqueado', async ({ page }) => {
  await abrir(page)
  let fallos = 0
  await page.route(`**/procesos/${id}**`, async route => {
    const req = route.request()
    if (esAccion(req.method(), req.headers()) && (req.postData() ?? '').includes('"CBU"') && fallos === 0) {
      fallos++
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
      return
    }
    await route.continue()
  })
  await prefijo(page).fill('CBU')
  await cambiarPrefijo(page).click()
  await expect.poll(() => fallos).toBe(1)
  await expect(prefijo(page)).toBeEditable()
  await expect(cambiarPrefijo(page)).toBeEnabled()
  await expect(codigos(page).first()).toHaveText('CBM-01-P3GM')
  // El segundo intento entra.
  await cambiarPrefijo(page).click()
  await expect(codigos(page).first()).toHaveText('CBU-01-P3GM')
  await expect.poll(async () => (await leerProcesoE2E(id)).prefijo).toBe('CBU')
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

test('C5 · con el teclado, las flechas no escriben: se confirma con Enter o al salir, sin perder el foco ni el A3', async ({ page }) => {
  await abrir(page)
  const { cliente, a3 } = vinculosDe(page)
  await a3.selectOption({ label: 'A3-014 · Reducir reprocesos en conciliaciones' })
  await expect.poll(async () => (await leerProcesoE2E(id)).projectId).not.toBeNull()
  const antes = await leerProcesoE2E(id)
  const logistica = await valorDe(cliente, 'Logística Sur')
  const manufactura = await valorDe(cliente, 'Manufactura Délano')
  // A qué cliente apunta cada escritura de los vínculos que sale.
  const enviados: string[] = []
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  await page.route(`**/procesos/${id}**`, async route => {
    const req = route.request()
    const cuerpo = req.postData() ?? ''
    if (esAccion(req.method(), req.headers())) {
      if (cuerpo.includes(antes.clientId)) enviados.push('Despacho')
      if (cuerpo.includes(logistica)) enviados.push('Logística')
      if (cuerpo.includes(manufactura)) { enviados.push('Manufactura'); await suelto }
    }
    await route.continue()
  })
  await cliente.focus()
  await cliente.press('ArrowDown')
  await cliente.press('ArrowDown')
  await expect(cliente.locator('option:checked')).toHaveText('Manufactura Délano')
  await expect(cliente).toBeFocused()
  // De vuelta a donde estaba y fuera: no había nada que escribir, y el A3 sigue.
  await cliente.press('ArrowUp')
  await cliente.press('ArrowUp')
  await expect(cliente.locator('option:checked')).toHaveText('Despacho Andrade & Vega')
  await cliente.press('Tab')
  await page.waitForTimeout(1000)
  expect(enviados).toEqual([])
  expect((await leerProcesoE2E(id)).projectId).toBe(antes.projectId)
  await expect(a3.locator('option:checked')).toHaveText('A3-014 · Reducir reprocesos en conciliaciones')
  // Enter confirma lo elegido, en una sola escritura; mientras viaja, el foco sigue en el selector.
  await cliente.focus()
  await cliente.press('ArrowDown')
  await cliente.press('ArrowDown')
  await cliente.press('Enter')
  await expect.poll(() => enviados).toEqual(['Manufactura'])
  await expect(cliente).toBeFocused()
  await expect(cliente).toHaveAttribute('aria-disabled', 'true')
  soltar()
  await expect.poll(async () => { const p = await leerProcesoE2E(id); return [p.clientId, p.projectId] }).toEqual([manufactura, null])
  await expect(cliente).not.toHaveAttribute('aria-disabled', 'true')
  await expect(cliente).toBeFocused()
  await expect(a3.locator('option:checked')).toHaveText('Sin proyecto A3')
  expect(enviados).toEqual(['Manufactura'])
  // Salir del selector confirma lo elegido con las flechas.
  await a3.focus()
  await a3.press('ArrowDown')
  await expect(a3.locator('option:checked')).toHaveText(/^A3-012 · /)
  const a3012 = await valorDe(a3, 'A3-012')
  await a3.press('Tab')
  await expect.poll(async () => (await leerProcesoE2E(id)).projectId).toBe(a3012)
})

test('C5 · si la acción de los vínculos falla, el error queda ligado al selector y no se queda bloqueado', async ({ page }) => {
  await abrir(page)
  const { a3 } = vinculosDe(page)
  const a3014 = await valorDe(a3, 'A3-014')
  const fallos: string[] = []
  await page.route(`**/procesos/${id}**`, async route => {
    const req = route.request()
    if (esAccion(req.method(), req.headers()) && (req.postData() ?? '').includes(a3014)) {
      if (fallos.length === 0) { fallos.push('red'); await route.abort('internetdisconnected'); return }
      if (fallos.length === 1) {
        fallos.push('500')
        await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
        return
      }
    }
    await route.continue()
  })
  const etiqueta = 'A3-014 · Reducir reprocesos en conciliaciones'
  // Sin red: vuelve a lo guardado y el aviso describe el selector.
  await a3.selectOption({ label: etiqueta })
  await expect(page.getByText('Sin conexión: los vínculos no se cambiaron.')).toBeVisible()
  await expect(a3.locator('option:checked')).toHaveText('Sin proyecto A3')
  await expect(a3).toHaveAttribute('aria-invalid', 'true')
  await expect(a3).toHaveAccessibleDescription(/Sin conexión: los vínculos no se cambiaron\./)
  // Un fallo inesperado (no de red) tampoco deja los selectores bloqueados.
  await a3.selectOption({ label: etiqueta })
  await expect.poll(() => fallos).toEqual(['red', '500'])
  await expect(a3.locator('option:checked')).toHaveText('Sin proyecto A3')
  await expect(a3).not.toHaveAttribute('aria-disabled', 'true')
  await expect(a3).toBeEnabled()
  // El tercer intento entra.
  await a3.selectOption({ label: etiqueta })
  await expect.poll(async () => (await leerProcesoE2E(id)).projectId).toBe(a3014)
  await expect(a3).not.toHaveAttribute('aria-invalid', 'true')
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

test('topes · los «agregar» apagados se pueden enfocar, no agregan y dicen por qué al lector (Task 4.13)', async ({ page }) => {
  const d = await doc()
  const preguntas = Array.from({ length: 1000 }, (_, i) => ({ id: 'q_x' + i, texto: 'P' + i, origen: 'manual', resuelta: true, fecha: '2026-01-01T00:00:00.000Z' }))
  const sesion = { id: 's_tope', fecha: '2026-01-02', participantes: Array.from({ length: 100 }, (_, i) => 'u_x' + i), notas: '' }
  await escribirDocumentoE2E(id, { ...d, numSiguiente: 1_000_000, preguntas, sesiones: [sesion] })
  await abrir(page)
  const contacto = contactos(page).getByRole('button', { name: '+ Contacto' })
  await apagadoConMotivo(contacto, 'Hasta 1000 contactos')
  await contacto.focus()
  await expect(contacto).toBeFocused()
  await contacto.click({ force: true })
  await expect(contactos(page).getByRole('textbox', { name: 'Nombre' })).toHaveCount(5)
  const agregar = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Preguntas para la próxima sesión' }) }).getByRole('button', { name: 'Agregar' })
  await apagadoConMotivo(agregar, 'Hasta 1000 preguntas')
  // Los participantes que no están en la sesión llena: su chip se apaga igual.
  const chip = page.getByRole('group', { name: 'Participantes de la sesión' }).getByRole('button').first()
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await apagadoConMotivo(chip, 'Hasta 100 participantes por sesión')
  await chip.click({ force: true })
  await expect(chip).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.chip-sel[aria-disabled="true"]').first()).toHaveCSS('opacity', '0.5')
})

test('«Deshacer» no suelta el foco cuando la historia se vacía (fix round 1)', async ({ page }) => {
  await abrir(page)
  const deshacer = page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' })
  await expect(deshacer).toHaveAttribute('aria-disabled', 'true')
  await expect(deshacer).not.toHaveAttribute('disabled')
  const antes = await objetivo(page).inputValue()
  await objetivo(page).fill('Objetivo para deshacer')
  await objetivo(page).press('Tab')
  await expect(deshacer).not.toHaveAttribute('aria-disabled', 'true')
  await deshacer.click()
  await expect(objetivo(page)).toHaveValue(antes)
  await expect(deshacer).toBeFocused()
  await expect(deshacer).toHaveAttribute('aria-disabled', 'true')
  await expect(deshacer).not.toHaveAttribute('disabled')
  // Apagado, pulsarlo no hace nada.
  await deshacer.click({ force: true })
  await expect(objetivo(page)).toHaveValue(antes)
})

test('topes · pegar más de lo que cabe en un campo avisa nombrando el campo (Task 4.13)', async ({ page }) => {
  await abrir(page)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const pegar = async (campo: Locator, texto: string) => {
    await page.evaluate(t => navigator.clipboard.writeText(t), texto)
    await campo.fill('')
    await campo.focus()
    await page.keyboard.press('ControlOrMeta+V')
  }
  // El navegador lo recorta al tope (`maxLength`) y ahora se dice, nombrando el campo.
  const alcance = page.getByLabel('Alcance', { exact: true })
  await pegar(alcance, 'x'.repeat(50_001))
  await expect(page.locator('.brindis')).toHaveText('«Alcance» admite hasta 50.000 caracteres: se pegó solo el principio.')
  expect((await alcance.inputValue()).length).toBe(50_000)
  // Un campo de tabla, con su `aria-label` como nombre.
  const nombre = contactos(page).getByRole('textbox', { name: 'Nombre' }).first()
  await pegar(nombre, 'y'.repeat(50_001))
  await expect(page.locator('.brindis')).toHaveText('«Nombre» admite hasta 50.000 caracteres: se pegó solo el principio.')
  // Lo que cabe no avisa.
  await expect(page.locator('.brindis')).toHaveText('', { timeout: 6_000 })
  await pegar(alcance, 'Alcance pegado')
  await expect(alcance).toHaveValue('Alcance pegado')
  await page.waitForTimeout(300)
  await expect(page.locator('.brindis')).toHaveText('')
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
