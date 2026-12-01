import { test, expect, type Page, type Request } from '@playwright/test'
import {
  abrirSolicitudSinRevE2E, aprobarE2E, borrarProcesoE2E, crearProcesoE2E, crearTobeE2E, enviarARevisionE2E, estadosSolicitudesE2E, idDeAccion,
  leerProcesoE2E, numerosE2E, retirarE2E,
} from './_datos'
import type { Version } from '@/lib/captura/tipos'

/* Task 4.12 · ESCENARIOS J1–J3 (versiones) y, de su «Antes de empezar», el bloqueo que llega mientras se
   edita: la recarga suelta la copia rechazada (`descartar()`), el indicador no se queda en rojo y «Crear
   As-Is v2 para editar» corre. El As-Is se pone en revisión con `aprobacion_enviar` y se aprueba con
   `aprobacion_registrar`, por el cliente de servicio. Corre en los dos proyectos; cada prueba crea su proceso. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const selector = (page: Page) => page.locator('.kz-versel__btn')
const opcion = (page: Page, nombre: RegExp | string) => page.getByRole('listbox', { name: 'Versión del proceso' }).getByRole('option', { name: nombre })
const indicador = (page: Page) => page.locator('.kz-head .kz-save__txt')
const brindis = (page: Page) => page.locator('.brindis')
const alta = (page: Page) => page.getByRole('textbox', { name: /^Agregar actividad en / })
const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const tobeDe = async () => ((await leerProcesoE2E(id!)).documento as unknown as { versiones: { tobe: Version | null } }).versiones.tobe

test('J1 y J3 · en revisión, el tablero y la ficha son de solo lectura; «Crear As-Is v2 para editar» abre la v2 en borrador', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', e => errores.push(e.message))
  id = await crearProcesoE2E('E2E · Versiones revisión')
  const solicitud = await enviarARevisionE2E(id)
  await page.goto(`/procesos/${id}?tab=actividades`)
  const aviso = page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen. Una versión nueva deberá aprobarse otra vez.')
  await expect(aviso).toBeVisible()
  // J1: sin altas ni asas, y un clic abre la ficha sin poder editarla.
  await expect(page.locator('.kz-board--lectura')).toBeVisible()
  await expect(alta(page)).toHaveCount(0)
  await expect(page.locator('.kz-grip')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '+ Nueva fase' })).toHaveCount(0)
  await page.locator('[data-clave]').first().click()
  await expect(page.getByLabel('Nombre (verbo + objeto)')).toBeDisabled()
  await expect(page.getByLabel('Responsable (rol)', { exact: true })).toBeDisabled()

  // J3: la versión siguiente, en borrador, y la solicitud abierta queda retirada.
  const antes = await numerosE2E(id)
  await page.getByRole('button', { name: 'Crear As-Is v2 para editar' }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v2')
  await expect(selector(page)).toBeFocused()                // el foco no cae al body (revisión de la 4.12)
  await expect(aviso).toBeHidden()
  await expect(page.getByLabel('Nombre (verbo + objeto)')).toBeEnabled()
  await expect(indicador(page)).toHaveText(/^Guardado/)
  expect(await numerosE2E(id)).toEqual({ asis: 2, tobe: null, rev: antes.rev + 1 })
  expect(await estadosSolicitudesE2E(id)).toEqual([{ id: solicitud, numero: 1, estado: 'retirada' }])
  await selector(page).click()
  await expect(opcion(page, /Actual · As-Is v2\s*Borrador/)).toBeVisible()
  await page.keyboard.press('Escape')
  // El editor quedó con el rev nuevo: un cambio se guarda sin conflicto.
  await pestana(page, 'Resumen').click()
  await page.getByLabel('Objetivo', { exact: true }).fill('Objetivo de la v2')
  await page.getByLabel('Objetivo', { exact: true }).press('Tab')
  await expect.poll(async () => (await leerProcesoE2E(id!)).documento.objetivo).toBe('Objetivo de la v2')
  await expect(brindis(page)).not.toContainText('Alguien más')
  expect(errores).toEqual([])
})

test('J2 · con el As-Is aprobado, «+ Crear To-Be desde el As-Is» pide confirmación y crea el To-Be v1 en borrador', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones aprobado')
  await aprobarE2E(await enviarARevisionE2E(id))
  await page.goto(`/procesos/${id}`)
  await expect(page.getByText('As-Is v1 está aprobada: nadie la edita. Una versión nueva deberá aprobarse otra vez.')).toBeVisible()
  const confirmacion = page.getByText('El To-Be empieza como copia del As-Is v1. Las mejoras se registran ahí; el As-Is no cambia.')
  // Cancelar no crea nada.
  await selector(page).click()
  await opcion(page, '+ Crear To-Be desde el As-Is').click()
  await expect(confirmacion).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirmacion).toBeHidden()
  expect((await numerosE2E(id)).tobe).toBeNull()

  const antes = await numerosE2E(id)
  await selector(page).click()
  await opcion(page, '+ Crear To-Be desde el As-Is').click()
  await page.getByRole('button', { name: 'Crear To-Be', exact: true }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Propuesto · To-Be v1')
  await expect(selector(page)).toBeFocused()
  await expect(confirmacion).toBeHidden()
  await selector(page).click()
  await expect(opcion(page, /Propuesto · To-Be v1\s*Borrador/)).toBeVisible()
  await expect(opcion(page, /Actual · As-Is v1\s*Aprobado/)).toBeVisible()
  await expect(opcion(page, '+ Crear To-Be desde el As-Is')).toHaveCount(0)
  await page.keyboard.press('Escape')
  expect(await numerosE2E(id)).toEqual({ asis: 1, tobe: 1, rev: antes.rev + 1 })
  // Lo armó el servidor con crearTobe(): cada actividad del To-Be apunta a la del As-Is de la que sale.
  const tobe = await tobeDe()
  expect(Object.values(tobe!.actividades).length).toBe(9)
  expect(Object.values(tobe!.actividades).every(a => typeof a.origenClave === 'string')).toBe(true)
  // El To-Be se edita: el tablero tiene sus altas.
  await pestana(page, 'Actividades').click()
  await expect(alta(page).first()).toBeVisible()
  await expect(page).toHaveURL(/[?&]v=tobe/)
})

test('un bloqueo mientras se edita: la recarga suelta la copia rechazada, el indicador no queda en rojo y se puede crear la v2', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones bloqueo')
  await page.goto(`/procesos/${id}?tab=fases`)
  const nombre = page.getByRole('region', { name: 'Fase 1: Preparación' }).getByRole('textbox', { name: 'Nombre de la fase' })
  await expect(nombre).toBeEnabled()
  // Otra persona lo envió a revisión sin que el rev del editor lo sepa: su guardado recibe `bloqueada`.
  await abrirSolicitudSinRevE2E(id)
  await nombre.fill('Alistamiento')
  await nombre.press('Tab')
  await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
  // La recarga dejó lo del servidor: la fase vuelve, el indicador no se queda en «No se pudo guardar».
  await expect(page.getByRole('region', { name: 'Fase 1: Preparación' }).getByRole('textbox', { name: 'Nombre de la fase' })).toHaveValue('Preparación')
  await expect(indicador(page)).toHaveText(/^Guardado/)
  // Con la hora del último guardado conocido, no un «Guardado» sin hora (revisión de la 4.12).
  await expect(indicador(page)).toHaveText(/^Guardado · /)
  await expect(page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen.', { exact: false })).toBeVisible()
  // Deshacer no tiene nada que cruzar: la historia empezó de nuevo con la copia del servidor.
  await expect(page.getByRole('button', { name: /^Deshacer/ })).toBeDisabled()
  // Y la cola ya no retiene la copia rechazada: la versión siguiente corre.
  await page.getByRole('button', { name: 'Crear As-Is v2 para editar' }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v2')
  await expect(indicador(page)).toHaveText(/^Guardado/)
  expect((await numerosE2E(id)).asis).toBe(2)
  const n = page.getByRole('region', { name: 'Fase 1: Preparación' }).getByRole('textbox', { name: 'Nombre de la fase' })
  await n.fill('Alistamiento')
  await n.press('Tab')
  await expect.poll(async () => ((await leerProcesoE2E(id!)).documento as unknown as { versiones: { asis: Version } }).versiones.asis.fases[0].nombre).toBe('Alistamiento')
})

/* Revisión de la 4.12. Important 1: el To-Be se creó pero su recarga falla. El editor no se suelta (la copia
   local no tiene el To-Be y ningún guardado entraría): reintenta con espera creciente, avisa con «Reintentar» y
   se suelta al adoptar. Y la red de seguridad: un `estructura` por un To-Be que existe en el servidor y no aquí
   se cura tomando el To-Be del servidor y conservando el As-Is y la ficha locales. */

