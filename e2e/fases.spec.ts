import { test, expect, type Locator, type Page } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, escribirDocumentoE2E, leerProcesoE2E } from './_datos'

/* Task 4.8 · La pestaña Fases (ESCENARIOS D2, y el camino de D1: `ir('fases', null, { fase })`).
   D1 (el botón «Criterios» del tablero) y D3 (volver a Actividades conserva la subvista) se prueban en el
   e2e de la 4.9, que trae el tablero. Aquí el camino hacia Fases con foco es el aviso del Resumen «La fase
   … no tiene criterio de salida», que llama a `ir('fases', null, { fase })` igual que lo hará «Criterios».
   Corre en los dos proyectos. Cada prueba crea su propio proceso. */

let id: string
test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Fases ${info.project.name} ${Date.now()}`) })
test.afterEach(async () => { if (id) await borrarProcesoE2E(id) })

type FaseDoc = { id: string; nombre: string; objetivo: string | null; entrada: string | null; entregables: string[]; salida: string | null; actividades: string[] }
const fasesDe = async (): Promise<FaseDoc[]> =>
  ((await leerProcesoE2E(id)).documento.versiones as { asis: { fases: FaseDoc[] } }).asis.fases
const cuadre = async (): Promise<FaseDoc> => {
  const f = (await fasesDe()).find(x => x.id === 'f_cuadre')
  if (!f) throw new Error('Sin la fase Cuadre')
  return f
}
const fase = (page: Page, n: number, nombre: string) => page.getByRole('region', { name: `Fase ${n}: ${nombre}` })
const entregables = (page: Page) => page.locator('#fg-f_cuadre')
const brindis = (page: Page) => page.locator('.brindis')

/** Task 4.13: un control apagado por un tope se puede enfocar (`aria-disabled`, sin `disabled`) y dice por qué
 *  también al lector de pantalla (`aria-describedby`), no solo en el `title`. */
async function apagadoConMotivo(control: Locator, porque: string) {
  await expect(control).toHaveAttribute('aria-disabled', 'true')
  await expect(control).not.toHaveAttribute('disabled')
  await expect(control).toHaveAttribute('title', porque)
  await expect(control).toHaveAccessibleDescription(porque)
  await expect(control).toHaveAttribute('aria-describedby', /.+/)
}

async function abrirFases(page: Page) {
  await page.goto(`/procesos/${id}`)
  await page.getByRole('tab', { name: /^Fases/ }).click()
  await expect(fase(page, 1, 'Preparación')).toBeVisible()
}

test('las fases salen con su nombre, sus actividades y sus criterios', async ({ page }) => {
  await abrirFases(page)
  await expect(page.getByRole('region', { name: /^Fase \d/ })).toHaveCount(3)
  const cua = fase(page, 2, 'Cuadre')
  await expect(cua.getByRole('textbox', { name: 'Nombre de la fase' })).toHaveValue('Cuadre')
  await expect(cua.getByRole('list', { name: 'Sus actividades' }).getByRole('listitem')).toHaveCount(3)
  await expect(cua.getByRole('textbox', { name: 'Objetivo', exact: true })).toHaveValue('Explicar cada diferencia entre banco y libros.')
  await expect(cua.getByRole('textbox', { name: 'Criterio de entrada' })).toHaveValue('Movimientos cargados en Siigo')
  await expect(entregables(page)).toHaveValue('Partidas conciliatorias')
  await expect(cua.getByText('Separados por comas.')).toBeVisible()
  await expect(cua.getByRole('textbox', { name: 'Criterio de salida' })).toHaveValue('')
  await expect(cua.getByText('Cuándo se da por terminada la fase.')).toBeVisible()
})

test('D2 · «Agregar entregables de sus actividades» completa los entregables de la fase', async ({ page }) => {
  await abrirFases(page)
  const agregar = page.getByRole('button', { name: /^Agregar «Reporte de partidas sin cruce», «Explicación de cada diferencia»/ })
  await expect(agregar).toContainText('entregables de sus actividades')
  await agregar.click()
  await expect(entregables(page)).toHaveValue('Partidas conciliatorias, Reporte de partidas sin cruce, Explicación de cada diferencia')
  await expect(agregar).toHaveCount(0)
  await expect.poll(async () => (await cuadre()).entregables).toEqual(['Partidas conciliatorias', 'Reporte de partidas sin cruce', 'Explicación de cada diferencia'])
})

test('el aviso del Resumen abre Fases con el foco en el objetivo de esa fase', async ({ page }) => {
  await page.goto(`/procesos/${id}`)
  await page.getByRole('button', { name: 'La fase «Cuadre» no tiene criterio de salida: ¿cuándo termina?' }).click()
  await expect(page.getByRole('tab', { name: /^Fases/ })).toHaveAttribute('aria-selected', 'true')
  await expect(fase(page, 2, 'Cuadre')).toBeVisible()
  await expect(page.locator('#fo-f_cuadre')).toBeFocused()
  await expect(page.locator('[data-fase-ed="f_cuadre"]')).toHaveClass(/editor-fases__f--foco/)
  await expect(page.locator('[data-fase-ed="f_prep"]')).not.toHaveClass(/editor-fases__f--foco/)
  // Está a la vista, debajo de la cabecera fija.
  const caja = await page.locator('[data-fase-ed="f_cuadre"]').boundingBox()
  const cab = await page.locator('.kz-head').boundingBox()
  expect(caja!.y).toBeGreaterThanOrEqual(cab!.y + cab!.height - 1)
})

test('las sugerencias de entrada y de salida salen del propio proceso y se usan con un clic', async ({ page }) => {
  await abrirFases(page)
  // Entrada: la salida de la fase anterior. Si la entrada de Cuadre se vacía, la sugerencia la devuelve.
  const cua = fase(page, 2, 'Cuadre')
  const entrada = cua.getByRole('textbox', { name: 'Criterio de entrada' })
  await entrada.fill('')
  await entrada.press('Tab')
  const usar = cua.getByRole('button', { name: /^Usar «Movimientos cargados en Siigo» · salida de «Preparación»/ })
  await usar.click()
  await expect(entrada).toHaveValue('Movimientos cargados en Siigo')
  await expect.poll(async () => (await cuadre()).entrada).toBe('Movimientos cargados en Siigo')
  // Salida: el criterio de su última actividad, solo si lo tiene (la de Cuadre es «?»: no hay sugerencia).
  await expect(cua.getByRole('button', { name: /· criterio de/ })).toHaveCount(0)
})

test('+ Nueva fase, mover y eliminar con la confirmación', async ({ page }) => {
  await abrirFases(page)
  await page.getByRole('button', { name: '+ Nueva fase' }).click()
  await expect(fase(page, 4, 'Fase 4')).toBeVisible()
  await expect(fase(page, 4, 'Fase 4').getByText('Sin actividades todavía.')).toBeVisible()
  await expect(fase(page, 1, 'Preparación').getByRole('button', { name: 'Mover a la izquierda' })).toBeDisabled()
  await expect(fase(page, 4, 'Fase 4').getByRole('button', { name: 'Mover a la derecha' })).toBeDisabled()
  await fase(page, 4, 'Fase 4').getByRole('button', { name: 'Mover a la izquierda' }).click()
  await expect(fase(page, 3, 'Fase 4')).toBeVisible()
  await expect(fase(page, 4, 'Cierre')).toBeVisible()
  await expect.poll(async () => (await fasesDe()).map(f => f.nombre)).toEqual(['Preparación', 'Cuadre', 'Fase 4', 'Cierre'])
  // Eliminar una con actividades: avisa a dónde van.
  await fase(page, 2, 'Cuadre').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByRole('alertdialog', { name: 'Sus 3 actividades pasarán a «Sin fase».' })).toBeVisible()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await fase(page, 2, 'Cuadre').getByRole('button', { name: 'Eliminar' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByRole('region', { name: /^Fase \d/ })).toHaveCount(3)
  await expect.poll(async () => ((await leerProcesoE2E(id)).documento.versiones as { asis: { sinFase: string[] } }).asis.sinFase)
    .toEqual(expect.arrayContaining(['a_cuadre', 'a_investigar', 'a_registrar']))
  // Y una vacía: la pregunta es la corta.
  await fase(page, 2, 'Fase 4').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByRole('alertdialog', { name: '¿Eliminar esta fase?' })).toBeVisible()
})

test('mover y eliminar no sueltan el foco (Task 4.13): sigue en la flecha, o en la vecina, o en el «Eliminar» de al lado', async ({ page }) => {
  await abrirFases(page)
  const flecha = (n: number, nombre: string, lado: 'izquierda' | 'derecha') => fase(page, n, nombre).getByRole('button', { name: 'Mover a la ' + lado })
  // Preparación va a la derecha: el foco sigue en su flecha, ya en la posición 2.
  await flecha(1, 'Preparación', 'derecha').click()
  await expect(flecha(2, 'Preparación', 'derecha')).toBeFocused()
  // Otra vez: queda la última, su flecha derecha se apaga y el foco pasa a la izquierda de la misma fase.
  await page.keyboard.press('Enter')
  await expect(fase(page, 3, 'Preparación')).toBeVisible()
  await expect(flecha(3, 'Preparación', 'derecha')).toBeDisabled()
  await expect(flecha(3, 'Preparación', 'izquierda')).toBeFocused()
  // Y de vuelta con el teclado hasta la primera: al apagarse la izquierda, el foco pasa a la derecha.
  await page.keyboard.press('Enter')
  await expect(flecha(2, 'Preparación', 'izquierda')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(flecha(1, 'Preparación', 'derecha')).toBeFocused()
  await expect.poll(async () => (await fasesDe()).map(f => f.nombre)).toEqual(['Preparación', 'Cuadre', 'Cierre'])
  // La confirmación toma el foco en «Cancelar» (fix round 1); cancelarla lo devuelve a «Eliminar» de esa fase.
  await fase(page, 2, 'Cuadre').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
  await expect(fase(page, 2, 'Cuadre').getByRole('button', { name: 'Eliminar' })).toBeFocused()
  // Eliminar la deja en «Eliminar» de la fase que ocupa su lugar…
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
  await expect(fase(page, 2, 'Cierre').getByRole('button', { name: 'Eliminar' })).toBeFocused()
  // …o, si era la última, en el de la anterior; y sin fases, en «+ Nueva fase».
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
  await expect(fase(page, 1, 'Preparación').getByRole('button', { name: 'Eliminar' })).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
  await expect(page.getByRole('button', { name: '+ Nueva fase' })).toBeFocused()
})

test('el nombre de una fase no se queda vacío y los cambios se deshacen', async ({ page }) => {
  await abrirFases(page)
  const nombre = fase(page, 1, 'Preparación').getByRole('textbox', { name: 'Nombre de la fase' })
  await nombre.fill('')
  await nombre.press('Tab')
  await expect.poll(async () => (await fasesDe())[0].nombre).toBe('Preparación')
  await nombre.fill('Alistamiento')
  await nombre.press('Tab')
  await expect.poll(async () => (await fasesDe())[0].nombre).toBe('Alistamiento')
  await page.getByRole('button', { name: /^Deshacer/ }).click()
  await expect.poll(async () => (await fasesDe())[0].nombre).toBe('Preparación')
})

type DocFases = { versiones: { asis: { fases: FaseDoc[] } } }
const reescribir = async (cambio: (fases: FaseDoc[]) => void) => {
  const d = (await leerProcesoE2E(id)).documento as DocFases
  cambio(d.versiones.asis.fases)
  await escribirDocumentoE2E(id, d)
}

test('topes (spec §5.3): maxLength en cada texto', async ({ page }) => {
  await abrirFases(page)
  const cua = fase(page, 2, 'Cuadre')
  for (const campo of [cua.getByRole('textbox', { name: 'Nombre de la fase' }), cua.getByRole('textbox', { name: 'Objetivo', exact: true }),
    cua.getByRole('textbox', { name: 'Criterio de entrada' }), entregables(page), cua.getByRole('textbox', { name: 'Criterio de salida' })]) {
    await expect(campo).toHaveAttribute('maxlength', '50000')
  }
})

test('topes (spec §5.3): más de 100 entregables en el campo: se guardan los primeros 100 y se dice', async ({ page }) => {
  await abrirFases(page)
  await entregables(page).fill(Array.from({ length: 101 }, (_, i) => 'E' + i).join(', '))
  await entregables(page).press('Tab')
  await expect(brindis(page)).toContainText('«Entregables esperados» admite hasta 100: se guardaron los primeros.')
  await expect.poll(async () => (await cuadre()).entregables.length).toBe(100)
})

test('topes (spec §5.3): con 100 entregables, «Agregar» se apaga y dice por qué', async ({ page }) => {
  await reescribir(fases => { fases[1].entregables = Array.from({ length: 100 }, (_, i) => 'E' + i) })
  await abrirFases(page)
  const agregar = page.getByRole('button', { name: /^Agregar «Reporte de partidas sin cruce»/ })
  await expect(agregar).toBeDisabled()
  await apagadoConMotivo(agregar, 'Hasta 100 entregables por fase')
  await expect(agregar).toHaveCSS('opacity', '0.5')
  await agregar.click({ force: true })
  await expect.poll(async () => (await cuadre()).entregables.length).toBe(100)
})

test('topes (spec §5.3): con 1000 fases, «+ Nueva fase» se apaga y dice por qué', async ({ page }, info) => {
  // Pintar 1000 fases con sus campos tarda ~21 s por proyecto (medido, 2026-11-29): con margen, y solo en escritorio,
  // porque el tope no depende del ancho (lo cubre tests/captura/fases.test.ts).
  test.skip(info.project.name !== 'escritorio', 'el tope no depende del ancho')
  test.slow()
  await reescribir(fases => {
    fases.push(...Array.from({ length: 997 }, (_, i): FaseDoc => ({ id: 'x' + i, nombre: 'F' + i, objetivo: null, entrada: null, entregables: [], salida: null, actividades: [] })))
  })
  await abrirFases(page)
  const nueva = page.getByRole('button', { name: '+ Nueva fase' })
  await expect(nueva).toBeDisabled()
  await apagadoConMotivo(nueva, 'Hasta 1000 fases')
})
