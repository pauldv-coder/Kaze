import { test, expect, type Browser, type Page } from '@playwright/test'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import {
  borrarProcesoE2E, crearProcesoE2E, enviarConVoboE2E, enviarPersonasE2E, solicitudesE2E, tokenE2E,
} from './_datos'

/* Task 7.6b · Los correos automáticos de la aprobación (§6.8 enmendado), de punta a punta contra `next start` con el
   buzón de prueba (KAZE_CORREO_BUZON, el mismo archivo en el servidor y aquí: playwright.config.ts): ningún correo real.
   - Al enviar a revisión desde la pestaña salen las invitaciones de la etapa que se abre, y el panel lo dice bajo cada
     persona.
   - Por /aprobar: el visto bueno abre la final (sus invitaciones), pedir cambios avisa a quien envió, aprobar avisa a
     quien envió y, en copia oculta, a los informados del documento. Salen DESPUÉS de responder (after): se espera al
     buzón.
   - Un correo que no sale (el gancho `<buzón>.fallo`): el motivo y «Reenviar», que lo manda.
   Cada prueba crea su proceso y lo borra con sus solicitudes; del buzón se leen solo las líneas de su solicitud. Corre en
   los dos proyectos. */

const BUZON = process.env.KAZE_CORREO_BUZON!
const FALLO = BUZON + '.fallo'

let id: string | null = null
test.afterEach(async () => {
  rmSync(FALLO, { force: true })
  if (id) await borrarProcesoE2E(id)
  id = null
})

type Linea = { idempotencia: string; para: string[]; cco?: string[]; responderA?: string; asunto: string; texto: string; html: string }
/** Las líneas del buzón de esa solicitud (la clave de idempotencia empieza por su id). */
const lineasDe = (sol: string): Linea[] => (existsSync(BUZON) ? readFileSync(BUZON, 'utf8') : '').split('\n').filter(Boolean)
  .map(l => JSON.parse(l) as Linea).filter(l => l.idempotencia.startsWith(sol + '/'))
/** Lo que ya salió de esa solicitud, como «asunto → destinatarios». */
const salidas = (sol: string) => lineasDe(sol).map(l => l.asunto.split(':')[0] + ' → ' + l.para.join(','))

const panel = (page: Page) => page.locator('.kz-appr')
const fila = (page: Page, nombre: string) => panel(page).locator('.kz-appr__item').filter({ hasText: nombre })
const lineaCorreo = (page: Page, nombre: string) => fila(page, nombre).locator('.aprob-correo')
const pie = (page: Page) => panel(page).locator('.aprob-cierre .aprob-correo')
const brindis = (page: Page) => page.locator('.brindis')
const ENVIADO = /^Correo enviado · \d{1,2} [a-z]{3} \d{4}$/

