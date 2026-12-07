import { test, expect, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import {
  abrirSolicitudSinRevE2E, archivosE2E, borrarArchivosE2E, crearProcesoE2E, borrarProcesoE2E, borrarProcesosPorNombreE2E, enviarARevisionE2E,
  escribirDocumentoE2E, idDeAccion, leerProcesoE2E, subirArchivoE2E,
} from './_datos'
import { completitud } from '@/lib/captura/modelo'
import { MAX_ARCHIVO, PATRON_RUTA } from '@/lib/data/procesos-archivos'
import type { Actividad, Evento, Version } from '@/lib/captura/tipos'

/* Task 4.10 · Actividades · 2 Caracterizar: la ficha, sus eventos, sus decisiones y su relato (ESCENARIOS A4,
   F1–F7), las decisiones por ubicar, la primera actividad marcada sin que se pida y los topes del documento
   (spec §5.3) en la ficha. Corre en los dos proyectos: a 400 px la lista de la izquierda no se ve y se navega con
   el selector «Actividad». Cada prueba crea su propio proceso.
   Task 6.2: F4 con archivos (subir a Storage y descargar). Lo subido se borra con el cliente de servicio al
   terminar cada prueba: un miembro no puede borrar (escritura única, Task 6.1). */

let id: string | null = null
/** El del proceso que A4 crea desde la lista: si falla antes de leer el id de la URL, se borra por nombre. */
let nombreNuevo: string | null = null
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
  if (id) { await borrarArchivosE2E(id); await borrarProcesoE2E(id) }
  else if (nombreNuevo) await borrarProcesosPorNombreE2E(nombreNuevo)
  id = null; nombreNuevo = null
})

type Doc = { versiones: { asis: Version } }
const doc = async (): Promise<Doc> => (await leerProcesoE2E(id!)).documento as unknown as Doc
const asis = async (): Promise<Version> => (await doc()).versiones.asis
const act = async (clave: string): Promise<Actividad> => (await asis()).actividades[clave]

const titulo = (page: Page) => page.locator('.ficha__t')
const ficha = (page: Page) => page.locator('article.ficha')
const seccion = (page: Page, nombre: string) => ficha(page).getByRole('region', { name: nombre, exact: true })
const lista = (page: Page) => page.getByRole('navigation', { name: 'Actividades por caracterizar' })
const pieSiguiente = (page: Page) => page.locator('.ficha-pie__b--sig')
const paso = (page: Page, t: string) => page.getByRole('group', { name: 'Pasos para capturar las actividades' }).getByRole('button', { name: new RegExp(t) })
const relato = (page: Page) => seccion(page, 'Así se lee en el procedimiento')
/** Hasta 860 px la lista de la izquierda no se pinta (captura.css): se navega con el selector «Actividad». */
const conLista = (page: Page) => (page.viewportSize()?.width ?? 1280) > 860

/** Abre «2 · Caracterizar» desde la URL: sin nada marcado, la ficha es la de la primera actividad. */
async function abrirCaracterizar(page: Page) {
  await page.goto(`/procesos/${id}?tab=actividades&sub=caracterizar`)
  await expect(titulo(page)).toBeVisible()
}
/** Va a la ficha con ese rótulo («ACT-04 · Investigar diferencias»): por la lista de la izquierda o, a 400 px
 *  (donde la lista no se ve), por el selector «Actividad». */
async function irA(page: Page, rotulo: string) {
  if (conLista(page)) await lista(page).locator('.lf__i').filter({ hasText: rotulo.split(' · ')[1] }).click()
  else await page.getByRole('combobox', { name: 'Actividad', exact: true }).selectOption({ label: rotulo })
  await expect(titulo(page)).toHaveText(rotulo.split(' · ')[1])
}
/** El aviso del avance de la ficha, calculado como lo hace la ficha con lo que quedó guardado. */
const avance = (a: Actividad): string => {
  const c = completitud(a)
  return c.resp + ' de ' + c.total + ' datos' + (c.preg ? ' · ' + c.preg + ' por preguntar' : '') + (c.completa ? ' · completa' : '')
}
/** Un control en el tope: se puede enfocar (no pierde el foco al llenarse) pero no hace nada, y dice por qué. */
async function apagado(control: Locator, porque: string) {
  await expect(control).toHaveAttribute('aria-disabled', 'true')
  await expect(control).toHaveAttribute('title', porque)
  // Sin `disabled`: el que llena el tope no suelta el foco (Playwright cuenta `aria-disabled` como apagado).
  await expect(control).not.toHaveAttribute('disabled')
  // Y lo dice también al lector de pantalla, no solo en el `title` (Task 4.13).
  await expect(control).toHaveAccessibleDescription(porque)
  await expect(control).toHaveAttribute('aria-describedby', /.+/)
}

/* ---------- formatos con archivo (Task 6.2) ---------- */

const FORMATO = 'e2e/fixtures/formato.xlsx'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const RE_RUTA = new RegExp(PATRON_RUTA)
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
const brindis = (page: Page) => page.locator('.brindis')

/** Cuenta lo que sale hacia Storage (el PUT) y hacia `urlSubidaAction` (con el manifiesto del build) desde que se llama. */
function vigilarSubidas(page: Page) {
  const accion = idDeAccion('urlSubidaAction')
  const n = { puts: 0, firmas: 0 }
  page.on('request', q => {
    if (q.method() === 'PUT' && q.url().includes('/storage/v1/object/upload/sign/kaze-captura/')) n.puts++
    if (accion && q.method() === 'POST' && q.headers()['next-action'] === accion) n.firmas++
  })
  return n
}
/** Retiene los PUT a Storage hasta `soltar()`: una subida en vuelo. */
async function retenerSubidas(page: Page) {
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  const estado = { retenidas: 0, soltar: () => soltar() }
  await page.route('**/storage/v1/object/upload/sign/**', async route => {
    if (route.request().method() === 'PUT') { estado.retenidas++; await suelto }
    await route.continue()
  })
  return estado
}
/** «elige uno» con el teclado, y el archivo en el selector que abre. */
async function elegir(form: Locator, archivo: string | { name: string; mimeType: string; buffer: Buffer }) {
  const boton = form.getByRole('button', { name: 'elige uno' })
  await boton.focus()
  const [selector] = await Promise.all([form.page().waitForEvent('filechooser'), boton.press('Enter')])
  await selector.setFiles(archivo)
}
/** Arrastra y suelta un archivo sobre `zona`, como el navegador: `dragover` con 'Files' y después `drop`. */
async function soltarArchivo(zona: Locator, nombre: string, datos: Buffer, tipo: string, op: { soloEncima?: boolean } = {}) {
  const dt = await zona.page().evaluateHandle(({ nombre, b64, tipo }) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const t = new DataTransfer()
    t.items.add(new File([bytes], nombre, { type: tipo }))
    return t
  }, { nombre, b64: datos.toString('base64'), tipo })
  await zona.dispatchEvent('dragover', { dataTransfer: dt })
  if (!op.soloEncima) await zona.dispatchEvent('drop', { dataTransfer: dt })
}

