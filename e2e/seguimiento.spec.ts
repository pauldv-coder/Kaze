import { test, expect, type Page } from '@playwright/test'
import {
  aprobarTodosE2E, atrasarEnvioE2E, borrarProcesoE2E, crearProcesoE2E, enviarARevisionE2E, enviarConVoboE2E, enviarPersonasE2E, escribirDocumentoE2E,
  estadoSolicitudE2E, guardarComoOtroE2E, leerProcesoE2E, personasE2E, responderE2E, retirarE2E,
} from './_datos'
import { cortarAccion, fallarAccion, registrarAcciones, retenerAccion } from './_acciones'
import { diaDelNegocio } from '@/lib/data/metrics'
import { fechaCorta } from '@/lib/captura/modelo'

/* Task 7.3 · Seguimiento (spec §6.1 paso 5, §6.6): registrar a mano la respuesta de una persona pendiente de la etapa
   en curso (decisión, comentario si pide cambios, y fecha) y retirar de revisión. Los mensajes de avance son los del
   prototipo (aprobar.jsx:128-142); tras cada registro o retiro la pestaña trae el proceso y sus solicitudes, como
   tras enviar. Lo que cambió en el servidor mientras el formulario estaba abierto (respondió por el enlace, la
   retiraron, la aprobaron) se dice y se ve. Mientras la acción viaja, el contenido queda `inert` y el estado se
   anuncia fuera (como el envío). Cada prueba crea su proceso y lo borra con sus solicitudes. Retener o cortar una
   acción necesita su id del manifiesto del build: corre contra `next start`. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const panel = (page: Page) => page.locator('.kz-appr')
const fila = (page: Page, nombre: string) => panel(page).locator('.kz-appr__item').filter({ hasText: nombre })
const aMano = (page: Page, nombre: string) => fila(page, nombre).getByRole('button', { name: 'Registrar a mano la respuesta de ' + nombre })
const grupo = (page: Page, nombre: string) => fila(page, nombre).getByRole('group', { name: 'Respuesta de ' + nombre })
const registrarBtn = (page: Page, nombre: string) => fila(page, nombre).getByRole('button', { name: 'Registrar', exact: true })
const brindis = (page: Page) => page.locator('.brindis')
const estadoCabecera = (page: Page) => page.locator('.kz-head__estado .kz-chip')
const contenido = (page: Page) => page.locator('.captura .contenido')
const tituloPanel = (page: Page) => panel(page).getByRole('heading', { name: 'Aprobación de As-Is v1' }).locator('[tabindex="-1"]')
const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const errorRetiro = (page: Page) => page.locator('.aprobacion > .kz-field__error[role="alert"]')
const chips = (page: Page, etapa: string) => page.getByRole('group', { name: etapa, exact: true }).locator('.selper__chip')
/** Día de Bogotá desplazado `n` días desde hoy. */
const dia = (n: number) => diaDelNegocio(new Date(Date.now() + n * 86_400_000))

async function abrirAprobacion(page: Page, procesoId: string) {
  await page.goto(`/procesos/${procesoId}?tab=aprobacion`)
  await expect(panel(page)).toBeVisible()
}

