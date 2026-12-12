import { test, expect, type Page } from '@playwright/test'
import {
  aprobarTodosE2E, borrarIntentosE2E, borrarProcesoE2E, crearProcesoE2E, enviarConVoboE2E, retirarE2E, secretosDeSolicitudE2E,
  tokenE2E,
} from './_datos'

/* Task 7.7 · L (la página pública /aprobar/[token]) de punta a punta: lo que e2e/aprobar-pagina.spec.ts (7.5/7.6) no
   cubría. El mapa de cada caso L1–L10 a su prueba está en el informe de la 7.7. Aquí: el tope de intentos en el
   navegador (L7), el enlace retirado y el aprobado aunque quien aprueba ya tenga su cookie (L8), lo que llega al
   navegador al identificarse más allá del HTML (la respuesta de la acción y el payload RSC del refresco, L9) y la cookie
   alterada. Sin sesión de Kaze; cada prueba crea su proceso y lo borra con sus solicitudes (y sus intentos). Corre en
   los dos proyectos, contra `next start`. */

test.use({ storageState: { cookies: [], origins: [] } })

let id: string | null = null
test.afterEach(async () => {
  if (!id) return
  const procesoId = id
  id = null
  // El proceso se borra aunque falle el borrado de los intentos (que el borrado del proceso también se lleva en cascada).
  try { await borrarIntentosE2E(procesoId) } finally { await borrarProcesoE2E(procesoId) }
})

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><rect x="10" y="10" width="380" height="180" fill="#ffffff" stroke="#111111"/></svg>'
const MARTA = 'CBM-01-P3GM'

/** Proceso nuevo en revisión con Marta (visto bueno) y Rosa (aprobación final), con diagrama. */
async function preparar(nombre: string): Promise<{ solicitud: string; token: string }> {
  id = await crearProcesoE2E(nombre)
  const solicitud = await enviarConVoboE2E(id, SVG)
  return { solicitud, token: await tokenE2E(solicitud) }
}

const campoCodigo = (page: Page) => page.getByRole('textbox', { name: 'Tu código' })
const continuar = (page: Page) => page.getByRole('button', { name: 'Continuar' })
const responder = (page: Page) => page.locator('aside.apr-responder')
const titulo = (page: Page) => page.getByRole('heading', { level: 1 })

/** Escribe el código y espera a que la página se abra con el proceso. */
async function entrar(page: Page, token: string, codigo: string, nombre: string) {
  await page.goto('/aprobar/' + token)
  await campoCodigo(page).fill(codigo)
  await continuar(page).click()
  await expect(responder(page).locator('.apr-hola')).toBeVisible()
  await expect(titulo(page)).toHaveText(nombre)
}

/** Solo el mensaje de estado: ni el formulario del código, ni el proceso (tampoco en el HTML). */
async function soloElMensaje(page: Page, mensaje: string, nombre: string) {
  await expect(page.getByRole('status')).toHaveText(mensaje)
  await expect(titulo(page)).toHaveCount(0)
  await expect(campoCodigo(page)).toHaveCount(0)
  const html = await page.content()
  for (const t of [nombre, 'En pocas palabras', 'SIPOC', 'data:image/svg+xml']) expect(html, t).not.toContain(t)
}

test('L7 · diez códigos malos seguidos desde la misma IP: «Demasiados intentos…», también con el código bueno, y nada se abre', async ({ page, context }) => {
  const { token } = await preparar('E2E · Aprobar intentos')
  await page.goto('/aprobar/' + token)
  const alerta = responder(page).getByRole('alert')
  const accion = () => page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/aprobar/' + token)
  for (let i = 1; i <= 10; i++) {
    await campoCodigo(page).fill('CBM-09-ZZZZ')
    const vuelta = accion()
    await continuar(page).click()
    await vuelta
    await expect(alerta, 'intento ' + i).toHaveText('Ese código no corresponde a esta solicitud.')
  }
  // El undécimo, aunque sea el bueno, ya no se comprueba.
  await campoCodigo(page).fill(MARTA)
  const vuelta = accion()
  await continuar(page).click()
  await vuelta
  await expect(alerta).toHaveText('Demasiados intentos; vuelve a intentarlo en unos minutos.')
  expect(await context.cookies()).toEqual([])
  await expect(titulo(page)).toHaveCount(0)
})