const esRecarga = (r: Request, accion: string | null) => r.method() === 'POST' && !!accion && r.headers()['next-action'] === accion
const AVISO_RECARGA = 'El To-Be se creó, pero no pudimos traerlo del servidor. Lo seguimos intentando; mientras tanto el proceso no se puede editar.'

async function crearTobeDesdeSelector(page: Page) {
  await selector(page).click()
  await opcion(page, '+ Crear To-Be desde el As-Is').click()
  await page.getByRole('button', { name: 'Crear To-Be', exact: true }).click()
}

test('To-Be creado y recarga caída: el editor espera inerte con «Reintentar» y se suelta al adoptar', async ({ page }) => {
  const recarga = idDeAccion('recargarProcesoAction')
  test.skip(!recarga, 'sin manifiesto del build (correr contra `next start`)')
  id = await crearProcesoE2E('E2E · Versiones recarga caída')
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeEnabled()
  let caida = true
  let cortadas = 0
  await page.route('**/*', async route => {
    if (caida && esRecarga(route.request(), recarga)) { cortadas++; await route.abort('internetdisconnected') }
    else await route.fallback()
  })
  await crearTobeDesdeSelector(page)
  const aviso = page.getByText(AVISO_RECARGA)
  await expect(aviso).toBeVisible()
  expect((await numerosE2E(id)).tobe).toBe(1)              // la acción entró
  await expect(page.locator('.contenido')).toHaveAttribute('inert', '')
  await expect.poll(() => cortadas, { timeout: 10_000 }).toBeGreaterThanOrEqual(2)   // reintenta solo
  await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v1')
  caida = false
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(selector(page)).toHaveAccessibleName('Versión: Propuesto · To-Be v1')
  await expect(aviso).toBeHidden()
  await expect(page.locator('.contenido')).not.toHaveAttribute('inert', '')
  // Ya con el To-Be: un cambio se guarda (sin `estructura`).
  await pestana(page, 'Resumen').click()
  await page.getByLabel('Objetivo', { exact: true }).fill('Objetivo con To-Be')
  await page.getByLabel('Objetivo', { exact: true }).press('Tab')
  await expect.poll(async () => (await leerProcesoE2E(id!)).documento.objetivo).toBe('Objetivo con To-Be')
  await expect(indicador(page)).toHaveText(/^Guardado/)
})