test('registrar a mano el visto bueno y la aprobación final: la fila, el aviso de avance, el foco y lo guardado', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento registrar')
  const sol = await enviarConVoboE2E(id)                 // visto bueno de Marta Ríos; aprobación final de Rosa Álvarez
  await abrirAprobacion(page, id)
  // La aprobación final está en espera: nadie de ella se registra todavía.
  await expect(aMano(page, 'Rosa Álvarez')).toHaveCount(0)

  await aMano(page, 'Marta Ríos').click()
  // El enlace desaparece: el foco pasa al formulario (no cae al body).
  const si = grupo(page, 'Marta Ríos').getByRole('button', { name: 'Dio su visto bueno' })
  await expect(si).toBeFocused()
  await expect(si).toHaveAttribute('aria-pressed', 'true')
  await expect(grupo(page, 'Marta Ríos').getByRole('button', { name: 'Pidió cambios' })).toHaveAttribute('aria-pressed', 'false')
  const fecha = fila(page, 'Marta Ríos').getByLabel('Fecha de la respuesta')
  await expect(fecha).toHaveValue(dia(0))
  await expect(fecha).toHaveAttribute('min', dia(0))
  await expect(fecha).toHaveAttribute('max', dia(0))
  await fila(page, 'Marta Ríos').getByLabel('Comentario (opcional)').fill('Lo vio en la reunión del lunes')
  await registrarBtn(page, 'Marta Ríos').click()

  await expect(brindis(page)).toHaveText('Ya están todos los vistos buenos: envía la aprobación final.')
  await expect(page.getByRole('heading', { name: 'Etapa 2: Aprobación final' })).toBeFocused()
  await expect(fila(page, 'Marta Ríos')).toContainText('Dio su visto bueno')
  await expect(fila(page, 'Marta Ríos')).toContainText('registrado a mano')
  await expect(fila(page, 'Marta Ríos')).toContainText('Lo vio en la reunión del lunes')
  await expect(aMano(page, 'Marta Ríos')).toHaveCount(0)

  await aMano(page, 'Rosa Álvarez').click()
  await expect(grupo(page, 'Rosa Álvarez').getByRole('button', { name: 'Aprobó' })).toBeFocused()
  await registrarBtn(page, 'Rosa Álvarez').click()
  await expect(brindis(page)).toHaveText('As-Is v1 quedó aprobada.')
  await expect(estadoCabecera(page)).toHaveText('Aprobado')
  await expect(tituloPanel(page)).toBeFocused()
  await expect(page.getByRole('heading', { name: 'Versiones aprobadas' })).toBeVisible()

  expect(await personasE2E(sol)).toEqual([
    { nombre: 'Marta Ríos', etapa: 'vobo', decision: 'aprobado', comentario: 'Lo vio en la reunión del lunes', via: 'manual', registradaPor: 'Carmen Vidal', dia: dia(0) },
    { nombre: 'Rosa Álvarez', etapa: 'final', decision: 'aprobado', comentario: null, via: 'manual', registradaPor: 'Carmen Vidal', dia: dia(0) },
  ])
})

test('pidió cambios exige decir cuáles (con su motivo); «Cancelar» devuelve el foco; el reenvío prellena las personas de la solicitud', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento cambios')
  const sol = await enviarConVoboE2E(id)
  const orden = registrarAcciones(page, ['registrarManualAction'])
  await abrirAprobacion(page, id)

  await aMano(page, 'Marta Ríos').click()
  await fila(page, 'Marta Ríos').getByRole('button', { name: 'Cancelar' }).click()
  await expect(grupo(page, 'Marta Ríos')).toHaveCount(0)
  await expect(aMano(page, 'Marta Ríos')).toBeFocused()

  await aMano(page, 'Marta Ríos').click()
  await grupo(page, 'Marta Ríos').getByRole('button', { name: 'Pidió cambios' }).click()
  await expect(grupo(page, 'Marta Ríos').getByRole('button', { name: 'Pidió cambios' })).toHaveAttribute('aria-pressed', 'true')
  const que = fila(page, 'Marta Ríos').getByLabel('Qué pidió cambiar (obligatorio)')
  await expect(que).toBeVisible()
  await expect(registrarBtn(page, 'Marta Ríos')).toHaveAttribute('aria-disabled', 'true')
  await expect(registrarBtn(page, 'Marta Ríos')).toHaveAccessibleDescription('Escribe qué pidió cambiar.')
  await expect(fila(page, 'Marta Ríos').getByText('Escribe qué pidió cambiar.')).toBeVisible()
  // Apagado no hace nada: ni con blancos (`force`: Playwright no pulsa un aria-disabled, una persona sí puede).
  await registrarBtn(page, 'Marta Ríos').click({ force: true })
  await que.fill('  ')
  await registrarBtn(page, 'Marta Ríos').click({ force: true })
  await page.waitForTimeout(400)
  expect(orden).toEqual([])
  await que.fill('Falta el paso de firmas')
  await expect(registrarBtn(page, 'Marta Ríos')).not.toHaveAttribute('aria-disabled')
  await registrarBtn(page, 'Marta Ríos').click()

  await expect(brindis(page)).toHaveText('Marta Ríos pide cambios: está en el Resumen, en «Cambios pedidos en la aprobación». Corrige y vuelve a enviar.')
  await expect(estadoCabecera(page)).toHaveText('Cambios solicitados')
  await expect(page.getByText('Marta Ríos pidió cambios: edita esta versión y vuelve a enviarla.')).toBeVisible()
  await expect(tituloPanel(page)).toBeFocused()
  await expect(fila(page, 'Marta Ríos')).toContainText('Falta el paso de firmas')
  // «Enviar de nuevo a revisión» con las personas de la solicitud (Marta y Rosa), no las de la RACI (que suma a Carlos y Laura).
  await expect(page.getByRole('heading', { name: 'Enviar de nuevo As-Is v1 a revisión' })).toBeVisible()
  await expect(chips(page, '1 · Visto bueno de las áreas')).toHaveCount(1)
  await expect(chips(page, '1 · Visto bueno de las áreas')).toContainText('Marta Ríos')
  await expect(chips(page, '2 · Aprobación final')).toHaveCount(1)
  await expect(chips(page, '2 · Aprobación final')).toContainText('Rosa Álvarez')
  expect((await personasE2E(sol))[0]).toMatchObject({ decision: 'cambios', comentario: 'Falta el paso de firmas', via: 'manual' })
})