async function abrirAprobacion(page: Page, procesoId: string) {
  await page.goto(`/procesos/${procesoId}?tab=aprobacion`)
  await expect(panel(page).or(page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' }))).toBeVisible()
}

/** Quien aprueba, en un navegador sin la sesión de Kaze: escribe su código y responde. */
async function responderPorEnlace(browser: Browser, token: string, codigo: string, respuesta: 'vobo' | 'aprueba' | { cambios: string }) {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  try {
    const page = await ctx.newPage()
    await page.goto('/aprobar/' + token)
    await page.getByRole('textbox', { name: 'Tu código' }).fill(codigo)
    await page.getByRole('button', { name: 'Continuar' }).click()
    if (respuesta === 'vobo') await page.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' }).check()
    else if (respuesta === 'aprueba') await page.getByRole('radio', { name: 'Estoy de acuerdo: apruebo el proceso' }).check()
    else {
      await page.getByRole('radio', { name: 'Pido cambios' }).check()
      await page.getByRole('textbox', { name: '¿Qué hay que cambiar?' }).fill(respuesta.cambios)
    }
    await page.getByRole('button', { name: 'Enviar mi respuesta' }).click()
    await expect(page.locator('aside.apr-responder .apr-listo')).toContainText('Tu respuesta quedó registrada el ')
  } finally {
    await ctx.close()
  }
}

test('al enviar a revisión salen solas las invitaciones del visto bueno, con su enlace y su código; el panel dice «Correo enviado»', async ({ page, baseURL }) => {
  const nombre = 'E2E · Correos automáticos al enviar'
  id = await crearProcesoE2E(nombre)
  await abrirAprobacion(page, id)
  await page.getByRole('button', { name: 'Enviar As-Is v1 a revisión', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const [s] = await solicitudesE2E(id)
  const enlace = `${baseURL}/aprobar/${await tokenE2E(s.id)}`

  // La acción espera al despachador: al volver, los correos ya salieron.
  const ls = lineasDe(s.id).sort((a, b) => a.para[0].localeCompare(b.para[0]))
  expect(ls.map(l => l.para)).toEqual([['carlos.mendez@ejemplo.co'], ['marta.rios@ejemplo.co']])
  for (const [l, codigo] of [[ls[0], 'CBM-04-C8WQ'], [ls[1], 'CBM-01-P3GM']] as const) {
    expect(l.asunto).toBe('Visto bueno: ' + nombre + ' (As-Is v1)')
    expect(l.responderA).toBe('carmen@cota.test')
    expect(l.texto).toContain('1. Abre este enlace: ' + enlace + '\n')
    expect(l.texto).toContain('2. Escribe tu código: ' + codigo + '\n')
    expect(l.html).toContain('<a href="' + enlace + '">')
  }

  for (const n of ['Marta Ríos', 'Carlos Méndez']) await expect(lineaCorreo(page, n)).toHaveText(ENVIADO)
  // La final está en espera: ni su correo ni su línea.
  await expect(lineaCorreo(page, 'Rosa Álvarez')).toHaveCount(0)
  await expect(fila(page, 'Marta Ríos').getByRole('button', { name: /^Reenviar/ })).toHaveCount(0)
  // El paso de la revisión ya no dice que los correos los prepara quien envía: salen solos, y el menú es el respaldo.
  await expect(page.locator('.aprob-pasos__l > li').first()).toHaveText(
    'Kaze le manda a cada persona un correo con su enlace y su código; bajo su nombre ves si salió. Si no salió, usa Reenviar, o prepáralo tú con Enviar correo.')
})

test('por el enlace: el visto bueno abre la final (su invitación sale sola) y pedir cambios avisa a quien envió', async ({ page, browser, baseURL }) => {
  const nombre = 'E2E · Correos automáticos por el enlace'
  id = await crearProcesoE2E(nombre)
  const sol = await enviarConVoboE2E(id)      // escrita directo en la base: nadie despachó
  const token = await tokenE2E(sol)
  await abrirAprobacion(page, id)
  // Sin fila todavía: «Correo sin enviar.» y «Reenviar», que lo manda.
  await expect(lineaCorreo(page, 'Marta Ríos')).toHaveText('Correo sin enviar.Reenviar')
  await fila(page, 'Marta Ríos').getByRole('button', { name: 'Reenviar la invitación de Marta Ríos' }).click()
  await expect(brindis(page)).toHaveText('Se reenvió la invitación de Marta Ríos.')
  await expect(lineaCorreo(page, 'Marta Ríos')).toHaveText(ENVIADO)
  expect(salidas(sol)).toEqual(['Visto bueno → e2e@ejemplo.co'])

  await responderPorEnlace(browser, token, 'CBM-01-P3GM', 'vobo')
  await expect.poll(() => salidas(sol)).toEqual(['Visto bueno → e2e@ejemplo.co', 'Aprobación → e2e@ejemplo.co'])
  expect(lineasDe(sol)[1].texto).toContain('2. Escribe tu código: CBM-03-R4TN\n')

  await responderPorEnlace(browser, token, 'CBM-03-R4TN', { cambios: 'En el paso 4 revisa <tesorería>.' })
  await expect.poll(() => salidas(sol)).toEqual(['Visto bueno → e2e@ejemplo.co', 'Aprobación → e2e@ejemplo.co', 'Cambios pedidos → carmen@cota.test'])
  const aviso = lineasDe(sol)[2]
  expect(aviso.asunto).toBe('Cambios pedidos: ' + nombre + ' (As-Is v1)')
  expect(aviso.texto).toContain('Rosa Álvarez pidió cambios en el proceso «' + nombre + '»')
  expect(aviso.texto).toContain('«En el paso 4 revisa <tesorería>.»')
  expect(aviso.texto).toContain(`${baseURL}/procesos/${id}?tab=aprobacion`)
  expect(aviso.html).toContain('revisa &lt;tesorería&gt;.')

  await page.reload()
  await expect(pie(page)).toHaveText([/^Aviso de los cambios a carmen@cota\.test: Correo enviado · \d{1,2} [a-z]{3} \d{4}$/])
})

test('aprobada por el enlace: el aviso a quien envió y, en copia oculta, a los informados del documento; el pie del panel lo dice', async ({ page, browser }) => {
  const nombre = 'E2E · Correos automáticos aprobada'
  id = await crearProcesoE2E(nombre)
  const sol = await enviarPersonasE2E(id, false, [{ etapa: 'final', contacto: 3, nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', correo: 'rosa@ejemplo.co', codigo: 'CBM-03-R4TN' }])
  await responderPorEnlace(browser, await tokenE2E(sol), 'CBM-03-R4TN', 'aprueba')
  await expect.poll(() => salidas(sol)).toEqual(['Aprobado → carmen@cota.test', 'Proceso aprobado → carmen@cota.test'])
  const [analista, informados] = lineasDe(sol)
  expect(analista.texto).toContain('La última respuesta fue de Rosa Álvarez.')
  expect(analista.cco).toBeUndefined()
  expect(informados.cco).toEqual(['diego.lopez@ejemplo.co'])
  expect(informados.texto).toContain('Carmen Vidal te compartirá el documento.')

  await abrirAprobacion(page, id)
  await expect(pie(page)).toHaveText([
    /^Aviso de la aprobación a carmen@cota\.test: Correo enviado · /, /^Aviso a los informados: Correo enviado · /,
  ])
  // El menú «Avisar a los informados» sigue: es el respaldo (y con él se manda el Word).
  await expect(panel(page).locator('summary', { hasText: 'Avisar a los informados' })).toBeVisible()
})

test('un correo que no sale: el panel dice el motivo y «Reenviar» lo manda (y lo demás que se debía)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Correos automáticos con fallo')
  await abrirAprobacion(page, id)
  writeFileSync(FALLO, 'rechazado')
  await page.getByRole('button', { name: 'Enviar As-Is v1 a revisión', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const [s] = await solicitudesE2E(id)
  expect(lineasDe(s.id)).toEqual([])
  for (const n of ['Marta Ríos', 'Carlos Méndez']) {
    await expect(lineaCorreo(page, n)).toHaveText('No se pudo enviar el correo: el servicio de correo no aceptó el mensaje.Reenviar')
  }

  rmSync(FALLO)
  const reenviar = fila(page, 'Marta Ríos').getByRole('button', { name: 'Reenviar la invitación de Marta Ríos' })
  await reenviar.click()
  await expect(brindis(page)).toHaveText('Se reenvió la invitación de Marta Ríos.')
  for (const n of ['Marta Ríos', 'Carlos Méndez']) await expect(lineaCorreo(page, n)).toHaveText(ENVIADO)
  // El intento siguiente: otra clave de idempotencia. Carlos salió en la misma vuelta.
  expect(lineasDe(s.id).map(l => l.idempotencia.split('/').pop())).toEqual(['2', '2'])
  // «Reenviar» ya no está: el foco, al título de la vista (no cae al body).
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeFocused()
})

// Fix round 1 (C-M3): un correo que no está vacío pero no es válido tampoco recibe la invitación automática; el panel lo
// dice con el mismo aviso que sin correo (antes no decía nada).
test('un correo no válido: el aviso de «sin correo» y ninguna línea de correo', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Correos automáticos con un correo no válido')
  const sol = await enviarPersonasE2E(id, false, [{ etapa: 'final', contacto: 3, nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', correo: 'rosa.alvarez@', codigo: 'CBM-03-R4TN' }])
  await abrirAprobacion(page, id)
  await expect(fila(page, 'Rosa Álvarez').getByText('Sin correo en el envío: escribe su dirección en el mensaje, o registra su respuesta a mano.')).toBeVisible()
  await expect(lineaCorreo(page, 'Rosa Álvarez')).toHaveCount(0)
  expect(lineasDe(sol)).toEqual([])
})