/* Task 4.13 (de la revisión de la 4.12): solo un corte de red se reintenta. Una respuesta del servidor que no es ok
   (aquí, `no_existe`: el proceso se borró entre crear el To-Be y traerlo) no mejora reintentando: se para, dice el
   error y ofrece recargar la página. Y el foco: el contenido queda `inert`, así que va al botón del aviso. */
const AVISO_TOBE_PERDIDO = 'El proceso no existe. El To-Be se creó, pero no pudimos traerlo: recarga la página para seguir.'

for (const cortes of [0, 1]) {
  test(`To-Be creado y la recarga responde un error (no de red)${cortes ? ' tras un corte' : ''}: no reintenta, lo dice y ofrece recargar la página`, async ({ page }) => {
    const recarga = idDeAccion('recargarProcesoAction')
    test.skip(!recarga, 'sin manifiesto del build (correr contra `next start`)')
    id = await crearProcesoE2E('E2E · Versiones recarga con error ' + cortes)
    await page.goto(`/procesos/${id}`)
    await expect(page.getByLabel('Objetivo', { exact: true })).toBeEnabled()
    let recargas = 0
    const borrado = id
    await page.route('**/*', async route => {
      if (!esRecarga(route.request(), recarga)) return route.fallback()
      // Las primeras `cortes` se cortan (se reintenta). Después el proceso desaparece antes de que llegue la recarga:
      // el servidor responde `{ ok: false, error }`.
      if (++recargas <= cortes) return route.abort('internetdisconnected')
      if (recargas === cortes + 1) await borrarProcesoE2E(borrado)
      await route.fallback()
    })
    await crearTobeDesdeSelector(page)
    const aviso = page.getByText(AVISO_TOBE_PERDIDO)
    await expect(aviso).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(AVISO_RECARGA)).toHaveCount(0)
    const recargar = page.getByRole('button', { name: 'Recargar la página' })
    await expect(recargar).toBeFocused()
    await expect(page.locator('.contenido')).toHaveAttribute('inert', '')
    // Sin más reintentos: pasada la espera de los siguientes (2 s y 4 s), la cuenta no sube.
    await page.waitForTimeout(4500)
    expect(recargas).toBe(cortes + 1)
    await expect(aviso).toBeVisible()
    await recargar.click()
    await expect(page.getByText('This page could not be found.')).toBeVisible()
    id = null
  })
}