test('la fecha va del día del envío a hoy y, en la final, desde el último visto bueno; fuera de la ventana no se registra', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento fecha')
  const sol = await enviarConVoboE2E(id)
  await atrasarEnvioE2E(sol, 3)
  await abrirAprobacion(page, id)

  await aMano(page, 'Marta Ríos').click()
  const fecha = fila(page, 'Marta Ríos').getByLabel('Fecha de la respuesta')
  await expect(fecha).toHaveAttribute('min', dia(-3))
  await expect(fecha).toHaveAttribute('max', dia(0))
  await fecha.fill(dia(-4))
  await expect(registrarBtn(page, 'Marta Ríos')).toHaveAttribute('aria-disabled', 'true')
  await expect(registrarBtn(page, 'Marta Ríos')).toHaveAccessibleDescription('Elige una fecha entre el ' + fechaCorta(dia(-3)) + ' y hoy.')
  await fecha.fill(dia(1))
  await expect(registrarBtn(page, 'Marta Ríos')).toHaveAttribute('aria-disabled', 'true')
  await fecha.fill(dia(-2))
  await registrarBtn(page, 'Marta Ríos').click()
  await expect(brindis(page)).toHaveText('Ya están todos los vistos buenos: envía la aprobación final.')

  await aMano(page, 'Rosa Álvarez').click()
  const final = fila(page, 'Rosa Álvarez').getByLabel('Fecha de la respuesta')
  await expect(final).toHaveAttribute('min', dia(-2))
  await expect(final).toHaveValue(dia(0))
  await final.fill(dia(-1))
  await registrarBtn(page, 'Rosa Álvarez').click()
  await expect(brindis(page)).toHaveText('As-Is v1 quedó aprobada.')
  expect((await personasE2E(sol)).map(x => x.dia)).toEqual([dia(-2), dia(-1)])
})

test('si el servidor cambió con el formulario abierto (respondió por el enlace; la retiraron): lo dice, trae lo vigente y el foco no cae', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento cambió')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)

  await aMano(page, 'Marta Ríos').click()
  await responderE2E(sol, 'Marta Ríos', 'aprobado')
  await registrarBtn(page, 'Marta Ríos').click()
  // Fix round 1 (A-M5a): «Ves el estado actual» porque la recarga lo trajo y lo aplicó.
  await expect(brindis(page)).toHaveText('Marta Ríos ya había respondido. Ves el estado actual.')
  await expect(fila(page, 'Marta Ríos')).toContainText('Dio su visto bueno')
  await expect(fila(page, 'Marta Ríos')).not.toContainText('registrado a mano')
  await expect(grupo(page, 'Marta Ríos')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Etapa 2: Aprobación final' })).toBeFocused()

  await aMano(page, 'Rosa Álvarez').click()
  await retirarE2E(sol)
  await registrarBtn(page, 'Rosa Álvarez').click()
  await expect(brindis(page)).toHaveText('No se registró la respuesta de Rosa Álvarez: esta ronda ya se cerró. Ves el estado actual.')
  const enviar = page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })
  await expect(enviar).toBeVisible()
  await expect(enviar).toBeFocused()
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  expect((await personasE2E(sol))[1]).toMatchObject({ nombre: 'Rosa Álvarez', decision: 'pendiente' })
})

