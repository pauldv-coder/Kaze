import { test, expect, type Locator, type Page } from '@playwright/test'
import {
  aprobarTodosE2E, borrarProcesoE2E, crearProcesoE2E, enviarConVoboE2E, enviarPersonasE2E, escribirDocumentoE2E, leerProcesoE2E,
  responderE2E, tokenE2E,
} from './_datos'

/* Task 7.2 · Correos (spec §6.8). En revisión, cada persona pendiente de la etapa en curso tiene «Enviar correo» (mi
   correo, Gmail, Outlook o copiarlo) con el enlace de la solicitud (`KAZE_URL` + /aprobar/ + su token), el código
   GUARDADO en la solicitud y la firma de quien lo envía (el usuario de la sesión). Aprobada, «Avisar a los informados»
   (en CCO). Los enlaces abren otra pestaña: aquí se miran sus `href`, no se siguen. Cada prueba crea su proceso y lo
   borra con sus solicitudes. Corre en los dos proyectos. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const panel = (page: Page) => page.locator('.kz-appr')
const fila = (page: Page, nombre: string) => panel(page).locator('.kz-appr__item').filter({ hasText: nombre })
const menu = (donde: Locator, etiqueta = 'Enviar correo') => donde.locator('details.mcorreo').filter({ has: donde.page().locator('summary', { hasText: etiqueta }) })
const resumen = (m: Locator) => m.locator('summary')
const brindis = (page: Page) => page.locator('.brindis')

/** Los parámetros de un `mailto:` (asunto, cuerpo, cco) y su destinatario. */
function leerMailto(href: string | null): { para: string; q: URLSearchParams } {
  expect(href).toMatch(/^mailto:/)
  const [para, consulta] = href!.slice('mailto:'.length).split('?')
  return { para: decodeURIComponent(para), q: new URLSearchParams(consulta) }
}