test('L8 · con la cookie de quien aprueba ya puesta: el enlace retirado se ve como uno que no existe y el aprobado dice que ya quedó aprobado, sin nada del proceso', async ({ page }) => {
  const nombre = 'E2E · Aprobar enlace cerrado'
  const { solicitud, token } = await preparar(nombre)
  await entrar(page, token, MARTA, nombre)
  await retirarE2E(solicitud)
  await page.reload()
  await soloElMensaje(page, 'Este enlace no es válido o fue retirado.', nombre)

  // La ronda siguiente, ya abierta por Marta y luego aprobada por todos.
  const otra = await enviarConVoboE2E(id!, SVG)
  const token2 = await tokenE2E(otra)
  await entrar(page, token2, MARTA, nombre)
  await aprobarTodosE2E(otra)
  await page.reload()
  await soloElMensaje(page, 'Este proceso ya quedó aprobado.', nombre)
  // El enlace retirado sigue igual.
  await page.goto('/aprobar/' + token)
  await soloElMensaje(page, 'Este enlace no es válido o fue retirado.', nombre)
})

test('L9 · al identificarse, ni la página ni lo que llega por la red (la acción y el payload RSC del refresco) traen correos, códigos, hashes ni ids', async ({ page }) => {
  const nombre = 'E2E · Aprobar sin fugas'
  const { solicitud, token } = await preparar(nombre)
  // Todo lo que pide la página a su ruta (el documento, la acción del código y el refresco RSC), leído al pasar: el
  // cuerpo del refresco, que llega en streaming, no se puede leer después desde el evento `response` (Chromium no lo
  // guarda), así que se trae con `route.fetch()` y se entrega tal cual.
  const vistos: { que: string; tipo: string; cuerpo: string }[] = []
  await page.route(u => u.pathname === '/aprobar/' + token, async route => {
    const r = await route.fetch()
    const cuerpo = await r.text()
    vistos.push({ que: route.request().method() + ' ' + route.request().url(), tipo: r.headers()['content-type'] ?? '', cuerpo })
    await route.fulfill({ response: r, body: cuerpo })
  })
  await entrar(page, token, MARTA, nombre)
  expect(vistos.map(v => v.que.split(' ')[0] + ' ' + v.tipo.split(';')[0]))
    .toEqual(expect.arrayContaining(['GET text/html', 'POST text/x-component', 'GET text/x-component']))
  // Lo que se mira no está vacío: llegó por RSC (no en un documento) algo que trae el proceso.
  expect(vistos.filter(v => v.tipo.includes('text/x-component') && v.cuerpo.includes(nombre)).length, vistos.map(v => v.que + ' ' + v.tipo).join('\n')).toBeGreaterThan(0)
  const html = await page.content()
  expect(html).toContain(nombre)
  const secretos = [...await secretosDeSolicitudE2E(solicitud), '@ejemplo.co', 'CBM-0']
  for (const s of secretos) {
    expect(html, 'page.content() · ' + s).not.toContain(s)
    for (const v of vistos) expect(v.cuerpo, v.que + ' · ' + s).not.toContain(s)
  }
})

test('la cookie kz_aprobar con un carácter cambiado no vale: la página vuelve al formulario del código', async ({ page, context }) => {
  const nombre = 'E2E · Aprobar cookie alterada'
  const { token } = await preparar(nombre)
  await entrar(page, token, MARTA, nombre)
  const [c, ...otras] = await context.cookies()
  expect(otras).toEqual([])
  expect(c.name).toBe('kz_aprobar')
  // El último carácter de la firma (solicitud.persona.vence.mac).
  const alterada = c.value.slice(0, -1) + (c.value.endsWith('A') ? 'B' : 'A')
  await context.addCookies([{ ...c, value: alterada }])
  expect((await context.cookies()).map(x => [x.name, x.path, x.value])).toEqual([['kz_aprobar', '/aprobar/' + token, alterada]])
  await page.reload()
  await expect(campoCodigo(page)).toBeVisible()
  await expect(titulo(page)).toHaveCount(0)
  await expect(responder(page).locator('.apr-hola')).toHaveCount(0)
  expect(await page.content()).not.toContain(nombre)
})
