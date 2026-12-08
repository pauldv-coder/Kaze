import { test, expect, type Locator, type Page } from '@playwright/test'
import { crearProcesoE2E, crearTobeE2E, borrarProcesoE2E, escribirDocumentoE2E, leerProcesoE2E } from './_datos'
import { completitud, crearTobe } from '@/lib/captura/modelo'
import type { Actividad, Version } from '@/lib/captura/tipos'

/* Task 4.11 · Actividades · Tabla (ESCENARIOS G1 y G2), más lo que la tabla edita en su sitio (filtro, celdas,
   Alt+↑/↓, alta rápida) y los topes del documento (spec §5.3). El To-Be de G2 lo abre `crearTobeE2E` (la copia y
   `numero_tobe`) y luego su documento se reemplaza por `crearTobe(asis)` del modelo, con claves nuevas y
   `origenClave`, como lo dejará la acción de la 4.12 (que aún no existe). Corre en los dos proyectos: a 400 px la tabla se desplaza dentro de su
   caja, sin desborde de la página. Cada prueba crea su propio proceso. */

let id: string | null = null
/* ESCENARIOS: todo escenario termina sin errores en la consola y sin desborde horizontal a 400 px. */
let errores: string[] = []
test.beforeEach(async ({ page }) => {
  errores = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
})
test.afterEach(async ({ page }) => {
  expect(errores).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
test.afterEach(async () => {
  if (id) await borrarProcesoE2E(id)
  id = null
})

type Doc = { versiones: { asis: Version; tobe: Version | null } }
const doc = async (): Promise<Doc> => (await leerProcesoE2E(id!)).documento as unknown as Doc
const asis = async (): Promise<Version> => (await doc()).versiones.asis
const tobe = async (): Promise<Version> => (await doc()).versiones.tobe!

const tabla = (page: Page) => page.locator('table.grid-edit')
const fila = (page: Page, clave: string) => tabla(page).locator(`tr[data-clave="${clave}"]`)
const filas = (page: Page) => tabla(page).locator('tbody tr[data-clave]')
const codigos = (page: Page) => filas(page).locator('.celda-id').evaluateAll(els => els.map(e => e.textContent))
const alta = (page: Page) => page.locator('#alta-actividad')
const brindis = (page: Page) => page.locator('.brindis')
const paso = (page: Page, t: string) => page.getByRole('group', { name: 'Pasos para capturar las actividades' }).getByRole('button', { name: new RegExp(t) })
const celda = (page: Page, clave: string, etiqueta: string) => fila(page, clave).getByLabel(etiqueta, { exact: true })

async function abrirTabla(page: Page, tobeVista = false) {
  await page.goto(`/procesos/${id}?tab=actividades&sub=tabla` + (tobeVista ? '&v=tobe' : ''))
  await expect(tabla(page)).toBeVisible()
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

const COLUMNAS = ['N.º', 'Actividad', 'Fase', 'Responsable', 'Entregable', 'Proceso', 'Espera', 'Datos', 'Estado']

test.describe('en la semilla', () => {
  test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Tabla ${info.project.name} ${Date.now()}`) })

  test('G1 · «Tabla» muestra la columna «Datos» (sin «Cambio» en el As-Is) y el número de una fila abre su ficha', async ({ page }) => {
    await page.goto(`/procesos/${id}?tab=actividades`)
    await page.getByRole('button', { name: 'Tabla', exact: true }).click()
    await expect(tabla(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Tabla', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(tabla(page).locator('thead th')).toHaveText(COLUMNAS)
    await expect(page.getByText('Para revisar en bloque. Escribe «?» si aún no se sabe y «n/a» si no aplica; «0» es cero. Alt+↑/↓ mueve la fila y la renumera. El número abre la ficha completa.')).toBeVisible()
    await expect(filas(page)).toHaveCount(9)
    expect(await codigos(page)).toEqual(['ACT-01', 'ACT-02', 'ACT-03', 'ACT-04', 'ACT-05', 'ACT-06', 'ACT-07', 'ACT-08', '—'])
    // «Datos»: respondidos/total de la ficha, y los «?» aparte.
    const m = await asis()
    for (const k of ['a_descargar', 'a_cargar', 'a_investigar', 'a_tesoreria']) {
      const c = completitud(m.actividades[k])
      await expect(fila(page, k).locator('.celda-datos')).toHaveText(c.resp + '/' + c.total + (c.preg ? ' ?' + c.preg : ''))
    }
    expect(completitud(m.actividades.a_investigar).preg).toBeGreaterThan(0)
    await expect(fila(page, 'a_investigar').locator('.celda-datos b')).toHaveText(' ?' + completitud(m.actividades.a_investigar).preg)
    await expect(fila(page, 'a_descargar').locator('.celda-datos b')).toHaveCount(0)
    // La actividad sugerida por la IA se marca.
    await expect(fila(page, 'a_tesoreria')).toHaveClass(/kz-grid__row--ia/)

    // El número abre la ficha de esa fila.
    await fila(page, 'a_investigar').getByRole('button', { name: 'Abrir la ficha de Investigar diferencias' }).click()
    await expect(page.locator('.ficha__t')).toHaveText('Investigar diferencias')
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'true')
    // «Ver estado y ficha» también.
    await page.getByRole('button', { name: 'Tabla', exact: true }).click()
    await expect(fila(page, 'a_investigar')).toHaveClass(/kz-grid__row--sel/)
    await fila(page, 'a_cuadre').getByRole('button', { name: 'Ver estado y ficha' }).click()
    await expect(page.locator('.ficha__t')).toHaveText('Ejecutar cuadre automático')
  })

  test('cada celda dice de qué fila es, y el botón del estado dice el estado (Task 4.13)', async ({ page }) => {
    await abrirTabla(page)
    const m = await asis()
    for (const [clave, rotulo] of [['a_investigar', 'ACT-04 · ' + m.actividades.a_investigar.nombre], ['a_tesoreria', 'Sin fase · ' + m.actividades.a_tesoreria.nombre]]) {
      const f = fila(page, clave)
      for (const etiqueta of ['Actividad', 'Fase', 'Responsable', 'Entregable', 'Tiempo de proceso', 'Tiempo de espera']) {
        await expect(f.getByLabel(etiqueta, { exact: true }), clave + ' · ' + etiqueta).toHaveAccessibleDescription(rotulo)
      }
      await expect(f.locator('.celda-estado')).toHaveAccessibleDescription(rotulo)
    }
    // El estado ya no lo tapa el nombre del botón: se oye primero, y luego qué hace.
    await expect(fila(page, 'a_cuadre').locator('.celda-estado')).toHaveAccessibleName('Confirmado · ver estado y ficha')
    await expect(fila(page, 'a_tesoreria').locator('.celda-estado')).toHaveAccessibleName('Sugerencia · ver estado y ficha')
  })

  test('«Mostrar» filtra: por completar, con datos por preguntar, sugerencias y sin fase', async ({ page }) => {
    await abrirTabla(page)
    const filtro = page.locator('#filtro-act')
    await expect(filtro.locator('option')).toHaveText(['Todas (9)', 'Por completar', 'Con datos por preguntar', 'Sugerencias de la IA', 'Sin fase'])
    const m = await asis()
    const claves = async () => filas(page).evaluateAll(els => els.map(e => e.getAttribute('data-clave')))
    await filtro.selectOption('ia')
    expect(await claves()).toEqual(['a_tesoreria'])
    await filtro.selectOption('sinfase')
    expect(await claves()).toEqual(['a_tesoreria'])
    await filtro.selectOption('preguntas')
    expect(await claves()).toContain('a_investigar')
    expect(await claves()).not.toContain('a_descargar')
    await filtro.selectOption('incompletas')
    const porCompletar = Object.values(m.actividades).filter(a => !completitud(a).completa).length
    await expect(filas(page)).toHaveCount(porCompletar)
    await filtro.selectOption('todas')
    await expect(filas(page)).toHaveCount(9)
  })

  test('las celdas editan en su sitio: nombre, fase, responsable, entregable y tiempos; lo que no es número no entra', async ({ page }) => {
    await abrirTabla(page)
    const c = (clave: string, e: string) => celda(page, clave, e)
    await expect(c('a_descargar', 'Actividad')).toHaveValue('Descargar extracto bancario')
    for (const e of ['Actividad', 'Responsable', 'Entregable', 'Tiempo de proceso', 'Tiempo de espera'])
      await expect(c('a_descargar', e)).toHaveAttribute('maxlength', '50000')

    await c('a_descargar', 'Actividad').fill('Bajar el extracto')
    await c('a_descargar', 'Actividad').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_descargar.nombre).toBe('Bajar el extracto')

    await c('a_descargar', 'Responsable').fill('?')
    await c('a_descargar', 'Responsable').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_descargar.responsable).toBe('desconocido')
    await expect(c('a_descargar', 'Responsable')).toHaveClass(/es-desc/)

    await c('a_descargar', 'Entregable').fill('n/a')
    await c('a_descargar', 'Entregable').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_descargar.entregable).toBe('na')

    await c('a_descargar', 'Tiempo de proceso').fill('2')
    await c('a_descargar', 'Tiempo de proceso').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_descargar.tProceso).toBe(2)
    await c('a_descargar', 'Tiempo de espera').fill('0')
    await c('a_descargar', 'Tiempo de espera').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_descargar.tEspera).toBe(0)
    // Un texto en un campo numérico no entra al documento (el guardado seguiría parado por `estructura`).
    await c('a_descargar', 'Tiempo de proceso').fill('mucho')
    await c('a_descargar', 'Tiempo de proceso').press('Tab')
    await c('a_descargar', 'Responsable').fill('Contador')
    await c('a_descargar', 'Responsable').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_descargar.responsable).toBe('Contador')
    expect((await asis()).actividades.a_descargar.tProceso).toBe(2)

    // Un nombre vacío no se guarda.
    await c('a_cargar', 'Actividad').fill('')
    await c('a_cargar', 'Actividad').press('Tab')
    await c('a_cargar', 'Responsable').fill('Auxiliar')
    await c('a_cargar', 'Responsable').press('Tab')
    await expect.poll(async () => (await asis()).actividades.a_cargar.responsable).toBe('Auxiliar')
    expect((await asis()).actividades.a_cargar.nombre).toBe('Cargar extracto al sistema contable')

    // Fase: la lista trae las fases y «Sin fase».
    await expect(c('a_descargar', 'Fase').locator('option')).toHaveText(['Preparación', 'Cuadre', 'Cierre', 'Sin fase'])
    await c('a_descargar', 'Fase').selectOption({ label: 'Cierre' })
    await expect.poll(async () => (await asis()).fases[2].actividades.includes('a_descargar')).toBe(true)
    await page.getByRole('button', { name: 'Historial' }).click()
    const hist = page.getByRole('dialog', { name: 'Historial de cambios' }).getByRole('listitem')
    await expect(hist.first()).toContainText('Cambió de fase «Bajar el extracto»')
  })

  test('Alt+↓ y Alt+↑ mueven la fila y la renumeran; el foco la sigue; Enter y las flechas bajan y suben por la columna', async ({ page }) => {
    await abrirTabla(page)
    const nombre = celda(page, 'a_descargar', 'Actividad')
    await nombre.focus()
    await nombre.press('Alt+ArrowDown')
    await expect.poll(async () => (await asis()).fases[0].actividades).toEqual(['a_cargar', 'a_descargar'])
    expect(await codigos(page)).toEqual(['ACT-01', 'ACT-02', 'ACT-03', 'ACT-04', 'ACT-05', 'ACT-06', 'ACT-07', 'ACT-08', '—'])
    await expect(fila(page, 'a_descargar').locator('.celda-id')).toHaveText('ACT-02')
    await expect(celda(page, 'a_descargar', 'Actividad')).toBeFocused()
    // Cruza de fase al llegar al borde.
    await celda(page, 'a_descargar', 'Actividad').press('Alt+ArrowDown')
    await expect.poll(async () => (await asis()).fases[1].actividades[0]).toBe('a_descargar')
    await celda(page, 'a_descargar', 'Actividad').press('Alt+ArrowUp')
    await expect.poll(async () => (await asis()).fases[0].actividades).toEqual(['a_cargar', 'a_descargar'])
    await expect(celda(page, 'a_descargar', 'Actividad')).toBeFocused()

    // Enter y ↓ pasan a la fila de abajo, en la misma columna; ↑ sube.
    await celda(page, 'a_cargar', 'Responsable').focus()
    await celda(page, 'a_cargar', 'Responsable').press('Enter')
    await expect(celda(page, 'a_descargar', 'Responsable')).toBeFocused()
    await celda(page, 'a_descargar', 'Responsable').press('ArrowDown')
    await expect(celda(page, 'a_cuadre', 'Responsable')).toBeFocused()
    await celda(page, 'a_cuadre', 'Responsable').press('ArrowUp')
    await expect(celda(page, 'a_descargar', 'Responsable')).toBeFocused()

    // Guardar con una flecha (que además suelta el foco) deja UNA entrada en el historial, no dos.
    await celda(page, 'a_cuadre', 'Responsable').fill('Contador')
    await celda(page, 'a_cuadre', 'Responsable').press('ArrowDown')
    await expect.poll(async () => (await asis()).actividades.a_cuadre.responsable).toBe('Contador')
    await page.getByRole('button', { name: 'Historial' }).click()
    const hist = page.getByRole('dialog', { name: 'Historial de cambios' }).getByRole('listitem')
    await expect(hist.filter({ hasText: 'Editó el responsable' })).toHaveCount(1)
  })

  test('el alta rápida agrega con Enter, en la fase elegida, y una lista pegada crea una actividad por línea', async ({ page }) => {
    await abrirTabla(page)
    await expect(alta(page)).toHaveAttribute('placeholder', 'Escribe una actividad y pulsa Enter · pega una lista para crear varias')
    await expect(page.locator('#alta-destino option')).toHaveText(['Sin fase', 'Preparación (al final)', 'Cuadre (al final)', 'Cierre (al final)'])
    await page.locator('#alta-destino').selectOption({ label: 'Cuadre (al final)' })
    await alta(page).fill('- Pedir soporte')
    await alta(page).press('Enter')
    await expect(alta(page)).toHaveValue('')
    await expect.poll(async () => (await asis()).fases[1].actividades.length).toBe(4)
    const m = await asis()
    expect(m.actividades[m.fases[1].actividades[3]].nombre).toBe('Pedir soporte')
    await expect(filas(page)).toHaveCount(10)
    // Enter sin texto no agrega.
    await alta(page).press('Enter')
    await expect(filas(page)).toHaveCount(10)

    await pegar(alta(page), '1. Uno\n\n* Dos\n- Tres\n')
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(13)
    const n = await asis()
    expect(n.fases[1].actividades.slice(4).map(k => n.actividades[k].nombre)).toEqual(['Uno', 'Dos', 'Tres'])
    await page.getByRole('button', { name: 'Historial' }).click()
    await expect(page.getByRole('dialog', { name: 'Historial de cambios' }).getByRole('listitem').first()).toContainText('Agregó 3 actividades')
  })

  test('«Pegar lista» abre su modal; no hay «Desde notas · IA» ni «Quitadas» en el As-Is', async ({ page }) => {
    await abrirTabla(page)
    await page.getByRole('button', { name: 'Pegar lista' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Desde notas · IA' })).toHaveCount(0)
    // «Quitadas frente al As-Is» solo existe en el To-Be.
    await expect(page.getByText('Quitadas frente al As-Is')).toHaveCount(0)
  })

  test('a 400 px o a 1280 px la tabla se desplaza dentro de su caja, no la página', async ({ page }) => {
    await abrirTabla(page)
    const caja = page.locator('.kz-grid-wrap')
    const m = await caja.evaluate(el => ({ ancho: el.scrollWidth, visible: el.clientWidth, ov: getComputedStyle(el).overflowX }))
    expect(m.ov).toBe('auto')
    expect(m.ancho).toBeGreaterThanOrEqual(m.visible)
    const vp = page.viewportSize()!.width
    if (vp <= 480) expect(m.ancho).toBeGreaterThan(m.visible)
  })
})

/* G2: en el To-Be, «Cambio» marca las actividades nuevas y las modificadas frente al As-Is. */
test.describe('en el To-Be', () => {
  test.beforeEach(async ({}, info) => {
    id = await crearProcesoE2E(`E2E · Tabla To-Be ${info.project.name} ${Date.now()}`)
    await crearTobeE2E(id)
    // Como lo deja «crear versión»: claves nuevas con `origenClave`, y una actividad del As-Is que el To-Be ya
    // no tiene (sale en «Quitadas frente al As-Is»).
    const d = await doc()
    const t = crearTobe(d.versiones.asis)
    const quitada = Object.values(t.actividades).find(x => x.origenClave === 'a_archivar')!.clave
    delete t.actividades[quitada]
    t.fases.forEach(f => { f.actividades = f.actividades.filter(k => k !== quitada) })
    t.decisiones = t.decisiones.filter(x => x.origen !== quitada && x.salidas.every(sa => sa.destino !== quitada))
    d.versiones.tobe = t
    await escribirDocumentoE2E(id, d)
  })

  test('G2 · la columna «Cambio» marca la nueva y la modificada, y nombra las quitadas', async ({ page }) => {
    await abrirTabla(page, true)
    await expect(tabla(page).locator('thead th')).toHaveText([...COLUMNAS, 'Cambio'])
    await expect(page.locator('.cambio')).toHaveCount(0)
    await expect(page.getByText('Quitadas frente al As-Is: «Archivar la conciliación».')).toBeVisible()

    // Modificada: se cambia un dato de una actividad que viene del As-Is.
    const cargar = Object.values((await tobe()).actividades).find(x => x.origenClave === 'a_cargar')!.clave
    await celda(page, cargar, 'Responsable').fill('Asistente contable')
    await celda(page, cargar, 'Responsable').press('Tab')
    await expect(fila(page, cargar).locator('.cambio')).toHaveText('Modificada')
    await expect(fila(page, cargar).locator('.cambio')).toHaveClass(/cambio--modificada/)
    // Nueva: se agrega desde el alta.
    await alta(page).fill('Conciliar con IA')
    await alta(page).press('Enter')
    await expect(page.locator('.cambio--nueva')).toHaveText('Nueva')
    await expect(page.locator('.cambio')).toHaveCount(2)
    await expect.poll(async () => Object.values((await tobe()).actividades).filter(a => a.nombre === 'Conciliar con IA').length).toBe(1)
    // El As-Is no cambió ni tiene la columna.
    expect((await asis()).actividades.a_cargar.responsable).toBe('Auxiliar contable')
  })

  test('el As-Is de ese mismo proceso no tiene la columna «Cambio»', async ({ page }) => {
    await abrirTabla(page)
    await expect(tabla(page).locator('thead th')).toHaveText(COLUMNAS)
    await expect(page.locator('.cambio')).toHaveCount(0)
    await expect(page.getByText('Quitadas frente al As-Is')).toHaveCount(0)
  })
})

/* Topes del documento (spec §5.3) en la tabla. */
test.describe('topes', () => {
  test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Tabla topes ${info.project.name} ${Date.now()}`) })
  async function llenar(n: number) {
    const d = await doc()
    const m = d.versiones.asis
    const base: Actividad = m.actividades.a_tesoreria
    for (let i = Object.keys(m.actividades).length; i < n; i++) {
      const clave = 'x' + i
      m.actividades[clave] = { ...base, clave, nombre: 'Relleno ' + i }
      m.sinFase.push(clave)
    }
    await escribirDocumentoE2E(id!, d)
  }

  test('con 284 actividades, el alta que llena el tope se apaga, no agrega más y dice por qué', async ({ page }) => {
    await llenar(284)
    await abrirTabla(page)
    await expect(alta(page)).toHaveAttribute('maxlength', '50000')
    await alta(page).fill('La última')
    await alta(page).press('Enter')
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(285)
    await expect(alta(page)).toBeFocused()
    await expect(alta(page)).toHaveAttribute('aria-disabled', 'true')
    await expect(alta(page)).toHaveAttribute('readonly', '')
    await expect(alta(page)).toHaveAttribute('title', 'Hasta 285 actividades')
    await expect(alta(page)).toHaveAccessibleDescription('Hasta 285 actividades')
    await expect(alta(page)).toHaveAttribute('aria-describedby', /.+/)
    await expect(alta(page)).not.toHaveAttribute('disabled')
    await expect(alta(page)).toHaveCSS('opacity', '0.5')
    await page.keyboard.type('Otra')
    await expect(alta(page)).toHaveValue('')
    await pegar(alta(page), 'Una\nDos')
    await page.keyboard.press('Enter')
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(285)
  })

  test('con 284 actividades, una lista pegada en el alta agrega la que cabe y lo dice', async ({ page }) => {
    await llenar(284)
    await abrirTabla(page)
    await pegar(alta(page), 'Uno\nDos\nTres')
    await expect(brindis(page)).toHaveText('«Actividades» admite hasta 285: se agregaron las primeras.')
    await expect.poll(async () => Object.keys((await asis()).actividades).length).toBe(285)
    const m = await asis()
    expect(m.sinFase.slice(-1).map(k => m.actividades[k].nombre)).toEqual(['Uno'])
  })
})