/** Lo que quedó en el portapapeles. Windows lo devuelve con saltos CRLF aunque se haya escrito con LF: se normaliza. */
const portapapeles = async (page: Page) => (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')

async function abrirAprobacion(page: Page, procesoId: string) {
  await page.goto(`/procesos/${procesoId}?tab=aprobacion`)
  await expect(panel(page)).toBeVisible()
}

test('en revisión, «Enviar correo» lleva el enlace de la solicitud, el código guardado y la firma de quien lo envía; solo para las personas pendientes de la etapa en curso', async ({ page, baseURL }) => {
  id = await crearProcesoE2E('E2E · Correos invitación')
  const sol = await enviarConVoboE2E(id)
  const enlace = `${baseURL}/aprobar/${await tokenE2E(sol)}`
  // El código va como se guardó: aunque el contacto cambie después en el documento, el correo no cambia (§6.8).
  const doc = (await leerProcesoE2E(id)).documento as { participantes: { id: string; verif: string; correo: string }[] }
  const marta = doc.participantes.find(c => c.id === 'u_marta')!
  marta.verif = 'ZZZZ'
  marta.correo = 'otra@ejemplo.co'
  await escribirDocumentoE2E(id, doc)
  await abrirAprobacion(page, id)

  const m = menu(fila(page, 'Marta Ríos'))
  await expect(resumen(m)).toHaveText('Enviar correo')
  // Fix round 1 (C-m2): cada «Enviar correo» lleva en su nombre a quién va, como «Registrar a mano».
  await expect(resumen(m)).toHaveAccessibleName('Enviar correo a Marta Ríos')
  // Task 7.6b: los correos salen solos y «Enviar correo» queda de respaldo (antes, fix round 1 C-m1: los preparaba
  // quien envía).
  await expect(page.locator('.aprob-pasos__l > li')).toHaveText([
    'Kaze le manda a cada persona un correo con su enlace y su código; bajo su nombre ves si salió. Si no salió, usa Reenviar, o prepáralo tú con Enviar correo.',
    'Cada persona responde desde el enlace de su correo y su respuesta llega a esta pestaña.',
  ])
  // La aprobación final está en espera: nadie de ella tiene correo que enviar todavía.
  await expect(fila(page, 'Rosa Álvarez').locator('details.mcorreo')).toHaveCount(0)
  await resumen(m).click()
  await expect(m.getByRole('link')).toHaveText(['Abrir en mi correo', 'Abrir en Gmail', 'Abrir en Outlook'])
  await expect(m.getByRole('button', { name: 'Copiar el correo' })).toBeVisible()

  const { para, q } = leerMailto(await m.getByRole('link', { name: 'Abrir en mi correo' }).getAttribute('href'))
  expect(para).toBe('e2e@ejemplo.co')
  expect(q.get('subject')).toBe('Visto bueno: E2E · Correos invitación (As-Is v1)')
  const cuerpo = q.get('body')!
  expect(cuerpo.startsWith('Hola Marta:\r\n')).toBe(true)
  expect(cuerpo).toContain('1. Abre este enlace: ' + enlace + '\r\n')
  expect(cuerpo).toContain('2. Escribe tu código: CBM-01-P3GM\r\n')
  expect(cuerpo.endsWith('Gracias,\r\nCarmen Vidal')).toBe(true)

  const gmail = await m.getByRole('link', { name: 'Abrir en Gmail' }).getAttribute('href')
  expect(gmail!.startsWith('https://mail.google.com/mail/?view=cm&fs=1&to=e2e%40ejemplo.co&su=')).toBe(true)
  // Task 7.7 (K3): el asunto va codificado como en el prototipo (espacios como %20, no «+»; los paréntesis, tal cual).
  expect(gmail).toContain('&su=Visto%20bueno%3A%20E2E%20%C2%B7%20Correos%20invitaci%C3%B3n%20(As-Is%20v1)&')
  const cuerpoGmail = new URLSearchParams(gmail!.split('?')[1]).get('body')
  expect(cuerpoGmail).toContain('1. Abre este enlace: ' + enlace + '\n')
  expect(cuerpoGmail).toContain('2. Escribe tu código: CBM-01-P3GM\n')
  const outlook = await m.getByRole('link', { name: 'Abrir en Outlook' }).getAttribute('href')
  expect(outlook!.startsWith('https://outlook.office.com/mail/deeplink/compose?to=e2e%40ejemplo.co&subject=')).toBe(true)
  for (const l of await m.getByRole('link').all()) {
    await expect(l).toHaveAttribute('target', '_blank')
    await expect(l).toHaveAttribute('rel', /noopener/)
  }

  // Cuando todos los vistos buenos llegan, se abre la final: el correo pasa a Rosa, con «Aprobación:».
  await responderE2E(sol, 'Marta Ríos', 'aprobado')
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(fila(page, 'Marta Ríos').locator('details.mcorreo')).toHaveCount(0)
  const r = menu(fila(page, 'Rosa Álvarez'))
  await resumen(r).click()
  const rosa = leerMailto(await r.getByRole('link', { name: 'Abrir en mi correo' }).getAttribute('href'))
  expect(rosa.q.get('subject')).toBe('Aprobación: E2E · Correos invitación (As-Is v1)')
  expect(rosa.q.get('body')).toContain('2. Escribe tu código: CBM-03-R4TN\r\n')
})

test('«Copiar el correo» deja el correo entero en el portapapeles, lo dice y cierra el menú; Esc y un clic fuera también lo cierran', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
  id = await crearProcesoE2E('E2E · Correos copiar')
  const sol = await enviarConVoboE2E(id)
  const enlace = `${baseURL}/aprobar/${await tokenE2E(sol)}`
  await abrirAprobacion(page, id)

  const m = menu(fila(page, 'Marta Ríos'))
  await resumen(m).click()
  await m.getByRole('button', { name: 'Copiar el correo' }).click()
  await expect(brindis(page)).toHaveText('Correo copiado: pégalo en un mensaje nuevo.')
  await expect(m).not.toHaveAttribute('open', /.*/)
  const copiado = await portapapeles(page)
  expect(copiado.startsWith('Para: e2e@ejemplo.co\nAsunto: Visto bueno: E2E · Correos copiar (As-Is v1)\n\nHola Marta:\n')).toBe(true)
  expect(copiado).toContain('1. Abre este enlace: ' + enlace + '\n')
  expect(copiado.endsWith('Gracias,\nCarmen Vidal')).toBe(true)

  // Esc lo cierra y el foco vuelve a «Enviar correo» (no cae al body).
  await resumen(m).click()
  await expect(m).toHaveAttribute('open', '')
  await m.getByRole('link', { name: 'Abrir en Gmail' }).focus()
  await page.keyboard.press('Escape')
  await expect(m).not.toHaveAttribute('open', /.*/)
  await expect(resumen(m)).toBeFocused()
  // Un clic fuera también.
  await resumen(m).click()
  await expect(m).toHaveAttribute('open', '')
  await panel(page).locator('.kz-appr__title').click()
  await expect(m).not.toHaveAttribute('open', /.*/)
})

