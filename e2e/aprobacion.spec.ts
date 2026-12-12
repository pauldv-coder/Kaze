import { test, expect, type Page } from '@playwright/test'
import { borrarProcesoE2E, crearProcesoE2E, solicitudesE2E, tokenE2E } from './_datos'
import { lineasDe, responderPorEnlace, salidas } from './_aprobar'

/* Task 7.7 · K (la aprobación, lado del analista) de punta a punta: lo que los e2e de las 7.1–7.6b no cubrían. El mapa
   de cada caso K1–K8 a su prueba está en el informe de la 7.7. Aquí, con las cuatro personas de la RACI (Marta y Carlos
   en el visto bueno; Rosa y Laura en la final): la final se abre, y salen sus invitaciones, solo con el ÚLTIMO visto
   bueno (uno a mano y otro por el enlace); lo que respondió por el enlace se ve en la pestaña sin «registrado a mano»;
   pedidos los cambios, «Enviar de nuevo a revisión» abre la ronda 2 con las mismas personas y enlaces nuevos, y el
   enlace viejo ya no sirve (ni le llega nada). Quien aprueba, en otro navegador sin sesión. El proceso se crea y se
   borra con sus solicitudes. Corre en los dos proyectos, contra `next start` con el buzón de prueba. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const panel = (page: Page) => page.locator('.kz-appr')
const fila = (page: Page, nombre: string) => panel(page).locator('.kz-appr__item').filter({ hasText: nombre })
const lineaCorreo = (page: Page, nombre: string) => fila(page, nombre).locator('.aprob-correo')
const estadoCabecera = (page: Page) => page.locator('.kz-head__estado .kz-chip')
const actualizar = (page: Page) => page.getByRole('button', { name: 'Actualizar' })
const ENVIADO = /^Correo enviado · \d{1,2} [a-z]{3} \d{4}$/
const PERSONAS = [['vobo', 'Marta Ríos'], ['vobo', 'Carlos Méndez'], ['final', 'Rosa Álvarez'], ['final', 'Laura Gómez']]

test('K4·K5·K6 · la final se abre con el último visto bueno (y solo entonces salen sus invitaciones); tras los cambios, la ronda 2 va a las mismas personas con enlaces nuevos y el viejo ya no sirve', async ({ page, browser }) => {
  test.setTimeout(150_000)
  const nombre = 'E2E · Aprobación de punta a punta'
  id = await crearProcesoE2E(nombre)
  await page.goto(`/procesos/${id}?tab=aprobacion`)
  await page.getByRole('button', { name: 'Enviar As-Is v1 a revisión', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const [r1] = await solicitudesE2E(id)
  const token1 = await tokenE2E(r1.id)
  // Lo que salió al enviar (las invitaciones del visto bueno: e2e/correos-automaticos.spec.ts lo prueba).
  const alEnviar = salidas(r1.id).sort()
  expect(alEnviar).toHaveLength(2)

  // K4 · Carlos, a mano. Es uno de dos vistos buenos: la final sigue en espera y no le sale ningún correo. (La acción
  // espera al despachador: al volver, lo que se debía ya está en el buzón.)
  await fila(page, 'Carlos Méndez').getByRole('button', { name: 'Registrar a mano la respuesta de Carlos Méndez' }).click()
  await fila(page, 'Carlos Méndez').getByRole('button', { name: 'Registrar', exact: true }).click()
  await expect(fila(page, 'Carlos Méndez')).toContainText('registrado a mano')
  await expect(panel(page).locator('.kz-appr__etapa-e')).toHaveText(['En curso', 'En espera'])
  expect(salidas(r1.id).sort()).toEqual(alEnviar)

  // Marta, el último visto bueno, por el enlace: se abre la final y salen las invitaciones de Rosa y Laura.
  await responderPorEnlace(browser, token1, 'CBM-01-P3GM', 'vobo')
  await expect.poll(() => salidas(r1.id).sort())
    .toEqual([...alEnviar, 'Aprobación → laura.gomez@ejemplo.co', 'Aprobación → rosa.alvarez@ejemplo.co'].sort())
  for (const l of lineasDe(r1.id).filter(x => x.asunto.startsWith('Aprobación:'))) expect(l.texto).toContain('/aprobar/' + token1 + '\n')
  // L4 · En la pestaña del analista, Marta figura con su visto bueno, que llegó por el enlace (no «registrado a mano»);
  // la final, con sus correos enviados.
  await actualizar(page).click()
  await expect(fila(page, 'Marta Ríos')).toContainText('Dio su visto bueno')
  await expect(fila(page, 'Marta Ríos')).not.toContainText('registrado a mano')
  for (const n of ['Rosa Álvarez', 'Laura Gómez']) await expect(lineaCorreo(page, n)).toHaveText(ENVIADO)

  // K5 · Laura pide cambios por el enlace: la versión queda en «Cambios solicitados», con su comentario en la pestaña.
  const pedido = 'Falta el paso de firmas de tesorería.'
  await responderPorEnlace(browser, token1, 'CBM-05-L5HZ', { cambios: pedido })
  await actualizar(page).click()
  await expect(estadoCabecera(page)).toHaveText('Cambios solicitados')
  await expect(fila(page, 'Laura Gómez')).toContainText(pedido)
  // Su aviso a quien envió sale en el `after()` de /aprobar: se espera a que llegue antes de fotografiar el buzón de la
  // ronda 1 (si no, podría caer durante el reenvío y parecer un correo de más a la ronda vieja).
  await expect.poll(() => salidas(r1.id)).toContain('Cambios pedidos → carmen@cota.test')

  // K6 · «Enviar de nuevo a revisión»: la ronda 2, con las mismas personas, todas pendientes.
  await expect(page.getByRole('heading', { name: 'Enviar de nuevo As-Is v1 a revisión' })).toBeVisible()
  const ronda1 = salidas(r1.id)
  await page.getByRole('button', { name: 'Enviar de nuevo a revisión' }).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  await expect(estadoCabecera(page)).toHaveText('En revisión')
  const [s1, s2, ...otras] = await solicitudesE2E(id)
  expect(otras).toEqual([])
  expect([s1.id, s1.ronda, s1.estado]).toEqual([r1.id, 1, 'cambios'])
  expect([s2.ronda, s2.estado]).toEqual([2, 'revision'])
  expect(s2.personas.map(p => [p.etapa, p.nombre])).toEqual(PERSONAS)
  expect(s2.personas.map(p => p.decision)).toEqual(['pendiente', 'pendiente', 'pendiente', 'pendiente'])
  // Sus invitaciones llevan el enlace nuevo; a la ronda vieja no le sale nada más.
  const token2 = await tokenE2E(s2.id)
  expect(token2).not.toBe(token1)
  const nuevas = lineasDe(s2.id)
  expect(nuevas.map(l => l.para[0]).sort()).toEqual(['carlos.mendez@ejemplo.co', 'marta.rios@ejemplo.co'])
  for (const l of nuevas) {
    expect(l.texto).toContain('/aprobar/' + token2 + '\n')
    expect(l.texto).not.toContain(token1)
  }
  expect(salidas(r1.id)).toEqual(ronda1)

  // El enlace viejo ya no sirve: solo el mensaje de la ronda cerrada, sin el proceso. El nuevo, con el mismo código, sí.
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  try {
    const marta = await ctx.newPage()
    await marta.goto('/aprobar/' + token1)
    await expect(marta.getByRole('status')).toHaveText('Esta ronda se cerró porque alguien pidió cambios. Te llegará un enlace nuevo.')
    await expect(marta.getByRole('textbox', { name: 'Tu código' })).toHaveCount(0)
    await expect(marta.getByRole('heading', { level: 1 })).toHaveCount(0)
    const html = await marta.content()
    for (const t of [nombre, 'En pocas palabras', 'SIPOC', 'data:image/svg+xml']) expect(html, t).not.toContain(t)
    await marta.goto('/aprobar/' + token2)
    await marta.getByRole('textbox', { name: 'Tu código' }).fill('CBM-01-P3GM')
    await marta.getByRole('button', { name: 'Continuar' }).click()
    await expect(marta.locator('aside.apr-responder .apr-hola')).toHaveText('Hola, Marta Ríos (Analista contable). Te piden tu visto bueno de As-Is v1.')
  } finally {
    await ctx.close()
  }
})
