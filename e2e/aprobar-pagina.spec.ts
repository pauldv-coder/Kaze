import { test, expect, type Page } from '@playwright/test'
import {
  borrarProcesoE2E, crearProcesoE2E, enviarConVoboE2E, enviarPersonasE2E, estadoSolicitudE2E, leerProcesoE2E, personasE2E,
  responderE2E, secretosDeSolicitudE2E, tokenE2E,
} from './_datos'

/* Tasks 7.5 y 7.6 · /aprobar/[token] en el navegador, sin sesión de Kaze (spec §6.3–§6.5). Lo que es de estas
   tareas: la ruta abre sin sesión y con sus cabeceras, sin código no se lee nada, el código abre la página con una
   cookie httpOnly limitada al enlace, el contenido y el diagrama como <img> con zoom, responder (aprobar y pedir
   cambios), «Ya respondiste», la etapa sin abrir, el acceso vencido sin perder el comentario y la columna de «Tu
   respuesta» en los dos anchos. Los escenarios L1–L10 de punta a punta son de la 7.7. Cada prueba crea su proceso
   y lo borra con sus solicitudes. Corre en los dos proyectos, contra `next start` (cookie Secure en producción). */

test.use({ storageState: { cookies: [], origins: [] } })

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><rect x="10" y="10" width="380" height="180" fill="#ffffff" stroke="#111111"/></svg>'
const MARTA = 'CBM-01-P3GM'
const ROSA = 'CBM-03-R4TN'

/** Proceso nuevo en revisión con Marta (visto bueno) y Rosa (aprobación final), con diagrama. */
async function preparar(nombre: string): Promise<{ solicitud: string; token: string }> {
  id = await crearProcesoE2E(nombre)
  const solicitud = await enviarConVoboE2E(id, SVG)
  return { solicitud, token: await tokenE2E(solicitud) }
}

const campoCodigo = (page: Page) => page.getByRole('textbox', { name: 'Tu código' })
const continuar = (page: Page) => page.getByRole('button', { name: 'Continuar' })
const responder = (page: Page) => page.locator('aside.apr-responder')
const enviarRespuesta = (page: Page) => page.getByRole('button', { name: 'Enviar mi respuesta' })

async function entrar(page: Page, token: string, codigo: string) {
  await page.goto('/aprobar/' + token)
  await campoCodigo(page).fill(codigo)
  await continuar(page).click()
  await expect(responder(page).locator('.apr-hola')).toBeVisible()
}