test('una persona que se envió sin correo: el menú sale sin destinatario y la nota lo dice', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Correos sin correo')
  await enviarPersonasE2E(id, false, [{ etapa: 'final', contacto: 3, nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', correo: '', codigo: 'CBM-03-R4TN' }])
  await abrirAprobacion(page, id)
  const rosa = fila(page, 'Rosa Álvarez')
  await expect(rosa.locator('.aprob__falta')).toHaveText('sin correo')
  await expect(rosa.getByText('Sin correo en el envío: escribe su dirección en el mensaje, o registra su respuesta a mano.')).toBeVisible()
  const m = menu(rosa)
  await resumen(m).click()
  const { para, q } = leerMailto(await m.getByRole('link', { name: 'Abrir en mi correo' }).getAttribute('href'))
  expect(para).toBe('')
  expect(q.get('subject')).toBe('Aprobación: E2E · Correos sin correo (As-Is v1)')
})

test('aprobada: «Avisar a los informados» va en CCO a los informados con correo, con su propio aviso al copiar', async ({ page, context, baseURL }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
  id = await crearProcesoE2E('E2E · Correos informados')
  await aprobarTodosE2E(await enviarConVoboE2E(id))
  await abrirAprobacion(page, id)
  const pie = panel(page).locator('.kz-appr__pie')
  await expect(pie.locator('.texto')).toHaveText('Avisa a los informados (Diego López) y adjunta el documento Word.')
  const m = menu(pie, 'Avisar a los informados')
  await resumen(m).click()
  const { para, q } = leerMailto(await m.getByRole('link', { name: 'Abrir en mi correo' }).getAttribute('href'))
  expect(para).toBe('')
  expect(q.get('bcc')).toBe('diego.lopez@ejemplo.co')
  expect(q.get('subject')).toBe('Proceso aprobado: E2E · Correos informados (As-Is v1)')
  expect(q.get('body')!.endsWith('Gracias,\r\nCarmen Vidal')).toBe(true)
  // Las personas de la solicitud ya respondieron: ninguna tiene correo que enviar.
  await expect(panel(page).locator('.kz-appr__item details.mcorreo')).toHaveCount(0)
  await m.getByRole('button', { name: 'Copiar el correo' }).click()
  await expect(brindis(page)).toHaveText('Correo copiado: pégalo en un mensaje nuevo y adjunta el documento Word.')
  expect((await portapapeles(page)).startsWith('CCO: diego.lopez@ejemplo.co\nAsunto: Proceso aprobado: ')).toBe(true)
})

test('aprobada sin informados con correo válido: no hay «Avisar a los informados»', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Correos sin informados')
  const doc = (await leerProcesoE2E(id)).documento as { participantes: { id: string; correo: string }[] }
  doc.participantes.find(c => c.id === 'u_diego')!.correo = 'diego@'
  await escribirDocumentoE2E(id, doc)
  await aprobarTodosE2E(await enviarConVoboE2E(id))
  await abrirAprobacion(page, id)
  await expect(panel(page).getByRole('heading', { name: 'Aprobación de As-Is v1' })).toBeVisible()
  await expect(page.locator('details.mcorreo')).toHaveCount(0)
})
