import { test, expect, type Locator, type Page } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, borrarProcesosPorNombreE2E, escribirDocumentoE2E, leerProcesoE2E } from './_datos'
import { secuencia } from '@/lib/captura/modelo'
import { revisarDecision } from '@/lib/captura/secuencia'
import type { Version } from '@/lib/captura/tipos'

/* Task 4.9 · Actividades · 1 Listar y agrupar (ESCENARIOS A3, D1, D3 y E1–E9), el foco del `Modal` (de la 4.7b:
   «Pegar lista» es la primera pantalla que lo usa) y los topes del documento (spec §5.3) en el tablero.
   «2 · Caracterizar» es de la 4.10 (e2e/ficha.spec.ts): aquí solo se comprueba que la tarjeta abre esa subvista con la
   ficha de la actividad marcada. Corre en los dos proyectos. Cada prueba crea su propio proceso. */

let id: string | null = null
/** El del proceso que A3 crea desde la lista: si falla antes de leer el id de la URL, se borra por nombre. */
let nombreNuevo: string | null = null
test.afterEach(async () => {
  if (id) await borrarProcesoE2E(id)
  else if (nombreNuevo) await borrarProcesosPorNombreE2E(nombreNuevo)
  id = null; nombreNuevo = null
})

type Doc = { versiones: { asis: Version } }
const asis = async (): Promise<Version> => ((await leerProcesoE2E(id!)).documento as unknown as Doc).versiones.asis

const columna = (page: Page, fase: string) => page.locator(`[data-fase="${fase}"]`)
const tarjetas = (page: Page, fase: string) => columna(page, fase).locator('[data-clave]')
/** «ACT-06: Clasificar diferencias, fase Cuadre», en orden, de cada tarjeta de la columna. */
const rotulos = (page: Page, fase: string) => tarjetas(page, fase).evaluateAll(els => els.map(e => e.getAttribute('aria-label')))
const tarjeta = (page: Page, clave: string) => page.locator(`[data-clave="${clave}"]`)
const alta = (page: Page, nombreFase: string) => page.getByRole('textbox', { name: 'Agregar actividad en ' + nombreFase })
const brindis = (page: Page) => page.locator('.brindis')
const pestana = (page: Page) => page.getByRole('tab', { name: /^Actividades/ })
const paso = (page: Page, t: string) => page.getByRole('group', { name: 'Pasos para capturar las actividades' }).getByRole('button', { name: new RegExp(t) })

async function abrirListar(page: Page) {
  await page.goto(`/procesos/${id}`)
  await pestana(page).click()
  await expect(page.locator('.kz-board--compacto')).toBeVisible()
}

/** Pega `texto` en el campo con el foco, como lo haría Ctrl+V (Playwright no tiene portapapeles propio). */
async function pegar(campo: Locator, texto: string) {
  await campo.focus()
  await campo.evaluate((el, t) => {
    const dt = new DataTransfer()
    dt.setData('text/plain', t)
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
  }, texto)
}