test('retirar de revisión: se confirma («Cancelar» devuelve el foco); mientras viaja, el contenido inerte y el estado fuera; la versión vuelve a borrador', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento retirar')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  const retirar = page.getByRole('button', { name: 'Retirar de revisión' })

  await retirar.click()
  const confirmar = page.getByRole('alertdialog', { name: '¿Retirar As-Is v1 de revisión? Vuelve a borrador; las respuestas que ya llegaron se pierden.' })
  await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await confirmar.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirmar).toHaveCount(0)
  await expect(retirar).toBeFocused()

  await retirar.click()
  const retiro = await retenerAccion(page, 'retirarAction')
  await confirmar.getByRole('button', { name: 'Retirar de revisión' }).click()
  await expect.poll(() => retiro.retenidas).toBe(1)
  await expect(contenido(page)).toHaveAttribute('inert', '')
  // El estado, en la región viva de fuera; junto a la confirmación, solo a la vista.
  await expect(page.getByRole('status').filter({ hasText: 'Retirando de revisión…' })).toBeVisible()
  await expect(contenido(page).locator('[aria-hidden="true"]').filter({ hasText: 'Retirando de revisión…' })).toBeVisible()
  await expect(contenido(page).getByRole('status').filter({ hasText: 'Retirando de revisión…' })).toHaveCount(0)
  retiro.soltar()

  const titulo = page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })
  await expect(titulo).toBeVisible()
  await expect(titulo).toBeFocused()
  await expect(brindis(page)).toHaveText('As-Is v1 se retiró de revisión: vuelve a estar en borrador.')
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  await expect(page.getByRole('status').filter({ hasText: 'Retirando de revisión…' })).toHaveCount(0)
  expect(await estadoSolicitudE2E(sol)).toBe('retirada')
})

test('retirar cuando ya no estaba en revisión (la aprobaron por el enlace): lo dice y se ve la versión aprobada', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento retirar tarde')
  const sol = await enviarARevisionE2E(id)              // solo Rosa Álvarez, en la aprobación final
  await abrirAprobacion(page, id)
  await page.getByRole('button', { name: 'Retirar de revisión' }).click()
  await aprobarTodosE2E(sol)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retirar de revisión' }).click()
  // Fix round 1 (A-M5b): lo que se sabe es que esa ronda se cerró (otra persona pudo retirarla y reenviar la versión).
  await expect(brindis(page)).toHaveText('No se retiró As-Is v1 de revisión: esa ronda ya se había cerrado. Ves el estado actual.')
  await expect(estadoCabecera(page)).toHaveText('Aprobado')
  await expect(fila(page, 'Rosa Álvarez')).toContainText('Aprobó')
  await expect(tituloPanel(page)).toBeFocused()
  expect(await estadoSolicitudE2E(sol)).toBe('aprobada')
})

test('mientras el registro viaja: el contenido inerte, el estado fuera y, junto al botón, solo a la vista', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento en vuelo')
  await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  await aMano(page, 'Marta Ríos').click()
  const reg = await retenerAccion(page, 'registrarManualAction')
  await registrarBtn(page, 'Marta Ríos').click()
  await expect.poll(() => reg.retenidas).toBe(1)
  await expect(contenido(page)).toHaveAttribute('inert', '')
  await expect(page.getByRole('status').filter({ hasText: 'Registrando la respuesta…' })).toBeVisible()
  await expect(fila(page, 'Marta Ríos').locator('[aria-hidden="true"]').filter({ hasText: 'Registrando la respuesta…' })).toBeVisible()
  await expect(contenido(page).getByRole('status').filter({ hasText: 'Registrando la respuesta…' })).toHaveCount(0)
  reg.soltar()
  await expect(brindis(page)).toHaveText('Ya están todos los vistos buenos: envía la aprobación final.')
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  await expect(page.getByText('Registrando la respuesta…')).toHaveCount(0)
})