/* Fix round 1 de la 4.13: un error lanzado que no es un corte de red (un 500 de la acción, un 502/504 del proxy) no es
   una respuesta del servidor que diga qué pasó: se sigue reintentando, como con un corte. Antes soltaba el editor sin
   el To-Be. Solo un `{ ok: false, error }` para. */
for (const [cual, primera] of [['la segunda', 'corte'], ['la primera', '500']] as const) {
  test(`To-Be creado y ${cual} recarga responde 500: sigue inerte, reintenta y adopta`, async ({ page }) => {
    const recarga = idDeAccion('recargarProcesoAction')
    test.skip(!recarga, 'sin manifiesto del build (correr contra `next start`)')
    id = await crearProcesoE2E('E2E · Versiones recarga 500 ' + primera)
    await page.goto(`/procesos/${id}`)
    await expect(page.getByLabel('Objetivo', { exact: true })).toBeEnabled()
    let recargas = 0
    let soltar!: () => void
    const suelta = new Promise<void>(r => { soltar = r })
    await page.route('**/*', async route => {
      if (!esRecarga(route.request(), recarga)) return route.fallback()
      const n = ++recargas
      if (primera === 'corte' && n === 1) return route.abort('internetdisconnected')
      if ((primera === 'corte' && n === 2) || (primera === '500' && n === 1)) return route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
      // La siguiente se retiene: mientras tanto el editor sigue esperando, inerte y con el aviso.
      await suelta
      await route.fallback()
    })
    await crearTobeDesdeSelector(page)
    const aviso = page.getByText(AVISO_RECARGA)
    await expect(aviso).toBeVisible()
    const tras500 = primera === 'corte' ? 3 : 2
    await expect.poll(() => recargas, { timeout: 15_000 }).toBe(tras500)
    await expect(aviso).toBeVisible()
    await expect(page.locator('.contenido')).toHaveAttribute('inert', '')
    await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v1')
    soltar()
    await expect(selector(page)).toHaveAccessibleName('Versión: Propuesto · To-Be v1')
    await expect(aviso).toBeHidden()
    await expect(page.locator('.contenido')).not.toHaveAttribute('inert', '')
  })
}

test('To-Be creado y recarga caída: el foco va a «Reintentar», y pulsarlo con una recarga en vuelo lo dice', async ({ page }) => {
  const recarga = idDeAccion('recargarProcesoAction')
  test.skip(!recarga, 'sin manifiesto del build (correr contra `next start`)')
  id = await crearProcesoE2E('E2E · Versiones recarga foco')
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeEnabled()
  let recargas = 0
  let soltar!: () => void
  const suelta = new Promise<void>(r => { soltar = r })
  await page.route('**/*', async route => {
    if (!esRecarga(route.request(), recarga)) return route.fallback()
    // La primera se corta; la segunda se queda en vuelo hasta soltarla.
    if (++recargas === 1) return route.abort('internetdisconnected')
    await suelta
    await route.fallback()
  })
  await crearTobeDesdeSelector(page)
  await expect(page.getByText(AVISO_RECARGA)).toBeVisible()
  const reintentar = page.getByRole('button', { name: 'Reintentar' })
  await expect(reintentar).toBeFocused()
  // El primer reintento sale solo (1 s) y queda en vuelo: pulsar no hace nada nuevo, pero lo dice.
  await expect.poll(() => recargas, { timeout: 5_000 }).toBe(2)
  await expect(reintentar).toHaveAttribute('aria-disabled', 'true')
  await expect(reintentar).toBeFocused()
  await reintentar.click({ force: true })
  await expect(brindis(page)).toHaveText('Ya lo estamos intentando: espera un momento.')
  expect(recargas).toBe(2)
  soltar()
  await expect(selector(page)).toHaveAccessibleName('Versión: Propuesto · To-Be v1')
  await expect(page.getByText(AVISO_RECARGA)).toBeHidden()
})