test('A3 · un proceso vacío explica cómo empezar; tres fases con Enter y seis actividades de ACT-01 a ACT-06', async ({ page }) => {
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const nuevo = page.getByRole('dialog')
  nombreNuevo = `E2E · Listar vacío ${Date.now()}`
  await nuevo.getByLabel('Nombre del proceso').fill(nombreNuevo)
  await nuevo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  await nuevo.getByRole('button', { name: 'Crear proceso' }).click()
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)
  id = /\/procesos\/([0-9a-f-]{36})/.exec(page.url())![1]

  await pestana(page).click()
  await expect(page.getByText('¿Ya conoces las etapas del proceso? Créalas con «+ Nueva fase». Si todavía no, escribe todo en «Sin fase» y agrúpalo después.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Caracterizar una por una →' })).toBeDisabled()

  await page.getByRole('button', { name: '+ Nueva fase' }).click()
  const nombre = page.getByRole('textbox', { name: 'Nombre de la nueva fase' })
  for (const f of ['Recepción', 'Validación', 'Pago']) { await nombre.fill(f); await nombre.press('Enter') }
  await nombre.press('Escape')
  await expect(page.getByRole('region', { name: /^Fase \d|^Actividades sin fase$/ })).toHaveCount(4)
  expect(await page.locator('.kz-board > :is(.kz-phase, .kz-phase-nueva)').evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? e.textContent)))
    .toEqual(['Fase 1: Recepción', 'Fase 2: Validación', 'Fase 3: Pago', '+ Nueva fase', 'Actividades sin fase'])
  await expect(page.getByText('Escribe en «+ Agregar actividad» de cada fase y pulsa Enter: el cursor queda listo para la siguiente. Si pegas una lista, se crea una actividad por línea.')).toBeVisible()

  const nombres: Record<string, string[]> = { Recepción: ['Recibir factura', 'Radicar factura'], Validación: ['Validar soportes', 'Aprobar pago'], Pago: ['Programar pago', 'Pagar'] }
  for (const [f, acts] of Object.entries(nombres)) {
    for (const a of acts) { await alta(page, f).fill(a); await alta(page, f).press('Enter') }
  }
  const codigos = await page.locator('.kz-board [data-clave]').evaluateAll(els => els.map(e => e.getAttribute('aria-label')!.split(':')[0]))
  expect(codigos).toEqual(['ACT-01', 'ACT-02', 'ACT-03', 'ACT-04', 'ACT-05', 'ACT-06'])
  await expect(page.locator('[data-fase="__sin"] [data-clave]')).toHaveCount(0)
  await expect.poll(async () => (await asis()).fases.map(f => f.nombre + ':' + f.actividades.length)).toEqual(['Recepción:2', 'Validación:2', 'Pago:2'])
})