test('sin red al registrar: no sabemos si llegó; el error queda en el formulario y «Actualizar» con el mismo estado lo resuelve', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento sin red')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  await aMano(page, 'Marta Ríos').click()
  const corte = await cortarAccion(page, 'registrarManualAction')
  corte.cortar(1)
  await registrarBtn(page, 'Marta Ríos').click()
  const dudoso = 'Sin conexión: no sabemos si se registró la respuesta de Marta Ríos. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.'
  await expect(fila(page, 'Marta Ríos').getByRole('alert')).toHaveText(dudoso)
  await expect(registrarBtn(page, 'Marta Ríos')).toBeFocused()
  expect(corte.cortadas()).toBe(1)
  // Con red, «Actualizar» prueba que no llegó: el error se va y el formulario sigue para volver a intentarlo.
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(fila(page, 'Marta Ríos').getByRole('alert')).toHaveCount(0)
  await expect(grupo(page, 'Marta Ríos')).toBeVisible()
  await registrarBtn(page, 'Marta Ríos').click()
  await expect(brindis(page)).toHaveText('Ya están todos los vistos buenos: envía la aprobación final.')
  expect((await personasE2E(sol))[0]).toMatchObject({ decision: 'aprobado', via: 'manual' })
})

test('sin red al retirar: no sabemos si se retiró; el error queda bajo «Retirar de revisión», que se queda con el foco, y «Actualizar» lo resuelve', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento retirar sin red')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  const retirar = page.getByRole('button', { name: 'Retirar de revisión' })
  await retirar.click()
  const corte = await cortarAccion(page, 'retirarAction')
  corte.cortar(1)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retirar de revisión' }).click()
  const dudoso = 'Sin conexión: no sabemos si As-Is v1 se retiró de revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.'
  const error = page.locator('.aprobacion > .kz-field__error[role="alert"]')
  await expect(error).toHaveText(dudoso)
  // La recarga de después trajo que sigue en revisión: la vista no cambia y el foco vuelve al enlace.
  await expect(retirar).toBeFocused()
  expect(corte.cortadas()).toBe(1)
  expect(await estadoSolicitudE2E(sol)).toBe('revision')
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(error).toHaveCount(0)
  await expect(estadoCabecera(page)).toHaveText('En revisión')
})

test('el avance sale de lo que trajo la recarga: si otra persona respondió entretanto, cuenta la que de verdad falta', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento avance')
  const sol = await enviarPersonasE2E(id, true, [
    { etapa: 'vobo', contacto: 1, nombre: 'Marta Ríos', cargo: 'Analista contable', correo: 'e2e@ejemplo.co', codigo: 'CBM-01-P3GM' },
    { etapa: 'vobo', contacto: 4, nombre: 'Carlos Méndez', cargo: 'Jefe de tesorería', correo: 'e2e@ejemplo.co', codigo: 'CBM-04-C8WQ' },
    { etapa: 'final', contacto: 3, nombre: 'Rosa Álvarez', cargo: 'Jefe de contabilidad', correo: 'e2e@ejemplo.co', codigo: 'CBM-03-R4TN' },
  ])
  await abrirAprobacion(page, id)
  await aMano(page, 'Marta Ríos').click()
  // Con lo de antes faltaría Carlos; pero Carlos responde por el enlace mientras el formulario está abierto.
  await responderE2E(sol, 'Carlos Méndez', 'aprobado')
  await registrarBtn(page, 'Marta Ríos').click()
  await expect(brindis(page)).toHaveText('Ya están todos los vistos buenos: envía la aprobación final.')
  await expect(fila(page, 'Carlos Méndez')).toContainText('Dio su visto bueno')
  await expect(page.getByRole('heading', { name: 'Etapa 2: Aprobación final' })).toBeFocused()
})