test('To-Be creado y recarga caída un rato: al volver la conexión se adopta solo', async ({ page }) => {
  const recarga = idDeAccion('recargarProcesoAction')
  test.skip(!recarga, 'sin manifiesto del build (correr contra `next start`)')
  id = await crearProcesoE2E('E2E · Versiones recarga vuelve')
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeEnabled()
  let cortadas = 0
  await page.route('**/*', async route => {
    if (cortadas < 2 && esRecarga(route.request(), recarga)) { cortadas++; await route.abort('internetdisconnected') }
    else await route.fallback()
  })
  await crearTobeDesdeSelector(page)
  await expect(page.getByText(AVISO_RECARGA)).toBeVisible()
  await expect(selector(page)).toHaveAccessibleName('Versión: Propuesto · To-Be v1', { timeout: 15_000 })
  await expect(page.getByText(AVISO_RECARGA)).toBeHidden()
  expect(cortadas).toBe(2)
})

test('red de seguridad: un guardado rechazado por un To-Be que solo existe en el servidor se cura y se guarda', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones estructura')
  await page.goto(`/procesos/${id}`)
  const objetivo = page.getByLabel('Objetivo', { exact: true })
  await expect(objetivo).toBeEnabled()
  await crearTobeE2E(id)                                    // el To-Be aparece en el servidor, sin subir el rev
  await objetivo.fill('Objetivo que no se pierde')
  await objetivo.press('Tab')
  await expect(brindis(page)).toContainText('El proceso ya tiene To-Be: lo trajimos del servidor y tus cambios se conservan.')
  await expect.poll(async () => (await leerProcesoE2E(id!)).documento.objetivo).toBe('Objetivo que no se pierde')
  await expect(indicador(page)).toHaveText(/^Guardado/)
  await expect(objetivo).toHaveValue('Objetivo que no se pierde')
  await selector(page).click()
  await expect(opcion(page, /Propuesto · To-Be v1\s*Borrador/)).toBeVisible()
  await page.keyboard.press('Escape')
})

test('ya_existe: el aviso propio no se pisa y el To-Be del servidor entra sin perder lo local', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones ya existe')
  await page.goto(`/procesos/${id}`)
  await expect(page.getByLabel('Objetivo', { exact: true })).toBeEnabled()
  await crearTobeE2E(id)
  await crearTobeDesdeSelector(page)
  // Primero, que la recarga terminó (el To-Be ya está en el selector); después, que su aviso no pisó el propio.
  await selector(page).click()
  await expect(opcion(page, /Propuesto · To-Be v1\s*Borrador/)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(brindis(page)).toHaveText('El To-Be ya existe: ves el más reciente.')
})

test('estado: si la solicitud se retiró sin subir el rev, «Crear As-Is v2» lo dice y la pantalla pasa a borrador', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Versiones retirada')
  const solicitud = await enviarARevisionE2E(id)
  await page.goto(`/procesos/${id}`)
  const aviso = page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen.', { exact: false })
  await expect(aviso).toBeVisible()
  await retirarE2E(solicitud)
  await page.getByRole('button', { name: 'Crear As-Is v2 para editar' }).click()
  await expect(brindis(page)).toContainText('No se creó el As-Is v2: la versión ya no está en revisión ni aprobada. Ves su estado actual.')
  await expect(aviso).toBeHidden()
  await expect(selector(page)).toHaveAccessibleName('Versión: Actual · As-Is v1')
  await selector(page).click()
  await expect(opcion(page, /Actual · As-Is v1\s*Borrador/)).toBeVisible()
  await page.keyboard.press('Escape')
  expect((await numerosE2E(id)).asis).toBe(1)
})