test('sin sesión abre, con noindex, sin marcos ni referer, y sin código no se lee nada', async ({ request }) => {
  const nombre = 'E2E · Aprobar sin código'
  const { token } = await preparar(nombre)
  const r = await request.get('/aprobar/' + token, { maxRedirects: 0 })
  expect(r.status()).toBe(200)
  const h = r.headers()
  expect(h['x-robots-tag']).toBe('noindex, nofollow')
  expect(h['referrer-policy']).toBe('no-referrer')
  expect(h['content-security-policy']).toBe("frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
  expect(h['x-frame-options']).toBe('DENY')
  expect(h['x-content-type-options']).toBe('nosniff')
  expect(h['cache-control']).toContain('no-store')
  const html = await r.text()
  expect(html).toMatch(/<meta name="robots" content="noindex, nofollow"/)
  expect(html).toMatch(/<meta name="referrer" content="no-referrer"/)
  expect(html).toContain('Escribe el código que llegó en tu correo.')
  // Task 7.7 · Leer exige código: ni las secciones ni los nombres de las actividades (la página ya se pintó: arriba).
  const { versiones } = (await leerProcesoE2E(id!)).documento as { versiones: { asis: { actividades: Record<string, { nombre: string }> } } }
  const actividades = Object.values(versiones.asis.actividades).map(a => a.nombre)
  expect(actividades.length).toBeGreaterThan(0)
  for (const t of ['En pocas palabras', 'SIPOC', ...actividades]) expect(html, t).not.toContain(t)
  // Ni el nombre del proceso: sin un código válido la página no tiene nada de él.
  expect(html).not.toContain(nombre)
  expect(html).not.toContain('data:image/svg+xml')

  const otro = await request.get('/aprobar/' + 'A'.repeat(32), { maxRedirects: 0 })
  expect(otro.status()).toBe(200)
  expect(await otro.text()).toContain('Este enlace no es válido o fue retirado.')
})

test('Marta escribe su código, lee el proceso y da su visto bueno', async ({ page, context }, testInfo) => {
  const nombre = 'E2E · Aprobar visto bueno'
  const { solicitud, token } = await preparar(nombre)
  await page.goto('/aprobar/' + token)
  await expect(page.getByRole('heading', { name: nombre })).toHaveCount(0)

  // Un código que no es: el error, y la página sigue cerrada.
  await campoCodigo(page).fill('CBM-09-ZZZZ')
  await continuar(page).click()
  await expect(responder(page).getByRole('alert')).toHaveText('Ese código no corresponde a esta solicitud.')
  await expect(context.cookies()).resolves.toEqual([])

  // El suyo, en minúsculas y sin guiones: se abre, la saluda y el foco va a la primera opción.
  await campoCodigo(page).fill(MARTA.toLowerCase().replace(/-/g, ''))
  await continuar(page).click()
  await expect(responder(page).locator('.apr-hola')).toHaveText('Hola, Marta Ríos (Analista contable). Te piden tu visto bueno de As-Is v1.')
  await expect(page.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' })).toBeFocused()
  await expect(page.locator('.apr-barra__t')).toHaveText('Solicitud de visto bueno')

  // La cookie de acceso: httpOnly, solo para este enlace, del host (sin dominio del apex) y Lax.
  const cookies = await context.cookies()
  expect(cookies).toHaveLength(1)
  expect(cookies[0]).toMatchObject({ name: 'kz_aprobar', httpOnly: true, path: '/aprobar/' + token, domain: 'localhost', sameSite: 'Lax' })
  expect(await page.evaluate(() => document.cookie)).toBe('')

  // El contenido, en su orden, y el diagrama como <img> con data URL, con zoom.
  await expect(page.getByRole('heading', { level: 1, name: nombre })).toBeVisible()
  const titulos = await page.locator('.apr-hoja h2').allTextContents()
  expect(titulos).toEqual(['En pocas palabras', 'SIPOC', 'Diagrama', 'El proceso paso a paso', 'Formatos'])
  // Task 7.7 (L3): el alcance va con «En pocas palabras», y los formatos, con su código y versión (sin los archivos).
  await expect(page.locator('#resumen h3')).toHaveText('Alcance')
  await expect(page.locator('#resumen')).toContainText(/cuentas corrientes y de ahorro en pesos/i)
  await expect(page.locator('.apr-formatos li').filter({ hasText: 'FT-CON-01 · Formato de conciliación bancaria (v3)' })).toHaveCount(1)
  const img = page.getByRole('img', { name: 'Diagrama del proceso' })
  await expect(img).toHaveAttribute('src', /^data:image\/svg\+xml;base64,/)
  expect(await page.locator('.apr-hoja svg').count()).toBe(0)
  await page.getByRole('button', { name: 'Acercar' }).click()
  await expect(img).toHaveAttribute('style', /scale\(1\.5\)/)
  await page.getByRole('button', { name: 'Ajustar al ancho' }).click()
  await expect(img).not.toHaveAttribute('style', /scale/)

  // «Tu respuesta» a la derecha en escritorio (pegada arriba al desplazarse) y arriba en el teléfono; nada se sale
  // de lo ancho. Las cajas, desde arriba de la página.
  await page.evaluate(() => window.scrollTo(0, 0))
  const r = (await responder(page).boundingBox())!
  const hoja = (await page.locator('.apr-hoja').boundingBox())!
  if (testInfo.project.name === 'movil') expect(r.y + r.height).toBeLessThanOrEqual(hoja.y)
  else { expect(r.x).toBeGreaterThanOrEqual(hoja.x + hoja.width); expect(Math.abs(r.y - hoja.y)).toBeLessThan(2) }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

  // Lo que el servidor manda (HTML y datos de React): nada de ids, códigos, hashes ni correos.
  const crudo = await (await page.request.get('/aprobar/' + token)).text()
  expect(crudo).toContain(nombre)
  for (const s of await secretosDeSolicitudE2E(solicitud)) expect(crudo, s).not.toContain(s)

  // Responde: lo registrado, y la base lo tiene.
  await page.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' }).check()
  await enviarRespuesta(page).click()
  const listo = responder(page).locator('.apr-listo')
  await expect(listo).toContainText('Tu respuesta quedó registrada el ')
  await expect(listo).toContainText('Doy mi visto bueno a «' + nombre + '» (')
  await expect(listo).toBeFocused()
  const [marta, rosa] = await personasE2E(solicitud)
  expect([marta.nombre, marta.decision, marta.via]).toEqual(['Marta Ríos', 'aprobado', 'enlace'])
  expect(rosa.decision).toBe('pendiente')
  expect(await estadoSolicitudE2E(solicitud)).toBe('revision')

  // Al volver: «Ya respondiste», sin formulario.
  await page.reload()
  await expect(responder(page).locator('.apr-listo')).toContainText('Ya respondiste el ')
  await expect(page.getByRole('radio')).toHaveCount(0)
})

test('pedir cambios exige el comentario y cierra la ronda', async ({ page }) => {
  const nombre = 'E2E · Aprobar pide cambios'
  const { solicitud, token } = await preparar(nombre)
  await entrar(page, token, MARTA)
  await page.getByRole('radio', { name: 'Pido cambios' }).check()
  const caja = page.getByRole('textbox', { name: '¿Qué hay que cambiar?' })
  await expect(caja).toBeFocused()
  await expect(enviarRespuesta(page)).toBeDisabled()
  await caja.fill('   ')
  await expect(enviarRespuesta(page)).toBeDisabled()
  await caja.fill('En el paso 4 la revisión la hace tesorería.')
  await enviarRespuesta(page).click()
  const listo = responder(page).locator('.apr-listo')
  await expect(listo).toContainText('Pido cambios en «' + nombre + '» (')
  await expect(listo.locator('blockquote')).toHaveText('En el paso 4 la revisión la hace tesorería.')
  expect(await estadoSolicitudE2E(solicitud)).toBe('cambios')
  expect((await personasE2E(solicitud))[0]).toMatchObject({ decision: 'cambios', comentario: 'En el paso 4 la revisión la hace tesorería.' })

  await page.reload()
  await expect(page.getByRole('status')).toHaveText('Esta ronda se cerró porque alguien pidió cambios. Te llegará un enlace nuevo.')
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0)
})

test('si el acceso vence, el comentario sigue ahí y puede volver a escribir su código', async ({ page, context }) => {
  const { solicitud, token } = await preparar('E2E · Aprobar acceso vencido')
  await entrar(page, token, MARTA)
  await page.getByRole('radio', { name: 'Pido cambios' }).check()
  const caja = page.getByRole('textbox', { name: '¿Qué hay que cambiar?' })
  await caja.fill('Falta el paso de archivo.')
  await context.clearCookies()
  await enviarRespuesta(page).click()
  await expect(responder(page).locator('.apr-sesion')).toContainText('Tu acceso venció. Copia tu comentario si lo necesitas y vuelve a escribir tu código.')
  await expect(caja).toHaveValue('Falta el paso de archivo.')
  expect((await personasE2E(solicitud))[0].decision).toBe('pendiente')
  await page.getByRole('button', { name: 'Escribir mi código' }).click()
  await expect(campoCodigo(page)).toBeVisible()
})

test('Rosa entra antes del visto bueno: su etapa aún no está abierta; después, ya puede responder', async ({ page }) => {
  const { solicitud, token } = await preparar('E2E · Aprobar etapa cerrada')
  await entrar(page, token, ROSA)
  await expect(responder(page).locator('.apr-hola')).toHaveText('Hola, Rosa Álvarez (Jefe de contabilidad). Te piden tu aprobación de As-Is v1.')
  await expect(page.locator('.apr-barra__t')).toHaveText('Solicitud de aprobación')
  await expect(responder(page)).toContainText('Tu etapa aún no está abierta: faltan vistos buenos.')
  await expect(page.getByRole('radio')).toHaveCount(0)
  // Lee igual el proceso.
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()

  await responderE2E(solicitud, 'Marta Ríos', 'aprobado')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Estoy de acuerdo: apruebo el proceso' })).toBeVisible()
})

/* Fix round 1 (§6.5, «Una sola cookie de acceso por enlace»). */

test('dos pestañas del mismo navegador: lo que pide Marta no se registra a nombre de Diego; «¿No eres…?» cambia de persona', async ({ context }) => {
  id = await crearProcesoE2E('E2E · Aprobar dos pestañas')
  const solicitud = await enviarPersonasE2E(id, true, [
    { etapa: 'vobo', contacto: 1, nombre: 'Marta Ríos', cargo: 'Analista contable', correo: 'e2e1@ejemplo.co', codigo: MARTA },
    { etapa: 'vobo', contacto: 2, nombre: 'Diego Paz', cargo: 'Tesorero', correo: 'e2e2@ejemplo.co', codigo: 'CBM-02-D7KX' },
    { etapa: 'final', contacto: 3, nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', correo: 'e2e3@ejemplo.co', codigo: ROSA },
  ])
  const token = await tokenE2E(solicitud)
  const p1 = await context.newPage(), p2 = await context.newPage()
  // La pestaña 2 se abrió antes (con el formulario); Marta entra en la 1 y luego Diego escribe el suyo en la 2: la
  // cookie del enlace es ahora la de Diego.
  await p2.goto('/aprobar/' + token)
  await entrar(p1, token, MARTA)
  await campoCodigo(p2).fill('CBM-02-D7KX')
  await continuar(p2).click()
  const hola = (p: Page) => responder(p).locator('.apr-hola')
  await expect(hola(p1)).toContainText('Hola, Marta Ríos')
  await expect(hola(p2)).toContainText('Hola, Diego Paz')

  // La pestaña de Marta pide cambios: no se envía, y el comentario sigue ahí.
  await p1.getByRole('radio', { name: 'Pido cambios' }).check()
  const caja = p1.getByRole('textbox', { name: '¿Qué hay que cambiar?' })
  await caja.fill('Comentario escrito por Marta')
  await enviarRespuesta(p1).click()
  await expect(responder(p1).locator('.apr-sesion')).toContainText('En este navegador se escribió otro código (quizá en otra pestaña), así que tu respuesta no se envió.')
  await expect(caja).toHaveValue('Comentario escrito por Marta')
  expect((await personasE2E(solicitud)).map(x => x.decision)).toEqual(['pendiente', 'pendiente', 'pendiente'])
  expect(await estadoSolicitudE2E(solicitud)).toBe('revision')

  // «Volver a cargar»: la pestaña dice ahora quién responde de verdad.
  await p1.getByRole('button', { name: 'Volver a cargar' }).click()
  await expect(hola(p1)).toContainText('Hola, Diego Paz')

  // «¿No eres Diego Paz?»: el formulario, con el foco en el campo; con el código de Marta, vuelve a ser ella.
  await p1.getByRole('button', { name: '¿No eres Diego Paz? Escribe tu código' }).click()
  await expect(campoCodigo(p1)).toBeFocused()
  await campoCodigo(p1).fill(MARTA)
  await continuar(p1).click()
  await expect(hola(p1)).toContainText('Hola, Marta Ríos')
  await expect(p1.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' })).toBeFocused()

  // La pestaña de Diego, pintada antes, ya no puede responder por nadie.
  await p2.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' }).check()
  await enviarRespuesta(p2).click()
  await expect(responder(p2).locator('.apr-sesion')).toContainText('En este navegador se escribió otro código')

  // Marta, en la suya, sí: y a su nombre.
  await p1.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' }).check()
  await enviarRespuesta(p1).click()
  await expect(responder(p1).locator('.apr-listo')).toContainText('Tu respuesta quedó registrada el ')
  expect((await personasE2E(solicitud)).map(x => [x.nombre, x.decision])).toEqual(
    expect.arrayContaining([['Marta Ríos', 'aprobado'], ['Diego Paz', 'pendiente'], ['Rosa Álvarez', 'pendiente']]))
})

test('una kz_aprobar plantada con una ruta más corta (como desde otro subdominio) no deja fuera a quien aprueba', async ({ page, context }) => {
  const { solicitud, token } = await preparar('E2E · Aprobar cookie plantada')
  await context.addCookies([
    { name: 'kz_aprobar', value: 'plantada', domain: 'localhost', path: '/aprobar' },
    { name: 'kz_aprobar', value: 'plantada-raiz', domain: 'localhost', path: '/' },
  ])
  await entrar(page, token, MARTA)
  await expect(responder(page).locator('.apr-hola')).toContainText('Hola, Marta Ríos')
  await page.reload()
  await expect(responder(page).locator('.apr-hola')).toContainText('Hola, Marta Ríos')
  await page.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' }).check()
  await enviarRespuesta(page).click()
  await expect(responder(page).locator('.apr-listo')).toContainText('Tu respuesta quedó registrada el ')
  expect((await personasE2E(solicitud))[0].decision).toBe('aprobado')
})

test.describe('sin JavaScript (antes de hidratar)', () => {
  test.use({ javaScriptEnabled: false })
  test('enviar el código no lo pone en la URL', async ({ page }) => {
    const { token } = await preparar('E2E · Aprobar sin JavaScript')
    await page.goto('/aprobar/' + token)
    await campoCodigo(page).fill(MARTA)
    await campoCodigo(page).press('Enter')
    await page.waitForLoadState()
    const url = new URL(page.url())
    expect(url.pathname).toBe('/aprobar/' + token)
    expect(url.search).toBe('')
    expect(page.url()).not.toContain('P3GM')
  })
})