test('si la recarga tras registrar falla: lo dice y pide «Actualizar»; tras retirar, la versión se ve en borrador igual', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento sin recarga')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  const recarga = await cortarAccion(page, 'recargarProcesoAction')
  await aMano(page, 'Marta Ríos').click()
  recarga.cortar(1)
  await registrarBtn(page, 'Marta Ríos').click()
  await expect(brindis(page)).toHaveText('Se registró la respuesta de Marta Ríos, pero no pudimos traer el estado nuevo: pulsa «Actualizar».')
  expect(recarga.cortadas()).toBe(1)
  expect((await personasE2E(sol))[0]).toMatchObject({ decision: 'aprobado', via: 'manual' })
  // El formulario se cierra y el foco no cae; «Actualizar» trae la respuesta.
  await expect(grupo(page, 'Marta Ríos')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeFocused()
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(fila(page, 'Marta Ríos')).toContainText('registrado a mano')

  // Retirar con la recarga cortada: lo que hizo el servidor se sabe, y la versión pasa a borrador.
  await page.getByRole('button', { name: 'Retirar de revisión' }).click()
  recarga.cortar(1)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retirar de revisión' }).click()
  const titulo = page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })
  await expect(titulo).toBeVisible()
  await expect(titulo).toBeFocused()
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  expect(recarga.cortadas()).toBe(2)
  expect(await estadoSolicitudE2E(sol)).toBe('retirada')
})

/* ---------- fix round 1 de la 7.2–7.4 ---------- */

// I1: el reenvío prellena las personas de la solicitud anterior por su número de contacto. Si el contacto del visto
// bueno ya no existe (se borró y se volvió a agregar: otro número), la etapa no desaparece en silencio: queda, vacía, y
// no deja enviar (aprobar.jsx:107-112).
test('reenvío: si la persona del visto bueno ya no está entre los contactos, la etapa sigue, vacía, y no deja enviar', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento reenvío sin contacto')
  const sol = await enviarConVoboE2E(id)
  await responderE2E(sol, 'Marta Ríos', 'cambios', 'Falta un paso')
  const doc = (await leerProcesoE2E(id)).documento as { participantes: { id: string; num: number }[] }
  doc.participantes.find(c => c.id === 'u_marta')!.num = Math.max(...doc.participantes.map(c => c.num)) + 1
  await escribirDocumentoE2E(id, doc)
  await abrirAprobacion(page, id)
  await expect(page.getByRole('heading', { name: 'Enviar de nuevo As-Is v1 a revisión' })).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Pedir primero el visto bueno de las áreas que intervienen' })).toBeChecked()
  await expect(page.getByRole('group', { name: '1 · Visto bueno de las áreas', exact: true })).toBeVisible()
  await expect(chips(page, '1 · Visto bueno de las áreas')).toHaveCount(0)
  await expect(chips(page, '2 · Aprobación final')).toHaveCount(1)
  await expect(chips(page, '2 · Aprobación final')).toContainText('Rosa Álvarez')
  const enviar = page.getByRole('button', { name: 'Enviar de nuevo a revisión' })
  await expect(enviar).toHaveAttribute('aria-disabled', 'true')
  await expect(enviar).toHaveAccessibleDescription('Elige quién da el visto bueno de las áreas.')
})

// A-M2: una excepción que no es un corte de red ni la navegación de Next (un 5xx, una acción que el servidor ya no
// reconoce tras un despliegue): se dice, junto al control, como la cola de guardado («recarga la página»).
test('una excepción al registrar o al retirar (un 500): no sabemos si entró; lo dice junto al control y pide recargar la página', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento excepción')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  const reg = await fallarAccion(page, 'registrarManualAction')
  await aMano(page, 'Marta Ríos').click()
  reg.fallar(1)
  await registrarBtn(page, 'Marta Ríos').click()
  const texto = 'No pudimos confirmar si se registró la respuesta de Marta Ríos: recarga la página para ver su estado.'
  await expect(fila(page, 'Marta Ríos').getByRole('alert')).toHaveText(texto)
  await expect(brindis(page)).toHaveText(texto)
  await expect(registrarBtn(page, 'Marta Ríos')).toBeFocused()
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  expect(reg.falladas()).toBe(1)
  expect((await personasE2E(sol))[0]).toMatchObject({ nombre: 'Marta Ríos', decision: 'pendiente' })

  await fila(page, 'Marta Ríos').getByRole('button', { name: 'Cancelar' }).click()
  const ret = await fallarAccion(page, 'retirarAction')
  const retirar = page.getByRole('button', { name: 'Retirar de revisión' })
  await retirar.click()
  ret.fallar(1)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retirar de revisión' }).click()
  await expect(errorRetiro(page)).toHaveText('No pudimos confirmar si As-Is v1 se retiró de revisión: recarga la página para ver su estado.')
  await expect(retirar).toBeFocused()
  expect(ret.falladas()).toBe(1)
  expect(await estadoSolicitudE2E(sol)).toBe('revision')
})