test.describe('en la semilla', () => {
  test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Listar ${info.project.name} ${Date.now()}`) })

  test('E1 · abre en «1 · Listar y agrupar», con la cuenta de cada paso', async ({ page }) => {
    await abrirListar(page)
    await expect(paso(page, 'Listar y agrupar')).toHaveAttribute('aria-pressed', 'true')
    await expect(paso(page, 'Listar y agrupar')).toContainText('9 actividades')
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'false')
    await expect(paso(page, 'Caracterizar')).toContainText(/\d+ % de los datos/)
    await expect(page.getByRole('button', { name: 'Tabla' })).toHaveAttribute('aria-pressed', 'false')
    await expect(page.getByText('Primero todas, sin detalle: escribe cada actividad en su fase y ordénalas arrastrando.', { exact: false })).toBeVisible()
    await expect(page.getByText('Clic en un nombre para corregirlo · clic en el resto de la tarjeta o «Ficha» para caracterizarla · con el teclado: Enter abre, F2 corrige, Suprimir elimina, Alt+flechas mueve.')).toBeVisible()
    expect(await rotulos(page, 'f_cierre')).toEqual([
      'ACT-06: Revisar y aprobar la conciliación, fase Cierre', 'ACT-07: Enviar informe de conciliación al cliente, fase Cierre', 'ACT-08: Archivar la conciliación, fase Cierre'])
    expect(await rotulos(page, '__sin')).toEqual(['Sin número: Confirmar saldos con tesorería, sin fase'])
  })

  test('E2 · un alta en Cuadre queda al final como ACT-06, Cierre se renumera y el cursor sigue en «+ Agregar actividad»', async ({ page }) => {
    await abrirListar(page)
    await alta(page, 'Cuadre').click()
    await page.keyboard.type('Clasificar diferencias')
    await page.keyboard.press('Enter')
    await expect.poll(() => rotulos(page, 'f_cuadre')).toContain('ACT-06: Clasificar diferencias, fase Cuadre')
    expect((await rotulos(page, 'f_cuadre')).at(-1)).toBe('ACT-06: Clasificar diferencias, fase Cuadre')
    expect((await rotulos(page, 'f_cierre'))[0]).toBe('ACT-07: Revisar y aprobar la conciliación, fase Cierre')
    await expect(alta(page, 'Cuadre')).toBeFocused()
    await expect(alta(page, 'Cuadre')).toHaveValue('')
    await expect.poll(async () => { const m = await asis(); return m.fases[1].actividades.map(k => m.actividades[k].nombre).at(-1) }).toBe('Clasificar diferencias')
  })

  test('E3 · pegar tres líneas en «Sin fase» crea tres actividades, sin viñetas ni numeración', async ({ page }) => {
    await abrirListar(page)
    await pegar(alta(page, 'Sin fase'), '- Pedir soporte al cliente\n2. Notificar a tesorería\n• Archivar soportes')
    await expect.poll(() => rotulos(page, '__sin')).toEqual([
      'Sin número: Confirmar saldos con tesorería, sin fase', 'Sin número: Pedir soporte al cliente, sin fase',
      'Sin número: Notificar a tesorería, sin fase', 'Sin número: Archivar soportes, sin fase'])
    await expect.poll(async () => (await asis()).sinFase.length).toBe(4)
  })

  test('E4 · un clic en el nombre lo corrige ahí mismo, y F2 hace lo mismo desde el teclado', async ({ page }) => {
    await abrirListar(page)
    await tarjeta(page, 'a_cargar').locator('.kz-card__name').click()
    const campo = page.getByRole('textbox', { name: 'Nombre de la actividad' })
    await expect(campo).toBeFocused()
    await campo.fill('Cargar extracto en Siigo')
    await campo.press('Enter')
    await expect(tarjeta(page, 'a_cargar').locator('.kz-card__name')).toHaveText('Cargar extracto en Siigo')
    await expect(tarjeta(page, 'a_cargar')).toBeFocused()

    await tarjeta(page, 'a_descargar').focus()
    await page.keyboard.press('F2')
    await expect(campo).toBeFocused()
    await campo.fill('Descargar extracto del portal')
    await campo.press('Enter')
    await expect(tarjeta(page, 'a_descargar').locator('.kz-card__name')).toHaveText('Descargar extracto del portal')
    await expect.poll(async () => { const m = await asis(); return [m.actividades.a_cargar.nombre, m.actividades.a_descargar.nombre] })
      .toEqual(['Cargar extracto en Siigo', 'Descargar extracto del portal'])
  })

  test('E5 · «+ Nueva fase» crea la fase 4 antes de «Sin fase»', async ({ page }) => {
    await abrirListar(page)
    await page.getByRole('button', { name: '+ Nueva fase' }).click()
    await page.getByRole('textbox', { name: 'Nombre de la nueva fase' }).fill('Seguimiento')
    await page.getByRole('textbox', { name: 'Nombre de la nueva fase' }).press('Enter')
    await expect(page.getByRole('region', { name: 'Fase 4: Seguimiento' })).toBeVisible()
    const orden = await page.locator('.kz-board [data-fase]').evaluateAll(els => els.map(e => e.getAttribute('aria-label')))
    expect(orden).toEqual(['Fase 1: Preparación', 'Fase 2: Cuadre', 'Fase 3: Cierre', 'Fase 4: Seguimiento', 'Actividades sin fase'])
    await expect.poll(async () => (await asis()).fases.map(f => f.nombre)).toEqual(['Preparación', 'Cuadre', 'Cierre', 'Seguimiento'])
  })

  test('E6 · arrastrar de «Sin fase» a una fase le da número', async ({ page }) => {
    await abrirListar(page)
    // «Sin fase» a la derecha y el final de Cierre a la izquierda: a 400 px no caben enteras, así que el tablero
    // se desplaza hasta que el borde derecho de Cierre quede a 110 px del izquierdo del tablero.
    const tablero = page.locator('.kz-board')
    const cierreCartas = columna(page, 'f_cierre').locator('.kz-phase__cards')
    await tablero.evaluate(b => { b.scrollLeft = b.scrollWidth })
    const cajaTablero = (await tablero.boundingBox())!
    let cierre = (await cierreCartas.boundingBox())!
    const falta = cajaTablero.x + 110 - (cierre.x + cierre.width)
    if (falta > 0) { await tablero.evaluate((b, d) => { b.scrollLeft -= d }, falta); cierre = (await cierreCartas.boundingBox())! }
    const origen = (await tarjeta(page, 'a_tesoreria').boundingBox())!
    // Dentro de lo visible, y el destino lejos del borde izquierdo (a menos de 48 px el tablero se desplaza solo;
    // cerca del derecho, el primer movimiento lo desplaza 16 px, y por eso el margen).
    const x0 = Math.min(origen.x + 20, cajaTablero.x + cajaTablero.width - 20)
    const y0 = origen.y + origen.height / 2
    const x1 = Math.max(cierre.x + 20, cajaTablero.x + 60)
    expect(x0).toBeGreaterThan(origen.x)
    expect(x1).toBeLessThan(cierre.x + cierre.width - 30)
    await page.mouse.move(x0, y0)
    await page.mouse.down()
    await page.mouse.move(x0 - 10, y0)
    await page.mouse.move(x1, cierre.y + cierre.height - 4, { steps: 4 })
    await page.mouse.up()
    await expect.poll(() => rotulos(page, 'f_cierre')).toContain('ACT-09: Confirmar saldos con tesorería, fase Cierre')
    await expect(tarjetas(page, '__sin')).toHaveCount(0)
    await expect.poll(async () => { const m = await asis(); return [m.fases[2].actividades.at(-1), m.sinFase.length] }).toEqual(['a_tesoreria', 0])
  })

  test('E7 · Suprimir elimina la tarjeta con foco, lo dice, y Ctrl+Z la recupera', async ({ page }) => {
    await abrirListar(page)
    const antes = await asis()
    await tarjeta(page, 'a_investigar').focus()
    await page.keyboard.press('Delete')
    await expect(tarjeta(page, 'a_investigar')).toHaveCount(0)
    await expect(brindis(page)).toHaveText('Eliminada «Investigar diferencias»; 2 decisiones pasan a Revisar. Ctrl+Z la recupera.')
    // El foco pasa a la vecina: el teclado sigue en el tablero.
    await expect(tarjeta(page, 'a_registrar')).toBeFocused()
    await expect.poll(async () => 'a_investigar' in (await asis()).actividades).toBe(false)
    await page.keyboard.press('Control+z')
    await expect(tarjeta(page, 'a_investigar')).toHaveCount(1)
    expect(await rotulos(page, 'f_cuadre')).toEqual([
      'ACT-03: Ejecutar cuadre automático, fase Cuadre', 'ACT-04: Investigar diferencias, fase Cuadre', 'ACT-05: Registrar partidas conciliatorias, fase Cuadre'])
    // Lo guardado tras deshacer es exactamente lo de antes: la actividad, su sitio y las decisiones.
    await expect.poll(asis).toEqual(antes)
  })

  test('E8 · Alt+← pasa «Revisar y aprobar» a Cuadre; su decisión queda por revisar y la pestaña avisa con «!»', async ({ page }) => {
    await abrirListar(page)
    await expect(pestana(page).locator('.tab__alerta')).toHaveCount(0)
    await tarjeta(page, 'a_revisar').focus()
    await page.keyboard.press('Alt+ArrowLeft')
    await expect(tarjeta(page, 'a_revisar')).toHaveAttribute('aria-label', 'ACT-03: Revisar y aprobar la conciliación, fase Cuadre')
    await expect(tarjeta(page, 'a_revisar')).toBeFocused()
    await expect(pestana(page)).toHaveAccessibleName(/\(hay algo por revisar\)$/)
    // La decisión que sale de ella no se borra: queda con un motivo para revisar (la ficha la pinta en la 4.10).
    await expect.poll(async () => {
      const m = await asis()
      const d = m.decisiones.find(x => x.clave === 'd_aprueba')
      return d ? revisarDecision(d, secuencia(m)).map(x => x.tipo) : null
    }).toContain('origen-cambio-fase')
    expect((await asis()).decisiones).toHaveLength(2)
  })

  test('E9 · un clic en el resto de la tarjeta abre «2 · Caracterizar» con esa actividad marcada', async ({ page }) => {
    await abrirListar(page)
    // El número de la tarjeta: es «el resto de la tarjeta» (ni el nombre, que lo corrige, ni un botón).
    await tarjeta(page, 'a_registrar').locator('.kz-card__id').click()
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'true')
    await expect(page).toHaveURL(/[?&]sub=caracterizar/)
    // La ficha de esa actividad, marcada en la lista de la izquierda (a 400 px no se ve: lo dice el selector «Actividad»).
    await expect(page.locator('.ficha__t')).toHaveText('Registrar partidas conciliatorias')
    await expect(page.locator('.ficha__cod')).toHaveText('ACT-05')
    await expect(page.locator('#ficha-ir')).toHaveValue('a_registrar')
    const marcada = page.getByRole('navigation', { name: 'Actividades por caracterizar' }).locator('.lf__i[aria-current="true"] .lf__nom')
    // Hasta 860 px la lista no se pinta (captura.css).
    if ((page.viewportSize()?.width ?? 1280) > 860) await expect(marcada).toHaveText('Registrar partidas conciliatorias')
    // De vuelta en Listar, la tarjeta sigue marcada.
    await paso(page, 'Listar y agrupar').click()
    await expect(tarjeta(page, 'a_registrar')).toHaveAttribute('aria-current', 'true')
    await expect(tarjeta(page, 'a_registrar')).toHaveClass(/kz-card--sel/)
    // «Caracterizar una por una →» abre la marcada; «Tabla» se alterna con Listar.
    await page.getByRole('button', { name: 'Caracterizar una por una →' }).click()
    await expect(page.locator('.ficha__t')).toHaveText('Registrar partidas conciliatorias')
    await page.getByRole('button', { name: 'Tabla' }).click()
    await expect(page.getByRole('button', { name: 'Tabla' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Tabla' }).click()
    await expect(paso(page, 'Listar y agrupar')).toHaveAttribute('aria-pressed', 'true')
  })

  test('D1 · «Objetivo y criterios» en el tablero abre Fases con el foco en el objetivo de esa fase', async ({ page }) => {
    await abrirListar(page)
    await columna(page, 'f_cuadre').getByRole('button', { name: /^Objetivo y criterios/ }).click()
    await expect(page.getByRole('tab', { name: /^Fases/ })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#fo-f_cuadre')).toBeFocused()
  })

  test('D3 · al volver a Actividades sigue abierta la subvista que se estaba usando', async ({ page }) => {
    await abrirListar(page)
    await paso(page, 'Caracterizar').click()
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('tab', { name: /^Fases/ }).click()
    await expect(page.getByRole('tab', { name: /^Fases/ })).toHaveAttribute('aria-selected', 'true')
    await pestana(page).click()
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'true')
    // Y por «Objetivo y criterios» (que va a Fases con `ir('fases', null, …)`) también.
    await paso(page, 'Listar y agrupar').click()
    await columna(page, 'f_prep').getByRole('button', { name: /^Objetivo y criterios/ }).click()
    await expect(page.locator('#fo-f_prep')).toBeFocused()
    await pestana(page).click()
    await expect(paso(page, 'Listar y agrupar')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.kz-board--compacto')).toBeVisible()
  })

  test('«Pegar lista»: el foco va a la lista, Esc, «Cerrar» y «Cancelar» lo devuelven, y agrega una por línea', async ({ page }) => {
    await abrirListar(page)
    const abrir = page.getByRole('button', { name: 'Pegar lista' })
    const dialogo = page.getByRole('dialog', { name: 'Pegar una lista de actividades' })
    const lista = dialogo.locator('#pegar-lista')

    await abrir.click()
    await expect(dialogo).toBeVisible()
    await expect(lista).toBeFocused()
    await expect(dialogo.getByText('Una actividad por línea. Se quitan viñetas y numeración.')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialogo).toHaveCount(0)
    await expect(abrir).toBeFocused()

    await abrir.click()
    await expect(lista).toBeFocused()
    await dialogo.getByRole('button', { name: 'Cerrar' }).click()
    await expect(dialogo).toHaveCount(0)
    await expect(abrir).toBeFocused()

    await abrir.click()
    await dialogo.getByRole('button', { name: 'Cancelar' }).click()
    await expect(dialogo).toHaveCount(0)
    await expect(abrir).toBeFocused()

    await abrir.click()
    await expect(dialogo.getByRole('button', { name: /^Agregar\s+actividades$/ })).toBeDisabled()
    await expect(dialogo.getByLabel('Agregar a')).toHaveValue('__sin')
    await expect(dialogo.getByLabel('Agregar a').locator('option')).toHaveText(['Sin fase', 'Preparación (al final)', 'Cuadre (al final)', 'Cierre (al final)'])
    await lista.fill('1. Pedir soporte al cliente\n\n- Notificar a tesorería\n* Archivar soportes\n')
    await dialogo.getByLabel('Agregar a').selectOption({ label: 'Cuadre (al final)' })
    await dialogo.getByRole('button', { name: 'Agregar 3 actividades' }).click()
    await expect(dialogo).toHaveCount(0)
    await expect(abrir).toBeFocused()
    await expect.poll(async () => (await rotulos(page, 'f_cuadre')).slice(3)).toEqual([
      'ACT-06: Pedir soporte al cliente, fase Cuadre', 'ACT-07: Notificar a tesorería, fase Cuadre', 'ACT-08: Archivar soportes, fase Cuadre'])
    await expect.poll(async () => (await asis()).fases[1].actividades.length).toBe(6)
    await page.getByRole('button', { name: 'Historial' }).click()
    await expect(page.getByRole('dialog', { name: 'Historial de cambios' }).getByRole('listitem').first()).toContainText('Agregó 3 actividades')
  })
})

/* Topes del documento (spec §5.3), en el tablero y en «Pegar lista». */
test.describe('topes', () => {
  /** Un campo en el tope: se puede enfocar (no pierde el foco al llenarse) pero no escribir, y dice por qué. */
  async function apagado(campo: Locator, porque: string) {
    await expect(campo).toHaveAttribute('aria-disabled', 'true')
    await expect(campo).toHaveAttribute('readonly', '')
    await expect(campo).toHaveAttribute('title', porque)
    await expect(campo).toHaveAccessibleDescription(porque)
    await expect(campo).toHaveAttribute('aria-describedby', /.+/)
  }
  /** La semilla con `n` actividades en total (las de más, en «Sin fase») o `fases` fases. */
  async function semillaCon({ actividades, fases }: { actividades?: number; fases?: number }) {
    const d = (await leerProcesoE2E(id!)).documento as unknown as Doc
    const m = d.versiones.asis
    const base = m.actividades.a_tesoreria
    for (let i = Object.keys(m.actividades).length; i < (actividades ?? 0); i++) {
      const clave = 'x' + i
      m.actividades[clave] = { ...base, clave, nombre: 'Relleno ' + i }
      m.sinFase.push(clave)
    }
    for (let i = m.fases.length; i < (fases ?? 0); i++) {
      m.fases.push({ id: 'fx' + i, nombre: 'F' + i, objetivo: null, entrada: null, entregables: [], salida: null, actividades: [] })
    }
    await escribirDocumentoE2E(id!, d)
  }
  test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Listar topes ${info.project.name} ${Date.now()}`) })

  test('maxLength en cada texto del tablero y de «Pegar lista»', async ({ page }) => {
    await abrirListar(page)
    await expect(alta(page, 'Cuadre')).toHaveAttribute('maxlength', '50000')
    await page.getByRole('button', { name: '+ Nueva fase' }).click()
    await expect(page.getByRole('textbox', { name: 'Nombre de la nueva fase' })).toHaveAttribute('maxlength', '50000')
    await page.getByRole('textbox', { name: 'Nombre de la nueva fase' }).press('Escape')
    await tarjeta(page, 'a_cargar').focus()
    await page.keyboard.press('F2')
    await expect(page.getByRole('textbox', { name: 'Nombre de la actividad' })).toHaveAttribute('maxlength', '50000')
    await page.keyboard.press('Escape')
    await columna(page, 'f_cuadre').locator('.kz-phase__nom').click()
    await expect(page.getByRole('textbox', { name: 'Nombre de la fase' })).toHaveAttribute('maxlength', '50000')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: 'Pegar lista' }).click()
    await expect(page.locator('#pegar-lista')).toHaveAttribute('maxlength', '50000')
  })

  test('con 285 actividades, «+ Agregar actividad» y el «Agregar» de «Pegar lista» se apagan y dicen por qué', async ({ page }) => {
    await semillaCon({ actividades: 285 })
    await abrirListar(page)
    for (const f of ['Preparación', 'Cuadre', 'Cierre', 'Sin fase']) await apagado(alta(page, f), 'Hasta 285 actividades')
    await page.getByRole('button', { name: 'Pegar lista' }).click()
    await page.locator('#pegar-lista').fill('Una más')
    const agregar = page.getByRole('dialog').getByRole('button', { name: 'Agregar 1 actividades' })
    await expect(agregar).toBeDisabled()
    await expect(agregar).toHaveAttribute('title', 'Hasta 285 actividades')
    await expect(agregar).toHaveAccessibleDescription('Hasta 285 actividades')
    await expect(agregar).not.toHaveAttribute('disabled')
  })

  test('con 283 actividades, pegar tres en el tablero agrega las dos que caben y lo dice', async ({ page }) => {
    await semillaCon({ actividades: 283 })
    await abrirListar(page)
    await pegar(alta(page, 'Cuadre'), 'Uno\nDos\nTres')
    await expect(brindis(page)).toHaveText('«Actividades» admite hasta 285: se agregaron las primeras.')
    await expect.poll(async () => { const m = await asis(); return m.fases[1].actividades.slice(3).map(k => m.actividades[k].nombre) }).toEqual(['Uno', 'Dos'])
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(285)
    await apagado(alta(page, 'Cuadre'), 'Hasta 285 actividades')
  })

  test('con 284 actividades, el alta que llena el tope deja el foco en el campo, que no agrega más y dice por qué', async ({ page }) => {
    await semillaCon({ actividades: 284 })
    await abrirListar(page)
    await alta(page, 'Cuadre').fill('La última')
    await alta(page, 'Cuadre').press('Enter')
    await expect.poll(() => rotulos(page, 'f_cuadre')).toContain('ACT-06: La última, fase Cuadre')
    await expect(alta(page, 'Cuadre')).toBeFocused()
    await apagado(alta(page, 'Cuadre'), 'Hasta 285 actividades')
    // Ni escribir ni pegar agregan nada.
    await page.keyboard.type('Otra')
    await expect(alta(page, 'Cuadre')).toHaveValue('')
    await pegar(alta(page, 'Cuadre'), 'Una\nDos')
    await page.keyboard.press('Enter')
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(285)
    expect(await tarjetas(page, 'f_cuadre').count()).toBe(4)
  })

  test('con 284 actividades, «Pegar lista» agrega la que cabe y lo dice', async ({ page }) => {
    await semillaCon({ actividades: 284 })
    await abrirListar(page)
    await page.getByRole('button', { name: 'Pegar lista' }).click()
    await page.locator('#pegar-lista').fill('Uno\nDos\nTres')
    await page.getByRole('dialog').getByRole('button', { name: 'Agregar 3 actividades' }).click()
    await expect(brindis(page)).toHaveText('«Actividades» admite hasta 285: se agregaron las primeras.')
    await expect.poll(async () => { const m = await asis(); return m.sinFase.slice(-1).map(k => m.actividades[k].nombre) }).toEqual(['Uno'])
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(285)
  })

  test('con 1000 fases, «+ Nueva fase» se apaga en el tablero y dice por qué', async ({ page }) => {
    await semillaCon({ fases: 1000 })
    await abrirListar(page)
    const nueva = page.getByRole('button', { name: '+ Nueva fase' })
    await expect(nueva).toBeDisabled()
    await expect(nueva).toHaveAttribute('title', 'Hasta 1000 fases')
    // Task 4.13: se puede enfocar y lo dice al lector; pulsarlo no abre el campo.
    await expect(nueva).toHaveAccessibleDescription('Hasta 1000 fases')
    await expect(nueva).not.toHaveAttribute('disabled')
    await nueva.click({ force: true })
    await expect(page.getByRole('textbox', { name: 'Nombre de la nueva fase' })).toHaveCount(0)
  })

  test('con 999 fases, la que llena el tope deja el foco en su campo, y tras deshacer el campo no vuelve a robarlo', async ({ page }) => {
    await semillaCon({ fases: 999 })
    await abrirListar(page)
    await page.getByRole('button', { name: '+ Nueva fase' }).click()
    const nombre = page.getByRole('textbox', { name: 'Nombre de la nueva fase' })
    await nombre.fill('La última')
    await nombre.press('Enter')
    await expect(page.getByRole('region', { name: 'Fase 1000: La última' })).toHaveCount(1)
    await expect(nombre).toBeFocused()
    await apagado(nombre, 'Hasta 1000 fases')
    await page.keyboard.type('Otra')
    await page.keyboard.press('Enter')
    await expect(nombre).toHaveValue('')
    // Al salir del campo se cierra; deshacer (999 fases) vuelve a mostrar el botón y el foco no salta al campo.
    await page.locator('.nota--barra').click()
    await expect(nombre).toHaveCount(0)
    await expect(page.getByRole('button', { name: '+ Nueva fase' })).toBeDisabled()
    await page.keyboard.press('Control+z')
    await expect(page.getByRole('button', { name: '+ Nueva fase' })).toBeEnabled()
    await expect(nombre).toHaveCount(0)
    await expect.poll(async () => (await asis()).fases.length).toBe(999)
  })
})