test.describe('en la semilla', () => {
  test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Ficha ${info.project.name} ${Date.now()}`) })

  test('sin nada marcado, «2 · Caracterizar» marca la primera actividad, y Listar la ve marcada', async ({ page }) => {
    await abrirCaracterizar(page)
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'true')
    await expect(titulo(page)).toHaveText('Descargar extracto bancario')
    await expect(page.locator('.ficha__cod')).toHaveText('ACT-01')
    await expect(page.locator('.ficha-nav__pos')).toHaveText('1 de 9')
    await expect(page.locator('#ficha-ir')).toHaveValue('a_descargar')
    if (conLista(page)) await expect(lista(page).locator('.lf__i[aria-current="true"] .lf__nom')).toHaveText('Descargar extracto bancario')
    await paso(page, 'Listar y agrupar').click()
    await expect(page.locator('[data-clave="a_descargar"]')).toHaveAttribute('aria-current', 'true')
  })

  test('F1 · Anterior y Siguiente recorren la secuencia, el foco se queda en «Siguiente» y el avance cambia al llenar datos', async ({ page }) => {
    await abrirCaracterizar(page)
    await expect(page.getByRole('button', { name: '← Anterior', exact: true })).toBeDisabled()
    await expect(pieSiguiente(page)).toContainText('ACT-02 · Cargar extracto al sistema contable')
    await pieSiguiente(page).click()
    await expect(titulo(page)).toHaveText('Cargar extracto al sistema contable')
    await expect(pieSiguiente(page)).toBeFocused()
    await expect(page.locator('.ficha-nav [role="status"]')).toHaveText('ACT-02 · Cargar extracto al sistema contable, 2 de 9')
    await page.keyboard.press('Enter')
    await expect(titulo(page)).toHaveText('Ejecutar cuadre automático')
    await expect(pieSiguiente(page)).toBeFocused()
    await expect(page.locator('.ficha-nav__pos')).toHaveText('3 de 9')
    // «← Anterior» de arriba vuelve, y el pie dice a cuál.
    await expect(page.locator('.ficha-pie__b').first()).toContainText('ACT-02 · Cargar extracto al sistema contable')
    await page.getByRole('button', { name: '← Anterior', exact: true }).click()
    await expect(titulo(page)).toHaveText('Cargar extracto al sistema contable')

    // El avance de la ficha (y el de su fila en la lista) cambia al llenar un dato.
    const prog = page.locator('.ficha__prog')
    await expect(prog).toHaveText(avance(await act('a_cargar')))
    const antes = await prog.textContent()
    await page.getByLabel('Descripción', { exact: true }).fill('Importar el Excel del extracto en Siigo.')
    await page.getByLabel('Descripción', { exact: true }).press('Tab')
    await expect.poll(async () => (await act('a_cargar')).descripcion).toBe('Importar el Excel del extracto en Siigo.')
    await expect(prog).not.toHaveText(antes!)
    await expect(prog).toHaveText(avance(await act('a_cargar')))
    await expect(seccion(page, 'Básico').locator('.ficha__st')).toContainText(/\d de 4/)

    // La última: el pie lleva al diagrama.
    await irA(page, 'Sin número · Confirmar saldos con tesorería')
    await expect(page.locator('.ficha-nav__pos')).toHaveText('9 de 9')
    await expect(page.getByRole('button', { name: 'Siguiente →', exact: true })).toBeDisabled()
    await expect(pieSiguiente(page)).toContainText('Era la última · Ver el diagrama →')
    await pieSiguiente(page).click()
    await expect(page.getByRole('tab', { name: /^Diagrama/ })).toHaveAttribute('aria-selected', 'true')
  })

  test('F2 · «?», «N/A» y 0 son respuestas distintas, y vacío no cuenta', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'Sin número · Confirmar saldos con tesorería')
    const tiempos = seccion(page, 'Tiempos y volumen')
    const tp = page.getByLabel('Tiempo de proceso (h)', { exact: true })
    const te = page.getByLabel('Tiempo de espera (h)', { exact: true })
    const fr = page.getByLabel('Frecuencia o volumen', { exact: true })
    await expect(tiempos.locator('.ficha__sn')).toHaveText('0 de 3')

    await tp.fill('0'); await tp.press('Tab')
    await tiempos.getByRole('group', { name: 'Estado de Tiempo de espera (h)' }).getByRole('button', { name: '?' }).click()
    await fr.fill('n/a'); await fr.press('Tab')
    await expect.poll(async () => { const a = await act('a_tesoreria'); return [a.tProceso, a.tEspera, a.frecuencia] }).toEqual([0, 'desconocido', 'na'])
    await expect(tp).toHaveValue('0')
    await expect(te).toHaveValue('?')
    await expect(te).toHaveClass(/es-desc/)
    await expect(fr).toHaveValue('N/A')
    await expect(fr).toHaveClass(/es-na/)
    await expect(tiempos.getByRole('group', { name: 'Estado de Tiempo de espera (h)' }).getByRole('button', { name: '?' })).toHaveAttribute('aria-pressed', 'true')
    // 0 y N/A son respuestas; «?» es un dato por preguntar.
    await expect(tiempos.locator('.ficha__sn')).toHaveText('2 de 3 · 1 ?')
    await expect(page.locator('.ficha__prog')).toHaveText(avance(await act('a_tesoreria')))
    await expect(page.locator('.ficha__prog')).toContainText('1 por preguntar')

    // Vaciar el 0 lo deja sin responder.
    await tp.fill(''); await tp.press('Tab')
    await expect.poll(async () => (await act('a_tesoreria')).tProceso).toBeNull()
    await expect(tiempos.locator('.ficha__sn')).toHaveText('1 de 3 · 1 ?')

    // Lo que no es un número no se guarda (el documento no lo admite): el campo vuelve a lo guardado y los
    // guardados siguientes no se paran.
    await tp.fill('mucho'); await tp.press('Tab')
    await expect(tp).toHaveValue('')
    await tp.fill('1,5'); await tp.press('Tab')
    await expect.poll(async () => (await act('a_tesoreria')).tProceso).toBe(1.5)
    await expect(tp).toHaveValue('1,5')
  })

  test('F3 · en «Investigar diferencias» se ve el ciclo y la espera de la respuesta; «+ Límite de tiempo» con 3 días a ACT-05', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-04 · Investigar diferencias')
    const eventos = seccion(page, 'Eventos y ciclo')
    await expect(eventos.locator('.ciclo > .campo__ayuda')).toContainText('Se hace por cada partida sin cruce, uno tras otro.')
    await expect(eventos.getByRole('group', { name: '¿Cómo se hacen?' }).getByRole('button', { name: 'Uno tras otro' })).toHaveAttribute('aria-pressed', 'true')
    await expect(eventos.locator('.ev__txt')).toHaveText(['Al terminar espera «Respuesta del cliente» de Tesorería del cliente.'])
    await expect(eventos.locator('.ficha__sn')).toHaveText('1 evento · se repite')

    await eventos.getByRole('button', { name: '+ Límite de tiempo' }).click()
    const abierto = eventos.locator('.ev--abierto')
    await expect(abierto).toHaveCount(1)
    await abierto.getByLabel('Cuánto').fill('3')
    await abierto.getByLabel('Cuánto').press('Tab')
    await expect(abierto.getByLabel('Unidad')).toHaveValue('días')
    await abierto.getByLabel('Entonces pasa a').selectOption({ label: 'ACT-05 · Registrar partidas conciliatorias' })
    await expect(eventos.locator('.ev__txt')).toContainText(['Si en 3 días no ha terminado, se detiene y pasa a ACT-05 «Registrar partidas conciliatorias».'])
    await expect.poll(async () => (await act('a_investigar')).eventos.find(e => e.tipo === 'limite'))
      .toMatchObject({ momento: 'durante', n: 3, unidad: 'días', destino: 'a_registrar', interrumpe: true })
    await expect(eventos.locator('.ficha__sn')).toHaveText('2 eventos · se repite')
    await abierto.getByRole('button', { name: 'Listo' }).click()
    await expect(eventos.locator('.ev--abierto')).toHaveCount(0)

    // Una espera antes de empezar: «+ Espera» pregunta qué se espera.
    await eventos.getByRole('button', { name: '+ Espera' }).first().click()
    const menu = eventos.getByRole('group', { name: '¿Qué espera?' })
    await expect(menu.getByRole('button', { name: 'Espera un tiempo' })).toBeFocused()
    await menu.getByRole('button', { name: 'Espera un tiempo' }).click()
    await expect(eventos.getByRole('button', { name: '+ Espera' }).first()).toBeFocused()
    await eventos.locator('.ev--abierto').getByLabel('Cuánto').fill('2')
    await eventos.locator('.ev--abierto').getByLabel('Cuánto').press('Tab')
    await expect(eventos.locator('.ev__txt').first()).toHaveText('Antes de empezar espera 2 h.')

    await eventos.getByRole('button', { name: '+ Espera' }).first().click()
    await menu.getByRole('button', { name: 'Cancelar' }).click()
    await expect(menu).toHaveCount(0)
    await expect(eventos.getByRole('button', { name: '+ Espera' }).first()).toBeFocused()

    // Todos a la vez: la frase del ciclo cambia.
    await eventos.getByRole('button', { name: 'Todos a la vez' }).click()
    await expect(eventos.locator('.ciclo > .campo__ayuda')).toContainText('Se hace por cada partida sin cruce, todos a la vez.')
    await expect.poll(async () => (await act('a_investigar')).ciclo).toEqual({ tipo: 'porCada', condicion: 'partida sin cruce', paralelo: true })

    // Quitar el límite.
    await eventos.locator('.ev').filter({ hasText: 'Si en 3 días' }).getByRole('button', { name: 'Quitar' }).click()
    await expect.poll(async () => (await act('a_investigar')).eventos.map(e => e.tipo)).toEqual(['mensaje', 'tiempo'])
  })

  test('F4 sin archivos · «+ Adjuntar formato» guarda nombre, código, versión y enlace, y reutiliza uno ya registrado', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await expect(formatos.locator('.fmt__nom')).toHaveText(['FT-CON-01 Formato de conciliación bancaria · v3'])
    await expect(formatos.locator('.fmt__meta')).toHaveText(['Sin archivo adjunto'])
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    await expect(form.getByLabel('Nombre del formato')).toBeFocused()
    await form.getByRole('button', { name: 'Guardar formato' }).click()
    await expect(formatos.getByRole('status')).toHaveText('Escribe el nombre del formato.')
    await form.getByLabel('Nombre del formato').fill('Lista de chequeo del cierre')
    await form.getByLabel('Código').fill('FT-CON-03')
    await form.getByLabel('Versión').fill('1')
    await form.getByLabel('Enlace (opcional)').fill('https://intranet.ejemplo.test/ft-con-03')
    await form.getByRole('button', { name: 'Guardar formato' }).click()
    await expect(form).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toBeFocused()
    await expect(formatos.locator('.fmt__nom')).toHaveText(['FT-CON-01 Formato de conciliación bancaria · v3', 'FT-CON-03 Lista de chequeo del cierre · v1'])
    await expect(formatos.locator('.fmt__meta')).toHaveText(['Sin archivo adjunto', 'Enlace'])
    await expect(formatos.getByRole('link', { name: 'Abrir enlace' })).toHaveAttribute('href', 'https://intranet.ejemplo.test/ft-con-03')
    await expect(formatos.getByRole('button', { name: 'Descargar' })).toHaveCount(0)
    await expect(formatos.locator('.ficha__sn')).toHaveText('2 formatos')
    await expect.poll(async () => (await act('a_revisar')).formatos.map(f => [f.codigo, f.nombre, f.version, f.enlace, f.archivo]))
      .toEqual([['FT-CON-01', 'Formato de conciliación bancaria', '3', null, null], ['FT-CON-03', 'Lista de chequeo del cierre', '1', 'https://intranet.ejemplo.test/ft-con-03', null]])

    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await expect(form).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toBeFocused()

    // Uno ya registrado en otra actividad.
    await formatos.getByLabel('Usar un formato ya registrado').selectOption({ label: 'FT-CON-02 · Registro de partidas conciliatorias' })
    await expect(formatos.locator('.fmt__nom')).toHaveCount(3)
    await expect.poll(async () => (await act('a_revisar')).formatos.map(f => f.codigo)).toEqual(['FT-CON-01', 'FT-CON-03', 'FT-CON-02'])
    await formatos.locator('.fmt').filter({ hasText: 'FT-CON-01' }).getByRole('button', { name: 'Quitar' }).click()
    await expect.poll(async () => (await act('a_revisar')).formatos.map(f => f.codigo)).toEqual(['FT-CON-03', 'FT-CON-02'])
  })

  test('F4 · «+ Adjuntar formato» sube formato.xlsx con FT-CON-03, y «Descargar» baja el mismo archivo con su nombre', async ({ page }) => {
    const bytes = readFileSync(FORMATO)
    const n = vigilarSubidas(page)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    const zona = form.locator('.fmt-drop')
    await expect(zona).toHaveText('Suelta aquí el archivo o elige uno (hasta 25 MB). También puedes dejar solo un enlace.')
    await elegir(form, FORMATO)
    await expect(zona).toHaveText('formato.xlsx · 2 KB Cambiar')
    // «elige uno» se fue con la subida: el foco pasa a «Cambiar», no al body.
    await expect(form.getByRole('button', { name: 'Cambiar' })).toBeFocused()
    // Como en el prototipo, el nombre del archivo sin extensión llena «Nombre del formato» si está vacío.
    await expect(form.getByLabel('Nombre del formato')).toHaveValue('formato')
    await form.getByLabel('Nombre del formato').fill('Lista de chequeo del cierre')
    await form.getByLabel('Código').fill('FT-CON-03')
    await form.getByRole('button', { name: 'Guardar formato' }).click()
    await expect(form).toHaveCount(0)
    await expect(formatos.locator('.fmt__nom')).toHaveText(['FT-CON-01 Formato de conciliación bancaria · v3', 'FT-CON-03 Lista de chequeo del cierre'])
    await expect(formatos.locator('.fmt__meta')).toHaveText(['Sin archivo adjunto', 'formato.xlsx · 2 KB'])

    // En el documento: la referencia al objeto, no el archivo.
    await expect.poll(async () => (await act('a_revisar')).formatos.length).toBe(2)
    const archivo = (await act('a_revisar')).formatos[1].archivo!
    expect(archivo).toEqual({ id: expect.stringMatching(/^ar_/), path: expect.stringMatching(RE_RUTA), nombre: 'formato.xlsx', tipo: XLSX, tamano: bytes.length })
    expect(archivo.path.startsWith(`procesos/${id}/`)).toBe(true)
    // En el bucket: ese objeto, con su content-type y su tamaño.
    expect(await archivosE2E(id!)).toEqual([{ path: archivo.path, tipo: XLSX, tamano: bytes.length }])
    expect(n.puts).toBe(1)

    // «Descargar» baja el mismo archivo, con el nombre original; el foco se queda en el botón.
    const fila = formatos.locator('.fmt').filter({ hasText: 'FT-CON-03' })
    const descargar = fila.getByRole('button', { name: 'Descargar' })
    await expect(formatos.locator('.fmt').filter({ hasText: 'FT-CON-01' }).getByRole('button', { name: 'Descargar' })).toHaveCount(0)
    const [bajada] = await Promise.all([page.waitForEvent('download'), descargar.click()])
    expect(bajada.suggestedFilename()).toBe('formato.xlsx')
    expect(readFileSync(await bajada.path())).toEqual(bytes)
    await expect(descargar).toBeFocused()
    await expect(formatos.getByRole('status')).toHaveCount(0)
  })

  test('F4 · mientras sube no se sube otro ni se guarda; «Cambiar» sube un objeto nuevo; un .svg va como octet-stream', async ({ page }) => {
    const n = vigilarSubidas(page)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    const zona = form.locator('.fmt-drop')
    const ret = await retenerSubidas(page)
    await elegir(form, { name: 'dibujo.svg', mimeType: 'image/svg+xml', buffer: SVG })
    await expect.poll(() => ret.retenidas).toBe(1)
    await expect(formatos.getByRole('status')).toHaveText('Guardando «dibujo.svg»…')
    // En vuelo: «elige uno» y «Guardar formato» quedan apagados sin soltar el foco, y soltar otro no hace nada.
    const elige = form.getByRole('button', { name: 'elige uno' })
    await expect(elige).toHaveAttribute('aria-disabled', 'true')
    await expect(elige).toBeFocused()
    await expect(form.getByRole('button', { name: 'Guardar formato' })).toHaveAttribute('aria-disabled', 'true')
    await form.getByLabel('Nombre del formato').fill('Plantilla del cierre')
    await form.getByRole('button', { name: 'Guardar formato' }).click({ force: true })
    await expect(form).toHaveCount(1)
    await soltarArchivo(formatos, 'otro.pdf', Buffer.from('%PDF-1.4'), 'application/pdf')
    let abrioSelector = false
    page.once('filechooser', () => { abrioSelector = true })
    await elige.click({ force: true })
    ret.soltar()
    await expect(zona).toHaveText('dibujo.svg · 1 KB Cambiar')
    expect(abrioSelector).toBe(false)
    expect(n.puts).toBe(1)
    // Lo escrito durante la subida se queda.
    await expect(form.getByLabel('Nombre del formato')).toHaveValue('Plantilla del cierre')
    // El SVG no se guarda como algo que el navegador pinte: octet-stream.
    const [svg] = await archivosE2E(id!)
    expect(svg.tipo).toBe('application/octet-stream')

    // «Cambiar» vuelve a la zona (el foco a «elige uno») y el archivo nuevo es un objeto nuevo: el anterior no se toca.
    await form.getByRole('button', { name: 'Cambiar' }).click()
    await expect(zona).toContainText('Suelta aquí el archivo o elige uno')
    await expect(elige).toBeFocused()
    await elegir(form, FORMATO)
    await expect(zona).toHaveText('formato.xlsx · 2 KB Cambiar')
    await expect(form.getByRole('button', { name: 'Cambiar' })).toBeFocused()
    await form.getByRole('button', { name: 'Guardar formato' }).click()
    await expect(form).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toBeFocused()
    await expect.poll(async () => (await act('a_revisar')).formatos.length).toBe(2)
    const archivo = (await act('a_revisar')).formatos[1].archivo!
    expect([archivo.nombre, archivo.tipo]).toEqual(['formato.xlsx', XLSX])
    const objetos = await archivosE2E(id!)
    expect(objetos.map(o => o.path).sort()).toEqual([svg.path, archivo.path].sort())
    expect(archivo.path).not.toBe(svg.path)
    expect(n.puts).toBe(2)
    if (idDeAccion('urlSubidaAction')) expect(n.firmas).toBe(2)

    // «Quitar» lo quita del documento; el archivo se queda en el bucket (escritura única, §4.4).
    await formatos.locator('.fmt').filter({ hasText: 'Plantilla del cierre' }).getByRole('button', { name: 'Quitar' }).click()
    await expect.poll(async () => (await act('a_revisar')).formatos.length).toBe(1)
    expect(await archivosE2E(id!)).toHaveLength(2)
  })

  test('F4 · mientras sube, lo que se apaga dice por qué, y «Descargar» otro formato no borra «Guardando…»', async ({ page }) => {
    const bytes = readFileSync(FORMATO)
    const d = await doc()
    const path = await subirArchivoE2E(id!, 'formato.xlsx', bytes, XLSX)
    d.versiones.asis.actividades.a_revisar.formatos[0].archivo = { id: 'ar_e2e', path, nombre: 'Conciliación marzo.xlsx', tipo: XLSX, tamano: bytes.length }
    await escribirDocumentoE2E(id!, d)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    const ret = await retenerSubidas(page)
    await elegir(form, FORMATO)
    await expect.poll(() => ret.retenidas).toBe(1)
    const guardando = 'Guardando «formato.xlsx»…'
    await expect(formatos.getByRole('status')).toHaveText(guardando)
    // Apagados como en un tope (F4, Task 4.13): `aria-disabled`, el motivo en `title` y ligado con `aria-describedby`.
    await apagado(form.getByRole('button', { name: 'elige uno' }), guardando)
    await apagado(form.getByRole('button', { name: 'Guardar formato' }), guardando)
    // Bajar otro formato mientras tanto: baja, y el aviso sigue diciendo que se guarda.
    const descargar = formatos.locator('.fmt').filter({ hasText: 'FT-CON-01' }).getByRole('button', { name: 'Descargar' })
    const [bajada] = await Promise.all([page.waitForEvent('download'), descargar.click()])
    expect(bajada.suggestedFilename()).toBe('Conciliación marzo.xlsx')
    await expect(formatos.getByRole('status')).toHaveText(guardando)
    await apagado(form.getByRole('button', { name: 'Guardar formato' }), guardando)
    ret.soltar()
    await expect(form.locator('.fmt-drop')).toHaveText('formato.xlsx · 2 KB Cambiar')
    await expect(formatos.getByRole('status')).toHaveCount(0)
    await expect(form.getByRole('button', { name: 'Guardar formato' })).not.toHaveAttribute('aria-disabled')
    await expect(form.getByRole('button', { name: 'Guardar formato' })).not.toHaveAttribute('title')

    // Soltar otro con el archivo ya puesto: mientras sube, «Cambiar» también se apaga y dice por qué.
    await page.unrouteAll({ behavior: 'wait' })
    const otra = await retenerSubidas(page)
    await soltarArchivo(formatos, 'otro.pdf', Buffer.from('%PDF-1.4'), 'application/pdf')
    await expect.poll(() => otra.retenidas).toBe(1)
    await apagado(form.getByRole('button', { name: 'Cambiar' }), 'Guardando «otro.pdf»…')
    otra.soltar()
    await expect(form.locator('.fmt-drop')).toHaveText(/^otro\.pdf · \d+ KB Cambiar$/)
    await expect(form.getByRole('button', { name: 'Cambiar' })).not.toHaveAttribute('aria-disabled')
  })

  test('F4 · si pedir la subida falla con algo que no es la red, no se queda en «Guardando…»', async ({ page }) => {
    const accion = idDeAccion('urlSubidaAction')
    test.skip(!accion, 'sin manifiesto del build (correr contra `next start`)')
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    // La acción responde un 500: el cliente de Next lo rechaza con un Error que no es un corte de red.
    await page.route(u => u.pathname === `/procesos/${id}`, r => (r.request().method() === 'POST' && r.request().headers()['next-action'] === accion
      ? r.fulfill({ status: 500, contentType: 'text/plain', body: 'falla de prueba' }) : r.fallback()))
    await elegir(form, FORMATO)
    await expect(formatos.getByRole('status')).toHaveText('No se pudo subir «formato.xlsx». Vuelve a intentarlo.')
    await expect(form.getByRole('button', { name: 'elige uno' })).not.toHaveAttribute('aria-disabled')
    expect(await archivosE2E(id!)).toEqual([])
    // La excepción no se traga (la de la sesión caducada tiene que llegar a Next): sale como error de la página.
    await expect.poll(() => errores.some(e => /falla de prueba/.test(e))).toBe(true)
    errores = errores.filter(e => !/falla de prueba|status of 500/.test(e))
  })

  test('F4 · soltar un archivo sobre «Formatos y adjuntos» abre el formulario con él', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-05 · Registrar partidas conciliatorias')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await soltarArchivo(formatos, 'formato.xlsx', readFileSync(FORMATO), XLSX, { soloEncima: true })
    await expect(formatos).toHaveClass(/ficha__sec--sobre/)
    await formatos.dispatchEvent('dragleave')
    await expect(formatos).not.toHaveClass(/ficha__sec--sobre/)
    await soltarArchivo(formatos, 'formato.xlsx', readFileSync(FORMATO), XLSX)
    await expect(formatos).not.toHaveClass(/ficha__sec--sobre/)
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    await expect(form.locator('.fmt-drop')).toHaveText('formato.xlsx · 2 KB Cambiar')
    await expect(form.getByLabel('Nombre del formato')).toHaveValue('formato')
    // «Cancelar» lo descarta: el documento no cambia, y el foco vuelve a «+ Adjuntar formato».
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await expect(form).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toBeFocused()
    expect((await act('a_registrar')).formatos.every(f => f.archivo === null)).toBe(true)

    // «Cancelar» con la subida en vuelo la descarta: al volver no reabre el formulario.
    const ret = await retenerSubidas(page)
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    await elegir(form, FORMATO)
    await expect.poll(() => ret.retenidas).toBe(1)
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await expect(form).toHaveCount(0)
    await expect(formatos.getByRole('status')).toHaveCount(0)
    // La respuesta del PUT tiene que llegar a la página (no solo el objeto al bucket) antes de mirar que no reabrió,
    // y la página, tener tiempo de atenderla (fix round 1, M7b).
    const put = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/storage/v1/object/upload/sign/kaze-captura/'))
    ret.soltar()
    expect((await put).ok()).toBe(true)
    await page.waitForTimeout(500)
    await expect.poll(async () => (await archivosE2E(id!)).length).toBe(2)
    await expect(form).toHaveCount(0)
    await expect(formatos.getByRole('status')).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toBeFocused()
  })

  test('F4 · «Cancelar» suelta la subida en vuelo: se puede subir otro, y la descartada, al volver, no toca la nueva', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-05 · Registrar partidas conciliatorias')
    const formatos = seccion(page, 'Formatos y adjuntos')
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    const putA = await retenerSubidas(page)
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    await elegir(form, FORMATO)
    await expect.poll(() => putA.retenidas).toBe(1)
    await form.getByRole('button', { name: 'Cancelar' }).click()
    await expect(form).toHaveCount(0)
    // Ya no hay nada que esperar: «elige uno» no está apagado y sube otro (su PUT, retenido aparte).
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    await expect(form.getByRole('button', { name: 'elige uno' })).not.toHaveAttribute('aria-disabled')
    const putB = await retenerSubidas(page)
    await elegir(form, { name: 'otro.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') })
    await expect.poll(() => putB.retenidas).toBe(1)
    await expect(formatos.getByRole('status')).toHaveText('Guardando «otro.pdf»…')
    // Vuelve la descartada: no entra, y la nueva sigue en vuelo (sus guardias y su aviso siguen ahí).
    const respuestaA = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/storage/v1/object/upload/sign/kaze-captura/'))
    putA.soltar()
    expect((await respuestaA).ok()).toBe(true)
    await page.waitForTimeout(500)
    await expect(formatos.getByRole('status')).toHaveText('Guardando «otro.pdf»…')
    await apagado(form.getByRole('button', { name: 'elige uno' }), 'Guardando «otro.pdf»…')
    putB.soltar()
    await expect(form.locator('.fmt-drop')).toHaveText(/^otro\.pdf · \d+ KB Cambiar$/)
    await expect(formatos.getByRole('status')).toHaveCount(0)
    // Las dos llegaron al bucket; la descartada queda huérfana (§4.4).
    await expect.poll(async () => (await archivosE2E(id!)).length).toBe(2)
  })

  test('F4 · un archivo de más de 25 MB no se sube: lo dice con el copy del prototipo', async ({ page }) => {
    const n = vigilarSubidas(page)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    await elegir(form, { name: 'grande.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(26 * 1024 * 1024) })
    await expect(formatos.getByRole('status')).toHaveText('«grande.pdf» pesa 26,0 MB: el límite es 25 MB.')
    await expect(form.locator('.fmt-drop')).toContainText('Suelta aquí el archivo o elige uno')
    await expect(form.getByRole('button', { name: 'elige uno' })).toBeFocused()
    expect(n).toEqual({ puts: 0, firmas: 0 })
    expect(await archivosE2E(id!)).toEqual([])
  })

  test('urlSubidaAction: el servidor también rechaza más de 25 MB y lo que no es un tamaño', async ({ page }) => {
    const accion = idDeAccion('urlSubidaAction')
    test.skip(!accion, 'sin manifiesto del build (correr contra `next start`)')
    const llamar = async (args: unknown[]) => {
      const r = await page.request.post(`/procesos/${id}`, {
        headers: { 'next-action': accion!, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component' }, data: JSON.stringify(args),
      })
      expect(r.status()).toBe(200)
      return r.text()
    }
    const grande = await llamar([id, 'grande.pdf', 26 * 1024 * 1024])
    expect(grande).toContain('«grande.pdf» pesa 26,0 MB: el límite es 25 MB.')
    expect(grande).not.toContain('signedUrl')
    expect(await llamar([id, 'justo.pdf', MAX_ARCHIVO])).toContain('signedUrl')
    for (const t of [-1, 1.5, '10', null]) expect(await llamar([id, 'x.pdf', t])).toContain('Datos inválidos')
    expect(await llamar(['no-es-uuid', 'x.pdf', 10])).toContain('Datos inválidos')
    // Firmar no crea el objeto.
    expect(await archivosE2E(id!)).toEqual([])
  })

  test('F4 · en una versión en revisión no se adjunta, cambia ni quita, pero sí se descarga', async ({ page }) => {
    const bytes = readFileSync(FORMATO)
    const d = await doc()
    const path = await subirArchivoE2E(id!, 'formato.xlsx', bytes, XLSX)
    d.versiones.asis.actividades.a_revisar.formatos[0].archivo = { id: 'ar_e2e', path, nombre: 'Conciliación marzo.xlsx', tipo: XLSX, tamano: bytes.length }
    await escribirDocumentoE2E(id!, d)
    await enviarARevisionE2E(id!)
    const n = vigilarSubidas(page)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await expect(formatos.locator('.fmt__meta')).toHaveText(['Conciliación marzo.xlsx · 2 KB'])
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: 'Quitar' })).toHaveCount(0)
    await soltarArchivo(formatos, 'otro.xlsx', bytes, XLSX)
    await expect(formatos).not.toHaveClass(/ficha__sec--sobre/)
    await expect(formatos.getByRole('form', { name: 'Adjuntar formato' })).toHaveCount(0)
    const [bajada] = await Promise.all([page.waitForEvent('download'), formatos.getByRole('button', { name: 'Descargar' }).click()])
    expect(bajada.suggestedFilename()).toBe('Conciliación marzo.xlsx')
    expect(readFileSync(await bajada.path())).toEqual(bytes)
    expect(n).toEqual({ puts: 0, firmas: 0 })
    expect(await archivosE2E(id!)).toHaveLength(1)
  })

  test('F4 · si la versión se bloquea con el formulario abierto, el formato no entra', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    await elegir(form, FORMATO)
    await expect(form.locator('.fmt-drop')).toHaveText('formato.xlsx · 2 KB Cambiar')
    await form.getByLabel('Código').fill('FT-CON-03')
    // Otra persona la envió a revisión sin que este editor lo sepa todavía.
    await abrirSolicitudSinRevE2E(id!)
    await form.getByRole('button', { name: 'Guardar formato' }).click()
    await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
    await expect(formatos.locator('.fmt__nom')).toHaveText(['FT-CON-01 Formato de conciliación bancaria · v3'])
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toHaveCount(0)
    expect((await act('a_revisar')).formatos.map(f => f.codigo)).toEqual(['FT-CON-01'])
  })

  test('F4 · una subida en vuelo cuando la versión se bloquea no escribe en ella, y lo dice', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click()
    const form = formatos.getByRole('form', { name: 'Adjuntar formato' })
    const ret = await retenerSubidas(page)
    await elegir(form, FORMATO)
    await expect.poll(() => ret.retenidas).toBe(1)
    // Otra persona la envía a revisión; el editor se entera al guardar otro campo.
    await abrirSolicitudSinRevE2E(id!)
    await page.getByLabel('Departamento', { exact: true }).fill('Tesorería')
    await page.getByLabel('Departamento', { exact: true }).press('Tab')
    await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
    await expect(form).toHaveCount(0)
    ret.soltar()
    await expect(formatos.getByRole('status')).toHaveText('Esta versión está en revisión: crea una versión nueva para editarla.')
    await expect(form).toHaveCount(0)
    await expect(formatos.locator('.fmt__nom')).toHaveText(['FT-CON-01 Formato de conciliación bancaria · v3'])
    expect((await act('a_revisar')).formatos.map(f => f.archivo)).toEqual([null])
  })

  test('F5 · la decisión se captura al final de la ficha de su origen', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const secciones = await ficha(page).locator('.ficha__secciones > section').evaluateAll(els => els.map(e => e.getAttribute('aria-label')))
    expect(secciones.slice(-3)).toEqual(['Eventos y ciclo', 'Decisión', 'Así se lee en el procedimiento'])
    const decision = seccion(page, 'Decisión')
    await expect(decision.locator('.kz-dec__q')).toHaveText(['¿La jefe aprueba la conciliación?'])
    await expect(decision.locator('.ficha__st')).toHaveText('Decisión después de esta actividad')

    // Una actividad sin decisión: se agrega desde su ficha.
    await irA(page, 'ACT-05 · Registrar partidas conciliatorias')
    await expect(decision.locator('.ficha__sn')).toHaveText('ninguna')
    await expect(decision).toContainText('¿Después de esta actividad el camino se divide? Escríbelo como pregunta: «¿La solicitud está completa?». Kaze elige la compuerta.')
    await decision.getByRole('button', { name: '+ Agregar decisión' }).click()
    const editor = decision.getByRole('form', { name: 'Editar decisión' })
    await expect(editor.getByLabel('¿Qué se decide?')).toBeFocused()
    await editor.getByRole('button', { name: 'Guardar decisión' }).click()
    await expect(editor.locator('.kz-field__error')).toHaveText('Escribe la pregunta que se decide.')
    await editor.getByLabel('¿Qué se decide?').fill('¿Hay partidas de más de 90 días?')
    await editor.getByLabel('¿Qué se decide?').press('Tab')
    await expect(editor.getByLabel('¿Después de qué actividad?')).toHaveValue('a_registrar')
    const condiciones = editor.getByRole('textbox', { name: 'Condición' })
    await condiciones.nth(0).fill('No'); await condiciones.nth(0).press('Tab')
    await editor.getByRole('combobox', { name: 'Siguiente actividad' }).nth(0).selectOption({ label: 'ACT-06 · Revisar y aprobar la conciliación' })
    await condiciones.nth(1).fill('Sí'); await condiciones.nth(1).press('Tab')
    await editor.getByRole('combobox', { name: 'Siguiente actividad' }).nth(1).selectOption({ label: 'Termina el proceso' })
    await editor.getByRole('combobox', { name: 'Tipo de salida' }).nth(1).selectOption({ label: 'Excepción' })
    await editor.getByRole('button', { name: 'Guardar decisión' }).click()
    await expect(editor).toHaveCount(0)
    // Guardada la nueva, el foco va a su «Editar» (ya no hay «+ Agregar decisión»).
    await expect(decision.getByRole('button', { name: 'Editar' })).toBeFocused()
    await expect(decision.locator('.kz-dec__q')).toHaveText(['¿Hay partidas de más de 90 días?'])
    await expect(decision.locator('.ficha__sn')).toHaveText('')
    await expect.poll(async () => (await asis()).decisiones.find(d => d.origen === 'a_registrar')).toMatchObject({
      pregunta: '¿Hay partidas de más de 90 días?', tipo: 'exclusiva', estado: 'confirmado', contexto: { faseOrigen: 'f_cuadre' }, aceptados: [],
      salidas: [{ condicion: 'No', destino: 'a_revisar', porDefecto: true, clase: null }, { condicion: 'Sí', destino: '__fin', porDefecto: false, clase: 'excepcion' }],
    })
    // Editar y eliminar.
    await decision.getByRole('button', { name: 'Editar' }).click()
    await editor.getByRole('radio', { name: 'Uno o varios, según el caso' }).check()
    await editor.getByRole('button', { name: 'Guardar decisión' }).click()
    await expect.poll(async () => (await asis()).decisiones.find(d => d.origen === 'a_registrar')?.tipo).toBe('inclusiva')
    await expect(decision.getByRole('button', { name: 'Editar' })).toBeFocused()
    await decision.getByRole('button', { name: 'Editar' }).click()
    await editor.getByRole('button', { name: 'Cancelar' }).click()
    await expect(editor).toHaveCount(0)
    await expect(decision.getByRole('button', { name: 'Editar' })).toBeFocused()

    // Cancelar una nueva devuelve el foco a «+ Agregar decisión».
    await irA(page, 'ACT-07 · Enviar informe de conciliación al cliente')
    await decision.getByRole('button', { name: '+ Agregar decisión' }).click()
    await editor.getByRole('button', { name: 'Cancelar' }).click()
    await expect(editor).toHaveCount(0)
    await expect(decision.getByRole('button', { name: '+ Agregar decisión' })).toBeFocused()

    // Enter en «¿Qué se decide?» guarda el campo y la decisión a la vez, con la pregunta recién escrita.
    await decision.getByRole('button', { name: '+ Agregar decisión' }).click()
    await editor.getByLabel('¿Qué se decide?').fill('¿El cliente pidió el informe en PDF?')
    await editor.getByLabel('¿Qué se decide?').press('Enter')
    await expect(editor).toHaveCount(0)
    await expect(decision.locator('.kz-dec__q')).toHaveText(['¿El cliente pidió el informe en PDF?'])
    await expect.poll(async () => (await asis()).decisiones.find(d => d.origen === 'a_enviar')?.pregunta).toBe('¿El cliente pidió el informe en PDF?')
  })

  test('quitar un evento o un formato y eliminar la decisión no sueltan el foco (Task 4.13)', async ({ page }) => {
    const enfocadoDentro = (zona: Locator) => zona.evaluate(z => z.contains(document.activeElement) && document.activeElement !== document.body)
    // «Eliminar decisión» sale cuando la decisión hay que revisarla: la de ACT-06 apunta a una actividad que ya no existe.
    const d = await doc()
    const dec = d.versiones.asis.decisiones.find(x => x.origen === 'a_revisar')
    if (!dec) throw new Error('Sin la decisión de ACT-06')
    dec.salidas[0].destino = 'a_ya_no_existe'
    await escribirDocumentoE2E(id!, d)
    await abrirCaracterizar(page)
    // Eventos: con dos en «Mientras se hace», quitar el primero deja el foco en el siguiente; quitar el último, en el
    // primer «+ …» de la columna.
    await irA(page, 'ACT-04 · Investigar diferencias')
    const eventos = seccion(page, 'Eventos y ciclo')
    await eventos.getByRole('button', { name: '+ Límite de tiempo' }).click()
    await eventos.getByRole('button', { name: '+ Error' }).click()
    const durante = eventos.locator('.evs__col').filter({ has: page.getByRole('heading', { name: 'Mientras se hace' }) })
    await expect(durante.locator('.ev')).toHaveCount(2)
    await durante.locator('.ev').first().getByRole('button', { name: 'Quitar' }).click()
    await expect(durante.locator('.ev')).toHaveCount(1)
    expect(await enfocadoDentro(durante.locator('.ev'))).toBe(true)
    await page.keyboard.press('Tab')   // del «Editar»/«Listo» al «Quitar» del que queda
    await expect(durante.locator('.ev').getByRole('button', { name: 'Quitar' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(durante.locator('.ev')).toHaveCount(0)
    await expect(durante.getByRole('button', { name: '+ Límite de tiempo' })).toBeFocused()
    await expect.poll(async () => (await act('a_investigar')).eventos.map(e => e.tipo)).toEqual(['mensaje'])

    // Formatos: igual, el siguiente de la lista o, sin ninguno, «+ Adjuntar formato».
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await formatos.getByLabel('Usar un formato ya registrado').selectOption({ label: 'FT-CON-02 · Registro de partidas conciliatorias' })
    await expect(formatos.locator('.fmt')).toHaveCount(2)
    await formatos.locator('.fmt').first().getByRole('button', { name: 'Quitar' }).click()
    await expect(formatos.locator('.fmt')).toHaveCount(1)
    expect(await enfocadoDentro(formatos.locator('.fmt'))).toBe(true)
    await formatos.locator('.fmt').getByRole('button', { name: 'Quitar' }).click()
    await expect(formatos.locator('.fmt')).toHaveCount(0)
    await expect(formatos.getByRole('button', { name: '+ Adjuntar formato' })).toBeFocused()

    // Decisión: cancelar la confirmación vuelve a «Eliminar decisión»; eliminarla, a «+ Agregar decisión».
    const decision = seccion(page, 'Decisión')
    await decision.getByRole('button', { name: 'Eliminar decisión' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
    await expect(decision.getByRole('button', { name: 'Eliminar decisión' })).toBeFocused()
    await page.keyboard.press('Enter')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
    await expect(decision.getByRole('button', { name: '+ Agregar decisión' })).toBeFocused()
    await expect.poll(async () => (await asis()).decisiones.filter(x => x.origen === 'a_revisar')).toEqual([])
  })

  test('en «Decisión por ubicar», cancelar la confirmación de eliminarla devuelve el foco a «Eliminar decisión» (Task 4.13)', async ({ page }) => {
    const d = await doc()
    d.versiones.asis.decisiones[0].origen = null
    d.versiones.asis.decisiones[0].contexto = { faseOrigen: null }
    // Y una salida a una actividad que ya no existe: así hay que revisarla y sale «Eliminar decisión».
    d.versiones.asis.decisiones[0].salidas[0].destino = 'a_ya_no_existe'
    await escribirDocumentoE2E(id!, d)
    await page.goto(`/procesos/${id}`)
    await page.getByRole('button', { name: '1 decisión sin actividad de origen: ubícala.' }).click()
    await expect(page.locator('.ficha__cod')).toHaveText('Decisión por ubicar')
    await page.getByRole('button', { name: 'Eliminar decisión' }).click()
    await expect(page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' })).toBeFocused()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancelar' }).click()
    await expect(page.getByRole('button', { name: 'Eliminar decisión' })).toBeFocused()
    // Eliminarla vuelve a la ficha de una actividad (el panel se va): el foco, a su nombre (fix round 1).
    await page.keyboard.press('Enter')
    await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar' }).click()
    await expect(ficha(page).getByLabel('Nombre (verbo + objeto)')).toBeFocused()
  })

  test('«← Anterior» y «Siguiente →» no sueltan el foco al llegar a un extremo (fix round 1)', async ({ page }) => {
    await abrirCaracterizar(page)
    const nav = page.locator('.ficha-nav')
    const ant = nav.getByRole('button', { name: '← Anterior' })
    const sig = nav.getByRole('button', { name: 'Siguiente →' })
    // En la primera, «← Anterior» se apaga sin `disabled`: se puede enfocar y no hace nada.
    await expect(ant).toHaveAttribute('aria-disabled', 'true')
    await expect(ant).not.toHaveAttribute('disabled')
    const primera = await titulo(page).textContent()
    await sig.click()
    await expect(titulo(page)).not.toHaveText(primera!)
    await ant.click()
    await expect(titulo(page)).toHaveText(primera!)
    await expect(ant).toBeFocused()
    await expect(ant).toHaveAttribute('aria-disabled', 'true')
    await ant.click({ force: true })
    await expect(titulo(page)).toHaveText(primera!)
    // Abajo, el «← Anterior» desaparece en la primera: el foco pasa al de al lado.
    await sig.click()
    await page.locator('.ficha-pie__b').filter({ hasText: '← Anterior' }).click()
    await expect(titulo(page)).toHaveText(primera!)
    await expect(page.locator('.ficha-pie__b--sig')).toBeFocused()
    // Y arriba, «Siguiente →» al llegar a la última.
    const rotulos = await page.locator('#ficha-ir option').allTextContents()
    await irA(page, rotulos[rotulos.length - 2])
    await sig.click()
    await expect(sig).toBeFocused()
    await expect(sig).toHaveAttribute('aria-disabled', 'true')
    await expect(sig).not.toHaveAttribute('disabled')
  })

  test('«Eliminar actividad» y «Quitar» una salida no sueltan el foco (fix round 1)', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-05 · Registrar partidas conciliatorias')
    const eliminar = ficha(page).getByRole('button', { name: 'Eliminar actividad' })
    await eliminar.click()
    const confirmar = page.getByRole('alertdialog')
    await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(confirmar).toHaveCount(0)
    await expect(eliminar).toBeFocused()
    // Eliminarla abre la siguiente con el foco en su nombre.
    await page.keyboard.press('Enter')
    await confirmar.getByRole('button', { name: 'Eliminar' }).click()
    await expect(titulo(page)).toHaveText((await asis()).actividades.a_revisar.nombre)
    await expect(ficha(page).getByLabel('Nombre (verbo + objeto)')).toBeFocused()

    // Las salidas de la decisión: «Quitar» deja el foco en la que ocupa su lugar y, sin ninguna, en «+ Salida».
    const decision = seccion(page, 'Decisión')
    await decision.getByRole('button', { name: 'Editar' }).click()
    const editor = decision.getByRole('form', { name: 'Editar decisión' })
    const quitar = editor.locator('table.salidas tbody').getByRole('button', { name: 'Quitar' })
    let n = await quitar.count()
    expect(n).toBeGreaterThanOrEqual(2)
    while (n > 0) {
      await quitar.first().click()
      n--
      await expect(quitar).toHaveCount(n)
      if (n > 0) await expect(quitar.first()).toBeFocused()
    }
    await expect(editor.getByRole('button', { name: '+ Salida' })).toBeFocused()
  })

  test('decisiones por ubicar: una sin origen se abre desde el aviso y se ubica después de una actividad', async ({ page }) => {
    const d = await doc()
    d.versiones.asis.decisiones[0].origen = null
    d.versiones.asis.decisiones[0].contexto = { faseOrigen: null }
    await escribirDocumentoE2E(id!, d)
    await page.goto(`/procesos/${id}`)
    await page.getByRole('button', { name: '1 decisión sin actividad de origen: ubícala.' }).click()
    await expect(page.locator('.ficha__cod')).toHaveText('Decisión por ubicar')
    await expect(titulo(page)).toHaveText('¿Cruzan todos los movimientos?')
    await expect(ficha(page)).toContainText('Aún no dice después de qué actividad ocurre.')
    if (conLista(page)) {
      await expect(lista(page).locator('.lf__i--dec')).toHaveText(/¿Cruzan todos los movimientos\?! Sin actividad de origen/)
      await expect(lista(page).locator('.lf__i--dec')).toHaveAttribute('aria-current', 'true')
    }
    await page.getByLabel('Ubicarla después de').selectOption({ label: 'ACT-03 · Ejecutar cuadre automático' })
    await expect.poll(async () => (await asis()).decisiones[0]).toMatchObject({ origen: 'a_cuadre', contexto: { faseOrigen: 'f_cuadre' }, aceptados: [] })
    await irA(page, 'ACT-03 · Ejecutar cuadre automático')
    await expect(seccion(page, 'Decisión').locator('.kz-dec__q')).toHaveText(['¿Cruzan todos los movimientos?'])
  })

  test('F6 · «Así se lee en el procedimiento»: texto propio que parte del automático, y vuelta al automático', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-04 · Investigar diferencias')
    await expect(page.getByLabel('Descripción', { exact: true })).toHaveValue(/^Revisa cada partida del reporte contra los soportes\./)
    await expect(relato(page).locator('.relato__t')).toHaveText('4. Investigar diferencias ACT-04')
    const antes = (await relato(page).locator('.relato').textContent())!.replace(/\s+/g, ' ').trim()
    await expect(relato(page).locator('.ficha__st')).toHaveText('Así se lee en el procedimiento')
    await relato(page).getByRole('button', { name: 'Escribir mi propio texto' }).click()
    const propio = relato(page).getByLabel('Tu texto para este paso')
    await expect(propio).toBeFocused()
    const semilla = await propio.inputValue()
    expect(semilla.length).toBeGreaterThan(20)
    expect(antes).toContain(semilla.slice(0, 20))
    await expect(relato(page).locator('.ficha__st')).toHaveText('Así se lee en el procedimientotexto propio')
    const PROPIO = 'El analista contable busca el origen de cada diferencia en el extracto y en el libro auxiliar'
    await propio.fill(PROPIO); await propio.press('Tab')
    await expect(relato(page).locator('.relato')).toContainText(PROPIO)
    await expect.poll(async () => (await act('a_investigar')).relato).toBe(PROPIO)
    // La descripción no se tocó.
    expect((await act('a_investigar')).descripcion).toMatch(/^Revisa cada partida/)

    await relato(page).getByRole('button', { name: 'Volver al texto automático' }).click()
    await expect(relato(page).getByLabel('Tu texto para este paso')).toHaveCount(0)
    await expect(relato(page).getByRole('button', { name: 'Escribir mi propio texto' })).toBeFocused()
    await expect.poll(async () => (await relato(page).locator('.relato').textContent())!.replace(/\s+/g, ' ').trim()).toBe(antes)
    await expect.poll(async () => (await act('a_investigar')).relato).toBeNull()
    await expect(relato(page).locator('.ficha__st')).toHaveText('Así se lee en el procedimiento')
  })

  test('F7 · desde el Resumen, «sin responsable» abre la ficha de la primera sin responsable y «sin fase» abre Listar', async ({ page }) => {
    await page.goto(`/procesos/${id}`)
    await page.getByRole('button', { name: /sin responsable confirmado/ }).click()
    await expect(paso(page, 'Caracterizar')).toHaveAttribute('aria-pressed', 'true')
    await expect(titulo(page)).toHaveText('Confirmar saldos con tesorería')
    await expect(page.locator('.ficha__cod')).toHaveText('Sin número')
    await page.getByRole('tab', { name: /^Resumen/ }).click()
    await page.getByRole('button', { name: /actividad sin fase/ }).click()
    await expect(paso(page, 'Listar y agrupar')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.kz-board--compacto')).toBeVisible()
  })

  test('la sugerencia de la IA se acepta o se descarta desde la ficha, y eliminar pide confirmación', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'Sin número · Confirmar saldos con tesorería')
    const cab = page.locator('.ficha__cab')
    await expect(cab.getByText('Propuesta por la IA', { exact: false })).toBeVisible()
    await expect(page.getByRole('group', { name: 'Estado', exact: true })).toHaveCount(0)
    await cab.getByRole('button', { name: 'Aceptar' }).click()
    await expect.poll(async () => (await act('a_tesoreria')).estado).toBe('confirmado')
    await expect(page.getByRole('group', { name: 'Estado', exact: true }).getByRole('button', { name: 'Confirmada' })).toHaveAttribute('aria-pressed', 'true')

    await irA(page, 'ACT-03 · Ejecutar cuadre automático')
    await page.getByRole('button', { name: 'Eliminar actividad' }).click()
    const confirmar = page.getByRole('alertdialog')
    await expect(confirmar).toHaveText(/Se eliminará\. 1 decisión la usa y pasará a «Revisar»\./)
    await confirmar.getByRole('button', { name: 'Eliminar' }).click()
    await expect(titulo(page)).toHaveText('Investigar diferencias')
    await expect.poll(async () => 'a_cuadre' in (await asis()).actividades).toBe(false)
  })
})

/* ESCENARIOS A4, en un proceso nuevo: en ACT-02 se sugiere como entrada el entregable de ACT-01. */
test('A4 · en un proceso nuevo, «Caracterizar» empieza por ACT-01 y en ACT-02 sugiere como entrada su entregable', async ({ page }) => {
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const nuevo = page.getByRole('dialog')
  nombreNuevo = `E2E · Ficha nueva ${Date.now()}`
  await nuevo.getByLabel('Nombre del proceso').fill(nombreNuevo)
  await nuevo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  await nuevo.getByRole('button', { name: 'Crear proceso' }).click()
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)
  id = /\/procesos\/([0-9a-f-]{36})/.exec(page.url())![1]

  await page.getByRole('tab', { name: /^Actividades/ }).click()
  await page.getByRole('button', { name: '+ Nueva fase' }).click()
  await page.getByRole('textbox', { name: 'Nombre de la nueva fase' }).fill('Recepción')
  await page.getByRole('textbox', { name: 'Nombre de la nueva fase' }).press('Enter')
  await page.getByRole('textbox', { name: 'Nombre de la nueva fase' }).press('Escape')
  const alta = page.getByRole('textbox', { name: 'Agregar actividad en Recepción' })
  for (const a of ['Recibir factura', 'Registrar radicado']) { await alta.fill(a); await alta.press('Enter') }
  await expect(page.locator('.kz-board [data-clave]')).toHaveCount(2)

  await paso(page, 'Caracterizar').click()
  await expect(titulo(page)).toHaveText('Recibir factura')
  await expect(page.locator('.ficha__cod')).toHaveText('ACT-01')
  await page.getByLabel('Responsable (rol)', { exact: true }).fill('Auxiliar de cuentas por pagar'); await page.getByLabel('Responsable (rol)', { exact: true }).press('Tab')
  await page.getByLabel('Entregable o resultado', { exact: true }).fill('Factura radicada'); await page.getByLabel('Entregable o resultado', { exact: true }).press('Tab')
  await pieSiguiente(page).click()
  await expect(titulo(page)).toHaveText('Registrar radicado')
  const sug = seccion(page, 'Entradas y entregable').locator('.sug')
  await expect(sug).toHaveText('↳Usar «Factura radicada» · entregable de ACT-01')
  // Y la del responsable, que suele repetirse.
  await expect(seccion(page, 'Básico').locator('.sug')).toHaveText('↳Usar «Auxiliar de cuentas por pagar» · responsable de ACT-01')
  await sug.click()
  await expect(page.getByLabel('Entradas requeridas', { exact: true })).toHaveValue('Factura radicada')
  await expect(seccion(page, 'Entradas y entregable').locator('.sug')).toHaveCount(0)
  await expect.poll(async () => { const m = await asis(); return Object.values(m.actividades).find(a => a.nombre === 'Registrar radicado')?.entradas }).toBe('Factura radicada')
})

/* Topes del documento (spec §5.3) en la ficha. */
test.describe('topes', () => {
  test.beforeEach(async ({}, info) => { id = await crearProcesoE2E(`E2E · Ficha topes ${info.project.name} ${Date.now()}`) })
  /** La semilla con `n` eventos de tipo «hito» en `clave`, `formatos` formatos en otra y `decisiones` en total. */
  async function semillaCon(op: { eventos?: [string, number]; formatos?: [string, number]; decisiones?: number }) {
    const d = await doc()
    const m = d.versiones.asis
    if (op.eventos) {
      const [k, n] = op.eventos
      const a = m.actividades[k]
      // Task 7.4b: los eventos que la semilla trae en otras actividades se quitan, para que cuenten solo los de esta (los
      // topes de la actividad, 10, y de la versión, 30, están cerca: así la prueba es del de la actividad).
      for (const x of Object.values(m.actividades)) if (x !== a) x.eventos = []
      for (let i = a.eventos.length; i < n; i++) a.eventos.push({ id: 'ex' + i, tipo: 'hito', momento: 'despues', texto: 'Hito ' + i, n: null, unidad: 'h', quien: null, externo: false, destino: null, interrumpe: true } satisfies Evento)
    }
    if (op.formatos) {
      const [k, n] = op.formatos
      const a = m.actividades[k]
      for (let i = a.formatos.length; i < n; i++) a.formatos.push({ id: 'fx' + i, nombre: 'Formato ' + i, codigo: 'FX-' + i, version: null, archivo: null, enlace: null })
    }
    for (let i = m.decisiones.length; i < (op.decisiones ?? 0); i++) {
      m.decisiones.push({ clave: 'dx' + i, pregunta: '¿Relleno ' + i + '?', origen: 'a_archivar', decide: null, tipo: 'exclusiva', estado: 'confirmado',
        salidas: [{ condicion: 'Sí', destino: '__fin', porDefecto: true, clase: null }], contexto: { faseOrigen: 'f_cierre' }, aceptados: [] })
    }
    await escribirDocumentoE2E(id!, d)
  }

  test('maxLength en los textos de la ficha, de los eventos, del formato, de la decisión y del texto propio', async ({ page }) => {
    await abrirCaracterizar(page)
    await irA(page, 'ACT-04 · Investigar diferencias')
    for (const r of ['Nombre (verbo + objeto)', 'Descripción', 'Responsable (rol)', 'Tiempo de proceso (h)', 'Fuente de la información', 'Reglas de negocio', '¿Por cada qué?'])
      await expect(page.getByLabel(r, { exact: true })).toHaveAttribute('maxlength', '50000')
    await page.locator('.ev').filter({ hasText: 'Respuesta del cliente' }).getByRole('button', { name: 'Editar' }).click()
    await expect(page.getByLabel('¿Qué llega?')).toHaveAttribute('maxlength', '50000')
    await expect(page.getByLabel('¿De quién?')).toHaveAttribute('maxlength', '50000')
    await seccion(page, 'Formatos y adjuntos').getByRole('button', { name: '+ Adjuntar formato' }).click()
    for (const r of ['Nombre del formato', 'Código', 'Versión', 'Enlace (opcional)'])
      await expect(seccion(page, 'Formatos y adjuntos').getByLabel(r, { exact: true })).toHaveAttribute('maxlength', '50000')
    await seccion(page, 'Decisión').getByRole('button', { name: '+ Agregar decisión' }).click()
    await expect(page.getByLabel('¿Qué se decide?')).toHaveAttribute('maxlength', '50000')
    await expect(page.getByRole('textbox', { name: 'Condición' }).first()).toHaveAttribute('maxlength', '50000')
    await relato(page).getByRole('button', { name: 'Escribir mi propio texto' }).click()
    await expect(relato(page).getByLabel('Tu texto para este paso')).toHaveAttribute('maxlength', '50000')
  })

  test('«Escribir mi propio texto» con la descripción en el tope: el texto propio queda en el tope y los guardados siguen', async ({ page }) => {
    const d = await doc()
    d.versiones.asis.actividades.a_investigar.descripcion = 'x'.repeat(50_000)
    await escribirDocumentoE2E(id!, d)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-04 · Investigar diferencias')
    await relato(page).getByRole('button', { name: 'Escribir mi propio texto' }).click()
    await expect.poll(async () => (await act('a_investigar')).relato?.length).toBe(50_000)
    await page.getByLabel('Departamento', { exact: true }).fill('Tesorería')
    await page.getByLabel('Departamento', { exact: true }).press('Tab')
    await expect.poll(async () => (await act('a_investigar')).departamento).toBe('Tesorería')
  })

  test('con 10 eventos en la actividad, los «agregar» de eventos se apagan y dicen por qué', async ({ page }) => {
    await semillaCon({ eventos: ['a_cuadre', 10] })
    await abrirCaracterizar(page)
    await irA(page, 'ACT-03 · Ejecutar cuadre automático')
    const eventos = seccion(page, 'Eventos y ciclo')
    for (const b of ['+ Límite de tiempo', '+ Error', '+ Aviso', '+ Hito']) await apagado(eventos.getByRole('button', { name: b }), 'Hasta 10 eventos por actividad')
    for (const b of await eventos.getByRole('button', { name: '+ Espera' }).all()) await apagado(b, 'Hasta 10 eventos por actividad')
    await eventos.getByRole('button', { name: '+ Hito' }).click({ force: true })
    await eventos.getByRole('button', { name: '+ Espera' }).first().click({ force: true })
    await expect(eventos.getByRole('group', { name: '¿Qué espera?' })).toHaveCount(0)
    await expect.poll(async () => (await act('a_cuadre')).eventos.length).toBe(10)
    await expect(eventos.locator('.ev')).toHaveCount(10)
  })

  test('con 9 eventos, el que llena el tope deja el foco en su botón, que ya no agrega más', async ({ page }) => {
    await semillaCon({ eventos: ['a_cuadre', 9] })
    await abrirCaracterizar(page)
    await irA(page, 'ACT-03 · Ejecutar cuadre automático')
    const eventos = seccion(page, 'Eventos y ciclo')
    const limite = eventos.getByRole('button', { name: '+ Límite de tiempo' })
    await limite.click()
    await expect(eventos.locator('.ev')).toHaveCount(10)
    await expect(limite).toBeFocused()
    await apagado(limite, 'Hasta 10 eventos por actividad')
    await page.keyboard.press('Enter')
    await expect(eventos.locator('.ev')).toHaveCount(10)
    await expect.poll(async () => (await act('a_cuadre')).eventos.length).toBe(10)
  })

  test('con 50 formatos, «+ Adjuntar formato» y «Usar uno ya registrado» se apagan y dicen por qué', async ({ page }) => {
    await semillaCon({ formatos: ['a_registrar', 50] })
    await abrirCaracterizar(page)
    await irA(page, 'ACT-05 · Registrar partidas conciliatorias')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await apagado(formatos.getByRole('button', { name: '+ Adjuntar formato' }), 'Hasta 50 formatos por actividad')
    await apagado(formatos.getByLabel('Usar un formato ya registrado'), 'Hasta 50 formatos por actividad')
    await expect(formatos.getByLabel('Usar un formato ya registrado')).toHaveCSS('opacity', '0.5')
    await formatos.getByRole('button', { name: '+ Adjuntar formato' }).click({ force: true })
    await expect(formatos.getByRole('form', { name: 'Adjuntar formato' })).toHaveCount(0)
    // Playwright no elige en un control con `aria-disabled`: se elige como lo haría el navegador, con su evento `change`.
    await formatos.getByLabel('Usar un formato ya registrado').evaluate((el: HTMLSelectElement) => {
      el.value = Array.from(el.options).find(o => o.text === 'FT-CON-01 · Formato de conciliación bancaria')!.value
      el.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(async () => (await act('a_registrar')).formatos.length).toBe(50)
    await expect(formatos.locator('.fmt')).toHaveCount(50)
    // Soltar un archivo tampoco abre el formulario ni sube nada.
    const n = vigilarSubidas(page)
    await soltarArchivo(formatos, 'formato.xlsx', readFileSync(FORMATO), XLSX)
    await expect(formatos).not.toHaveClass(/ficha__sec--sobre/)
    await expect(formatos.getByRole('form', { name: 'Adjuntar formato' })).toHaveCount(0)
    expect(n).toEqual({ puts: 0, firmas: 0 })
  })

  test('con 30 decisiones, «+ Agregar decisión» se apaga; con 4 salidas, «+ Salida» también, sin soltar el foco', async ({ page }) => {
    await semillaCon({ decisiones: 30 })
    await abrirCaracterizar(page)
    await irA(page, 'ACT-05 · Registrar partidas conciliatorias')
    const agregar = seccion(page, 'Decisión').getByRole('button', { name: '+ Agregar decisión' })
    await apagado(agregar, 'Hasta 30 decisiones')
    await agregar.click({ force: true })
    await expect(page.getByRole('form', { name: 'Editar decisión' })).toHaveCount(0)

    // Las salidas, en el editor de una decisión que ya existe.
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    await seccion(page, 'Decisión').getByRole('button', { name: 'Editar' }).click()
    const editor = page.getByRole('form', { name: 'Editar decisión' })
    const salida = editor.getByRole('button', { name: '+ Salida' })
    for (let i = 2; i < 4; i++) await salida.click()
    await expect(editor.getByRole('textbox', { name: 'Condición' })).toHaveCount(4)
    await expect(salida).toBeFocused()
    await apagado(salida, 'Hasta 4 salidas por decisión')
    await page.keyboard.press('Enter')
    await expect(editor.getByRole('textbox', { name: 'Condición' })).toHaveCount(4)
  })

  test('un enlace que no es http(s) no se abre desde la ficha', async ({ page }) => {
    const d = await doc()
    d.versiones.asis.actividades.a_revisar.formatos[0].enlace = 'javascript:alert(1)'
    await escribirDocumentoE2E(id!, d)
    await abrirCaracterizar(page)
    await irA(page, 'ACT-06 · Revisar y aprobar la conciliación')
    const formatos = seccion(page, 'Formatos y adjuntos')
    await expect(formatos.locator('.fmt__meta')).toHaveText(['Enlace'])
    await expect(formatos.getByRole('link', { name: 'Abrir enlace' })).toHaveCount(0)
  })
})