// A-M3: con algo propio sin guardar y un rev más nuevo en el servidor, la recarga trae las solicitudes pero NO aplica
// el estado de la versión (el guardado pendiente traerá el conflicto de siempre). Eso no es «ya se sabe»: «Actualizar»
// no da el error por resuelto, y tras un retiro que entró la versión se ve en borrador (lo que hizo el servidor se sabe),
// no «No pudimos traer la solicitud».
test('con un guardado sin confirmar y otra escritura en el servidor, la recarga no aplica el estado: «Actualizar» no borra el error y, tras retirar, la versión se ve en borrador', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento sin aplicar')
  const sol = await enviarConVoboE2E(id)
  await page.goto(`/procesos/${id}?tab=resumen`)
  // Un guardado que no entra (cortes de red: la cola espera para reintentar, con lo pendiente: 1 s, 2 s, 4 s…) y,
  // entretanto, otra persona guarda.
  const guardado = await cortarAccion(page, 'guardarProcesoAction')
  guardado.cortar(5)
  await page.locator('#f-obj').fill('Lo cambié yo')
  await page.locator('#f-obj').press('Tab')
  await expect.poll(() => guardado.cortadas()).toBe(1)
  await guardarComoOtroE2E(id, { objetivo: 'Lo cambió otra persona' })
  const orden = registrarAcciones(page, ['recargarProcesoAction'])
  const recargas = () => orden.filter(x => x === '<recargarProcesoAction').length
  await pestana(page, 'Aprobación').click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  await expect.poll(recargas).toBe(1)                     // la de montarse la pestaña

  const corte = await cortarAccion(page, 'retirarAction')
  const retirar = page.getByRole('button', { name: 'Retirar de revisión' })
  await retirar.click()
  corte.cortar(1)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retirar de revisión' }).click()
  await expect(errorRetiro(page)).toHaveText(/^Sin conexión: no sabemos si As-Is v1 se retiró de revisión\./)
  await expect.poll(recargas).toBe(2)
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect.poll(recargas).toBe(3)
  await page.waitForTimeout(500)
  await expect(errorRetiro(page)).toHaveCount(1)

  await retirar.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retirar de revisión' }).click()
  await expect(brindis(page)).toHaveText('As-Is v1 se retiró de revisión: vuelve a estar en borrador.')
  const titulo = page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })
  await expect(titulo).toBeVisible()
  await expect(titulo).toBeFocused()
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  expect(await estadoSolicitudE2E(sol)).toBe('retirada')
  expect(guardado.cortadas()).toBeLessThan(5)
})

// A-M6: la confirmación del retiro es de su ronda (`confRetiro === ap.id`). Es no modal: «Actualizar» sigue a mano, y
// si trae otra ronda (otra persona retiró y volvió a enviar), la confirmación no pasa a retirar la nueva.
test('la confirmación del retiro es de su ronda: si otra persona la retiró y volvió a enviar, «Actualizar» la cierra', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Seguimiento retirar otra ronda')
  const sol = await enviarConVoboE2E(id)
  await abrirAprobacion(page, id)
  await page.getByRole('button', { name: 'Retirar de revisión' }).click()
  const confirmar = page.getByRole('alertdialog')
  await expect(confirmar).toBeVisible()
  await retirarE2E(sol)
  const nueva = await enviarConVoboE2E(id)
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(confirmar).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Retirar de revisión' })).toBeVisible()
  await expect(estadoCabecera(page)).toHaveText('En revisión')
  expect(await estadoSolicitudE2E(nueva)).toBe('revision')
})
