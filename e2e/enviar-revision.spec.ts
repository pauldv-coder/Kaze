import { test, expect, type Page } from '@playwright/test'
import {
  aprobarTodosE2E, borrarProcesoE2E, crearProcesoE2E, enviarARevisionE2E, escribirDocumentoE2E, guardarComoOtroE2E,
  leerProcesoE2E, numerosE2E, retirarE2E, solicitudesE2E,
} from './_datos'
import { controlarWorkers } from './_workers'
import { cortarAccion, esAccion, fallarAccion, registrarAcciones, retenerAccion } from './_acciones'
import { idDeAccion } from './_datos'
import type { Version } from '@/lib/captura/tipos'

/* Task 7.1 · «Enviar a revisión» desde la pestaña Aprobación (spec §6.1). Lo que es de esta tarea: la puerta (los
   bloqueos del prototipo y el aviso de sin correo), que la revisión que bloquea es la de la copia que se envía y no
   la del editor (la lección de la 6.3), el envío (la versión queda en revisión, la pestaña recarga la solicitud, el
   Word la encuentra y deshacer no toca lo enviado) y el conflicto de rev. Los escenarios K1–K8 de punta a punta son
   de la 7.7. Cada prueba crea su proceso y lo borra con sus solicitudes. Corre en los dos proyectos.
   Fix round 1: el tope del SVG en el cliente, lo que el editor hace mientras el envío viaja (retenido en la red) y
   cuando la recarga de después falla, la recarga de la pestaña al montarse y «Volver» a medio envío. Retener o cortar
   una acción necesita su id del manifiesto del build: corre contra `next start`. */

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const enviar = (page: Page) => page.getByRole('button', { name: 'Enviar As-Is v1 a revisión', exact: true })
const etapa = (page: Page, nombre: string) => page.getByRole('group', { name: nombre, exact: true })
const chips = (page: Page, nombre: string) => etapa(page, nombre).locator('.selper__chip')
const brindis = (page: Page) => page.locator('.brindis')
const estadoCabecera = (page: Page) => page.locator('.kz-head__estado .kz-chip')
const panel = (page: Page) => page.locator('.kz-appr')
const fila = (page: Page, nombre: string) => panel(page).locator('.kz-appr__item').filter({ hasText: nombre })
const tieneMotivo = async (page: Page, motivo: string) => {
  await expect(enviar(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(enviar(page)).toHaveAccessibleDescription(motivo)
}
const nombreFase = (page: Page, fase: string) => page.getByRole('region', { name: fase }).getByRole('textbox', { name: 'Nombre de la fase' })
const nombresFase = (page: Page) => page.getByRole('textbox', { name: 'Nombre de la fase' })
const valoresFase = (page: Page) => nombresFase(page).evaluateAll(xs => xs.map(x => (x as HTMLInputElement).value))
const contenido = (page: Page) => page.locator('.captura .contenido')
const cta = (page: Page) => page.getByRole('button', { name: 'Exportar documento' })
const errorEnvio = (page: Page) => page.locator('.aprob-prep').getByRole('alert')
const AVISO_CONFLICTO = 'Alguien más actualizó este proceso: ves la versión más reciente.'
const fasesGuardadas = async (procesoId: string) =>
  ((await leerProcesoE2E(procesoId)).documento as unknown as { versiones: { asis: Version } }).versiones.asis.fases.map(f => f.nombre)

/** Todo lo que pasa por el brindis desde ahora, aunque dure poco (un MutationObserver en la página: sobrevive a las
 *  navegaciones de cliente, así que ve también el editor que Atrás restaura de la caché). */
async function registrarBrindis(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const vistos: string[] = []
    Object.assign(window, { __brindis: vistos })
    new MutationObserver(() => {
      const t = document.querySelector('.brindis')?.textContent ?? ''
      if (t && vistos[vistos.length - 1] !== t) vistos.push(t)
    }).observe(document.body, { subtree: true, childList: true, characterData: true })
  })
  return () => page.evaluate(() => (window as unknown as { __brindis: string[] }).__brindis.slice())
}

/** Un BPMN mínimo cuyo dibujo pasa de 2 MB aun sin las capas de interacción: dos tareas y un conector en zigzag de `n`
 *  puntos (su trazo, con las esquinas redondeadas, es casi todo el SVG). bpmn-js lo dibuja en menos de un segundo; un
 *  nombre enorme tardaría minutos (el ajuste de líneas mide cada una). */
function xmlConRutaLarga(n: number): string {
  const puntos: string[] = []
  for (let i = 0; i < n; i++) puntos.push(`<di:waypoint x="${100 + (i >> 1) * 7}" y="${i & 1 ? 300 : 40}"/>`)
  return '<?xml version="1.0" encoding="UTF-8"?><bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
    'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
    'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="D" targetNamespace="http://bpmn.io/schema/bpmn">' +
    '<bpmn:process id="P"><bpmn:task id="A" name="A"/><bpmn:task id="B" name="B"/><bpmn:sequenceFlow id="F" sourceRef="A" targetRef="B"/></bpmn:process>' +
    '<bpmndi:BPMNDiagram id="BD"><bpmndi:BPMNPlane id="BP" bpmnElement="P">' +
    '<bpmndi:BPMNShape id="A_di" bpmnElement="A"><dc:Bounds x="0" y="0" width="100" height="80"/></bpmndi:BPMNShape>' +
    `<bpmndi:BPMNShape id="B_di" bpmnElement="B"><dc:Bounds x="${100 + (n >> 1) * 7 + 50}" y="0" width="100" height="80"/></bpmndi:BPMNShape>` +
    `<bpmndi:BPMNEdge id="F_di" bpmnElement="F">${puntos.join('')}</bpmndi:BPMNEdge></bpmndi:BPMNPlane></bpmndi:BPMNDiagram></bpmn:definitions>`
}

/** Las server actions de la página (llevan la cabecera `next-action`): las que terminaron y las que viajan. */
function contarAcciones(page: Page) {
  let enVuelo = 0, terminadas = 0
  const esAccion = (r: { headers(): Record<string, string> }) => 'next-action' in r.headers()
  page.on('request', r => { if (esAccion(r)) enVuelo += 1 })
  const fin = (r: { headers(): Record<string, string> }) => { if (esAccion(r)) { enVuelo -= 1; terminadas += 1 } }
  page.on('requestfinished', fin)
  page.on('requestfailed', fin)
  return { enVuelo: () => enVuelo, terminadas: () => terminadas }
}

async function abrirAprobacion(page: Page, procesoId: string) {
  await page.goto(`/procesos/${procesoId}?tab=aprobacion`)
  await expect(page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })).toBeVisible()
}

/** Cambia el documento guardado (sin subir el rev: se usa antes de abrir el editor). */
async function cambiarDocumento(procesoId: string, f: (d: Record<string, unknown> & { participantes: { id: string; correo: string }[]; versiones: { asis: Version } }) => void) {
  const doc = (await leerProcesoE2E(procesoId)).documento as Parameters<typeof f>[0]
  f(doc)
  await escribirDocumentoE2E(procesoId, doc)
}

test('la puerta: la RACI prellenada; una persona en las dos etapas y sin aprobador final bloquean con su motivo; sin correo solo avisa', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar puerta')
  await cambiarDocumento(id, d => { d.participantes.find(c => c.id === 'u_laura')!.correo = 'laura@' })
  await abrirAprobacion(page, id)
  await expect(page.getByRole('checkbox', { name: 'Pedir primero el visto bueno de las áreas que intervienen' })).toBeChecked()
  await expect(chips(page, '1 · Visto bueno de las áreas')).toHaveText([/^Marta Ríos · Analista contable/, /^Carlos Méndez · Jefe de tesorería/])
  await expect(chips(page, '2 · Aprobación final')).toHaveText([/^Rosa Álvarez · Jefe de contabilidad/, /^Laura Gómez · Gerente financiera/])
  // Sin correo válido avisa con el copy de §6.1, pero deja enviar.
  await expect(page.getByText('Sin correo válido: Laura Gómez. Puedes enviar igual y registrar su respuesta a mano, o agregarlo en el Resumen.')).toBeVisible()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  // Ni rastro de los datos del remitente: es el usuario de la sesión.
  await expect(page.getByLabel('Tu nombre')).toHaveCount(0)
  await expect(page.getByLabel('Tu correo')).toHaveCount(0)

  // Marta también en la final: bloquea, con el texto del prototipo.
  await page.getByLabel('2 · Aprobación final').selectOption({ label: 'Marta Ríos · Analista contable (da visto bueno)' })
  const repetida = 'Una persona no puede estar en las dos etapas: Marta Ríos.'
  await expect(page.getByText(repetida, { exact: true })).toBeVisible()
  await tieneMotivo(page, repetida)
  await enviar(page).click({ force: true })
  await page.waitForTimeout(800)
  expect(await solicitudesE2E(id)).toEqual([])
  await etapa(page, '2 · Aprobación final').getByRole('button', { name: 'Quitar a Marta Ríos' }).click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')

  // Sin visto bueno, la final pasa a ser la única etapa; sin nadie en ella, «Elige quién aprueba al final.».
  await page.getByRole('checkbox', { name: 'Pedir primero el visto bueno de las áreas que intervienen' }).uncheck()
  await expect(etapa(page, '1 · Visto bueno de las áreas')).toHaveCount(0)
  for (const n of ['Rosa Álvarez', 'Laura Gómez']) await etapa(page, 'Aprobación final').getByRole('button', { name: 'Quitar a ' + n }).click()
  await tieneMotivo(page, 'Elige quién aprueba al final.')
  await expect(page.getByText('Elige quién aprueba al final.', { exact: true })).toBeVisible()
  // El foco no cayó al body al quitar el último chip.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
  expect(await solicitudesE2E(id)).toEqual([])
})

test('un diagrama con errores bloquea el envío, con «Ver en el diagrama»', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar con errores')
  // Una actividad sin nombre: un error del diagrama (revisarDiagrama).
  await cambiarDocumento(id, d => { Object.values(d.versiones.asis.actividades)[0].nombre = '' })
  await abrirAprobacion(page, id)
  const aviso = page.getByText(/^El diagrama tiene un error: corrígelos antes de enviarlo\. Una versión aprobada no se puede editar, y con errores no se podría exportar\.$/)
  await expect(aviso).toBeVisible()
  await tieneMotivo(page, 'El diagrama tiene un error: corrígelos antes de enviarlo.')
  await enviar(page).click({ force: true })
  await page.waitForTimeout(800)
  expect(await solicitudesE2E(id)).toEqual([])
  await page.getByRole('button', { name: 'Ver en el diagrama' }).click()
  await expect(pestana(page, 'Diagrama')).toHaveAttribute('aria-selected', 'true')
})

test('la puerta es la revisión de la copia que se envía, no la del editor (que mientras recalcula enseña la anterior)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar revisión vieja')
  const w = await controlarWorkers(page)
  await page.goto(`/procesos/${id}?tab=actividades&sub=caracterizar`)
  await expect(page.locator('.ficha__t')).toBeVisible()
  await expect.poll(() => w.recibidos()).toBeGreaterThan(0)
  // Desde aquí, lo que se le pide al worker del editor queda retenido: el editor sigue con la revisión sin errores.
  await w.retener()
  // Una decisión sin caminos: errores del diagrama que la revisión del editor todavía no ve.
  const rotulo = 'Enviar informe de conciliación al cliente'
  if ((page.viewportSize()?.width ?? 1280) > 860) await page.getByRole('navigation', { name: 'Actividades por caracterizar' }).locator('.lf__i').filter({ hasText: rotulo }).click()
  else await page.getByRole('combobox', { name: 'Actividad', exact: true }).selectOption({ label: 'ACT-07 · ' + rotulo })
  await expect(page.locator('.ficha__t')).toHaveText(rotulo)
  const decision = page.locator('article.ficha').getByRole('region', { name: 'Decisión', exact: true })
  await decision.getByRole('button', { name: '+ Agregar decisión' }).click()
  await decision.getByRole('form', { name: 'Editar decisión' }).getByLabel('¿Qué se decide?').fill('¿El cliente pidió el informe en PDF?')
  await decision.getByRole('form', { name: 'Editar decisión' }).getByLabel('¿Qué se decide?').press('Enter')
  await expect(decision.locator('.kz-dec__q')).toHaveText(['¿El cliente pidió el informe en PDF?'])
  await expect(pestana(page, 'Diagrama').locator('.tab__alerta')).toHaveCount(0)

  await pestana(page, 'Aprobación').click()
  await expect(page.getByText(/^El diagrama tiene \d+ errores: corrígelos antes de enviarlo\./)).toBeVisible({ timeout: 30_000 })
  await expect(enviar(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(enviar(page)).toHaveAccessibleDescription(/^El diagrama tiene \d+ errores: corrígelos antes de enviarlo\.$/)
  await enviar(page).click({ force: true })
  await page.waitForTimeout(1500)
  expect(await solicitudesE2E(id)).toEqual([])
  await w.soltar()
  await expect(pestana(page, 'Diagrama').locator('.tab__alerta')).toHaveCount(1)
})

test('enviar: lo pendiente se guarda antes, la versión queda en revisión con su solicitud, el foco no cae, el Word la encuentra y deshacer no la toca', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', e => errores.push(e.message))
  id = await crearProcesoE2E('E2E · Enviar')
  const antes = await numerosE2E(id)
  const orden = registrarAcciones(page, ['guardarProcesoAction', 'enviarARevisionAction'])
  await page.goto(`/procesos/${id}?tab=fases`)
  // Un cambio cuyo guardado sigue en la red cuando se pulsa «Enviar» (retenido): el envío lo espera, y la fotografía
  // lo lleva.
  const guardado = await retenerAccion(page, 'guardarProcesoAction')
  await nombreFase(page, 'Fase 1: Preparación').fill('Alistamiento')
  await nombreFase(page, 'Fase 1: Preparación').press('Tab')
  await expect.poll(() => guardado.retenidas).toBe(1)
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  await page.waitForTimeout(1500)
  expect(orden).toEqual(['guardarProcesoAction>'])
  guardado.soltar()

  const titulo = page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })
  await expect(titulo).toBeVisible()
  await expect(titulo).toBeFocused()
  await expect(estadoCabecera(page)).toHaveText('En revisión')
  await expect(panel(page).getByRole('heading', { name: 'Aprobación de As-Is v1' })).toBeVisible()
  for (const n of ['Marta Ríos', 'Carlos Méndez', 'Rosa Álvarez', 'Laura Gómez']) await expect(fila(page, n)).toContainText('Pendiente')
  await expect(panel(page).locator('.kz-appr__etapa-e')).toHaveText(['En curso', 'En espera'])
  await expect(panel(page).getByText('Se abre cuando lleguen todos los vistos buenos.')).toBeVisible()
  await expect(enviar(page)).toHaveCount(0)

  const [s, ...otras] = await solicitudesE2E(id)
  expect(otras).toEqual([])
  expect(s).toMatchObject({ estado: 'revision', ronda: 1, con_vobo: true })
  expect(s.personas.map(p => [p.etapa, p.nombre])).toEqual([['vobo', 'Marta Ríos'], ['vobo', 'Carlos Méndez'], ['final', 'Rosa Álvarez'], ['final', 'Laura Gómez']])
  // El SVG del diagrama, dibujado en el navegador y saneado en el servidor; la fotografía, con lo guardado antes.
  expect(s.diagrama_svg).toMatch(/^<svg[\s>]/)
  expect(s.diagrama_svg).toContain('Alistamiento')
  expect(JSON.stringify(s.fotografia)).toContain('Alistamiento')
  expect((await numerosE2E(id)).rev).toBeGreaterThanOrEqual(antes.rev + 2)   // el guardado y el envío
  // El envío salió cuando el guardado volvió, una sola vez.
  expect(orden).toEqual(['guardarProcesoAction>', '<guardarProcesoAction', 'enviarARevisionAction>', '<enviarARevisionAction'])

  // Deshacer no cruza la versión enviada (4.12): lo dice y no cambia nada.
  await page.keyboard.press('Control+z')
  await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
  await page.waitForTimeout(1200)
  expect(((await leerProcesoE2E(id)).documento as unknown as { versiones: { asis: Version } }).versiones.asis.fases[0].nombre).toBe('Alistamiento')

  // La lista del editor ya trae la solicitud: el Word de la versión en revisión sale de su fotografía.
  await page.getByRole('button', { name: 'Exportar documento' }).click()
  const word = page.getByRole('dialog', { name: 'Exportar documento del proceso' }).getByRole('button', { name: 'Descargar Word', exact: true })
  await expect(word).not.toHaveAttribute('aria-disabled', { timeout: 30_000 })
  await expect(page.getByText('No se encontró la versión enviada', { exact: false })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Exportar documento del proceso' })).toHaveCount(0)
  await pestana(page, 'Actividades').click()
  await expect(page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen.', { exact: false })).toBeVisible()
  expect(errores).toEqual([])
})

test('conflicto: otra persona guardó antes; no se envía, se ve lo suyo y el siguiente intento entra', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar conflicto')
  const acciones = contarAcciones(page)
  await abrirAprobacion(page, id)
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  // La comprobación del rev al montar el editor ya volvió (la pestaña no recarga en la primera carga: lo trajo la
  // página): lo de la otra persona no llega con ella (se adoptaría antes de pulsar) sino con el envío.
  await expect.poll(() => acciones.terminadas()).toBeGreaterThanOrEqual(1)
  await expect.poll(() => acciones.enVuelo()).toBe(0)
  await guardarComoOtroE2E(id, { objetivo: 'Objetivo escrito por otra persona' })
  await enviar(page).click()
  const conflicto = 'Alguien más actualizó este proceso: no se envió As-Is v1 a revisión. Vuelve a intentarlo.'
  await expect(brindis(page)).toContainText(conflicto)
  expect(await solicitudesE2E(id)).toEqual([])
  // Lo de la otra persona entra (nada propio en juego) y el foco vuelve al botón; el error queda junto a él.
  await expect(page.locator('.kz-head__sub')).toHaveText('Objetivo escrito por otra persona')
  await expect(enviar(page)).toBeFocused()
  await expect(errorEnvio(page)).toHaveText(conflicto)
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  await enviar(page).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const [s] = await solicitudesE2E(id)
  expect(s.estado).toBe('revision')
  expect(JSON.stringify(s.fotografia)).toContain('Objetivo escrito por otra persona')
})

test('la pestaña recarga la solicitud al volver a ella y con «Actualizar» (con el estado de la versión)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar seguimiento')
  const sol = await enviarARevisionE2E(id)                 // solo Rosa Álvarez, en la aprobación final
  await page.goto(`/procesos/${id}?tab=aprobacion`)
  await expect(page.getByRole('heading', { name: 'Aprobación final' })).toBeVisible()
  await expect(fila(page, 'Rosa Álvarez')).toContainText('Pendiente')
  // La retiran (sin subir el rev): al volver a la pestaña, la versión está en borrador y se puede enviar de nuevo.
  await pestana(page, 'Resumen').click()
  await retirarE2E(sol)
  await pestana(page, 'Aprobación').click()
  await expect(page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })).toBeVisible()
  await expect(estadoCabecera(page)).toHaveText('Borrador')
  await enviar(page).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const nueva = (await solicitudesE2E(id)).find(s => s.estado === 'revision')!
  // Responden todos por el enlace: «Actualizar» trae las respuestas y el estado de la versión.
  await aprobarTodosE2E(nueva.id)
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(fila(page, 'Laura Gómez')).toContainText('Aprobó')
  await expect(fila(page, 'Marta Ríos')).toContainText('Dio su visto bueno')
  await expect(estadoCabecera(page)).toHaveText('Aprobado')
  await expect(page.getByRole('heading', { name: 'Versiones aprobadas' })).toBeVisible()
  await expect(page.getByText(/As-Is v1 · aprobada el .+ por Rosa Álvarez \(Jefe de contabilidad\) y Laura Gómez \(Gerente financiera\), con el visto bueno de Marta Ríos \(Analista contable\) y Carlos Méndez \(Jefe de tesorería\)/)).toBeVisible()
})

test('un diagrama que aun sin sus capas de interacción pasa de 2 MB no se envía: lo dice junto al botón, sin llamar a la acción', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar diagrama grande')
  const antes = await numerosE2E(id)
  const w = await controlarWorkers(page)
  const orden = registrarAcciones(page, ['enviarARevisionAction'])
  await page.goto(`/procesos/${id}?tab=fases`)
  await expect(nombreFase(page, 'Fase 1: Preparación')).toBeVisible()
  // Desde aquí, el diagrama que trae un worker es el de la ruta larga: el de la pestaña, que es el que se dibuja.
  await w.cambiarXml(xmlConRutaLarga(27_000))
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled', { timeout: 30_000 })
  await enviar(page).click()
  const grande = /^No se puede enviar As-Is v1 a revisión: su diagrama pesa 2,\d MB y el máximo es 2 MB\. Para enviarlo, divide el proceso en otros más pequeños\.$/
  await expect(errorEnvio(page)).toHaveText(grande, { timeout: 30_000 })
  await expect(brindis(page)).toHaveText(grande)
  await expect(enviar(page)).toBeFocused()
  // El brindis se va; el error junto al botón se queda.
  await expect(brindis(page)).toHaveText('', { timeout: 10_000 })
  await expect(errorEnvio(page)).toHaveText(grande)
  expect(orden).toEqual([])
  expect(await solicitudesE2E(id)).toEqual([])
  expect((await numerosE2E(id)).rev).toBe(antes.rev)
})

test('mientras el envío viaja: el contenido inerte, deshacer y rehacer no hacen nada, la cabecera no exporta y el estado se anuncia fuera', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar en vuelo')
  await page.goto(`/procesos/${id}?tab=fases`)
  // Algo que deshacer (Alistamiento) y algo que rehacer (Conteo, deshecho).
  await nombresFase(page).nth(0).fill('Alistamiento')
  await nombresFase(page).nth(0).press('Tab')
  await nombresFase(page).nth(1).fill('Conteo')
  await nombresFase(page).nth(1).press('Tab')
  await expect(nombresFase(page).nth(1)).toHaveValue('Conteo')
  await page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' }).click()
  await expect(nombresFase(page).nth(1)).toHaveValue('Cuadre')
  await expect(brindis(page)).toHaveText('', { timeout: 10_000 })

  await pestana(page, 'Aprobación').click()
  const envio = await retenerAccion(page, 'enviarARevisionAction')
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  await expect.poll(() => envio.retenidas).toBe(1)
  await expect(contenido(page)).toHaveAttribute('inert', '')
  // El estado, en una región viva FUERA del contenido inerte (dentro no se anunciaría).
  await expect(page.getByRole('status').filter({ hasText: 'Enviando a revisión…' })).toBeVisible()
  await expect(contenido(page).getByRole('status').filter({ hasText: 'Enviando a revisión…' })).toHaveCount(0)
  // Junto al botón, un indicador solo a la vista (aria-hidden): el anuncio es el de fuera (revisión de la 7.1, n1).
  const indicador = page.locator('.aprob-prep [aria-hidden="true"]').filter({ hasText: 'Enviando a revisión…' })
  await expect(indicador).toBeVisible()
  // La cabecera sigue viva: exportar, deshacer y el historial, apagados con su motivo.
  await expect(cta(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(cta(page)).toHaveAccessibleDescription('Enviando a revisión…')
  await cta(page).click({ force: true })
  await expect(page.getByRole('dialog', { name: 'Exportar documento del proceso' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Deshacer (Ctrl+Z)' })).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('button', { name: 'Historial' })).toHaveAttribute('aria-disabled', 'true')
  // Las pestañas también están fuera: en Fases, ni el teclado ni un clic cambian nada.
  await pestana(page, 'Fases').click()
  await expect(nombresFase(page).nth(0)).toHaveValue('Alistamiento')
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+y')
  await nombresFase(page).nth(2).click({ force: true })
  await page.keyboard.type('X')
  await page.waitForTimeout(600)
  expect(await valoresFase(page)).toEqual(['Alistamiento', 'Cuadre', 'Cierre'])
  await expect(brindis(page)).toHaveText('')

  envio.soltar()
  await expect(page.getByText('As-Is v1 está en revisión: nadie la edita mientras los aprobadores la leen.', { exact: false })).toBeVisible()
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  await expect(page.getByRole('status').filter({ hasText: 'Enviando a revisión…' })).toHaveCount(0)
  await expect(indicador).toHaveCount(0)
  await expect(cta(page)).not.toHaveAttribute('aria-disabled')
  const [s] = await solicitudesE2E(id)
  const enviadas = (s.fotografia as { version: { fases: { nombre: string }[] } }).version.fases.map(f => f.nombre)
  expect(enviadas).toEqual(['Alistamiento', 'Cuadre', 'Cierre'])
  await page.waitForTimeout(1200)
  expect(await fasesGuardadas(id)).toEqual(['Alistamiento', 'Cuadre', 'Cierre'])
})

test('una recarga de la pestaña que vuelve a medio envío, sin cambios, no lo frena (la copia sigue siendo la misma)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar con recarga en vuelo')
  await page.goto(`/procesos/${id}?tab=fases`)
  await expect(nombreFase(page, 'Fase 1: Preparación')).toBeVisible()
  const recarga = await retenerAccion(page, 'recargarProcesoAction')
  // Un cambio pendiente: su guardado sale detrás de la recarga retenida (de a una), así que el envío espera a las dos.
  await nombreFase(page, 'Fase 1: Preparación').fill('Alistamiento')
  await nombreFase(page, 'Fase 1: Preparación').press('Tab')
  await pestana(page, 'Aprobación').click()
  await expect.poll(() => recarga.retenidas).toBe(1)
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  await expect(contenido(page)).toHaveAttribute('inert', '')
  recarga.soltar()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  const [s] = await solicitudesE2E(id)
  expect(s.estado).toBe('revision')
  expect(JSON.stringify(s.fotografia)).toContain('Alistamiento')
})

test('si la recarga tras enviar falla, la versión se ve en revisión igual: el chip, la tarjeta sin la solicitud y ninguna edición', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar sin recarga')
  const recarga = await cortarAccion(page, 'recargarProcesoAction')
  const envio = idDeAccion('enviarARevisionAction')
  // La recarga que sigue al envío cae como un corte de red.
  page.on('request', r => { if (esAccion(r, envio)) recarga.cortar(1) })
  await page.goto(`/procesos/${id}?tab=fases`)
  await nombreFase(page, 'Fase 1: Preparación').fill('Alistamiento')
  await nombreFase(page, 'Fase 1: Preparación').press('Tab')
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  const titulo = page.getByRole('heading', { name: 'En revisión', exact: true })
  await expect(titulo).toBeVisible()
  await expect(titulo).toBeFocused()
  expect(recarga.cortadas()).toBe(1)
  await expect(page.getByText('No pudimos traer la solicitud de As-Is v1. Actualiza para verla.')).toBeVisible()
  await expect(estadoCabecera(page)).toHaveText('En revisión')
  // Deshacer el cambio de la fase no entra: la versión está en revisión.
  await page.keyboard.press('Control+z')
  await expect(brindis(page)).toContainText('Esta versión está en revisión: crea una versión nueva para editarla.')
  await page.waitForTimeout(1200)
  expect((await fasesGuardadas(id))[0]).toBe('Alistamiento')
  // «Actualizar», ya con red, trae la solicitud.
  await page.getByRole('button', { name: 'Actualizar' }).click()
  await expect(page.getByRole('heading', { name: 'Etapa 1: Visto bueno de las áreas' })).toBeVisible()
  await expect(panel(page).getByRole('heading', { name: 'Aprobación de As-Is v1' })).toBeVisible()
})

test('sin red al enviar: no sabemos si llegó; «Actualizar» con el mismo estado lo resuelve y el error y su «Actualizar» se van', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar sin red')
  await abrirAprobacion(page, id)
  const corte = await cortarAccion(page, 'enviarARevisionAction')
  corte.cortar(1)
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  await expect(errorEnvio(page)).toHaveText('Sin conexión: no sabemos si As-Is v1 llegó a enviarse a revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.')
  expect(corte.cortadas()).toBe(1)
  const actualizar = page.locator('.aprob-prep').getByRole('button', { name: 'Actualizar' })
  await actualizar.click()
  // La recarga trae lo mismo (no llegó: sigue en borrador, con el mismo rev): ya se sabe, así que el error se va (n2).
  await expect(errorEnvio(page)).toHaveCount(0)
  await expect(actualizar).toHaveCount(0)
  await expect(enviar(page)).toBeFocused()
  expect(await solicitudesE2E(id)).toEqual([])
})

// Fix round 1 de la 7.2–7.4 (A-M2): una excepción que no es un corte de red ni la navegación de Next (un 5xx, una acción
// que el servidor ya no reconoce tras un despliegue) ya no deja el contenido inerte y de vuelta sin decir nada.
test('una excepción del envío (un 500): no sabemos si llegó; lo dice junto al botón y pide recargar la página', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar excepción')
  await abrirAprobacion(page, id)
  const falla = await fallarAccion(page, 'enviarARevisionAction')
  falla.fallar(1)
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  const texto = 'No pudimos confirmar si As-Is v1 se envió a revisión: recarga la página para ver su estado.'
  await expect(errorEnvio(page)).toHaveText(texto)
  await expect(brindis(page)).toHaveText(texto)
  await expect(enviar(page)).toBeFocused()
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  // Task 8.2: sin botón «Actualizar» (traer el proceso lanzaría igual con una acción que el servidor ya no reconoce):
  // el texto dice «recarga la página» y no hay un botón que no haga nada.
  await expect(page.locator('.aprob-prep').getByRole('button', { name: 'Actualizar' })).toHaveCount(0)
  expect(falla.falladas()).toBe(1)
  expect(await solicitudesE2E(id)).toEqual([])
})

test('«Volver» mientras el envío espera lo pendiente: lo pendiente se guarda, el envío no sale y no hay errores', async ({ page }) => {
  const errores: string[] = []
  page.on('pageerror', e => errores.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  id = await crearProcesoE2E('E2E · Enviar y volver')
  const orden = registrarAcciones(page, ['enviarARevisionAction'])
  await page.goto(`/procesos/${id}?tab=fases`)
  const guardado = await retenerAccion(page, 'guardarProcesoAction')
  await nombreFase(page, 'Fase 1: Preparación').fill('Alistamiento')
  await nombreFase(page, 'Fase 1: Preparación').press('Tab')
  await expect.poll(() => guardado.retenidas).toBe(1)
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
  await enviar(page).click()
  await expect(contenido(page)).toHaveAttribute('inert', '')
  await page.locator('.kz-head__crumbs').getByRole('button', { name: 'Captura de procesos' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Captura de procesos' })).toBeVisible()
  guardado.soltar()
  // Desmontar no es descartar: lo pendiente entra. El envío, no.
  await expect.poll(async () => (await fasesGuardadas(id!))[0], { timeout: 15_000 }).toBe('Alistamiento')
  await page.waitForTimeout(1500)
  expect(orden).toEqual([])
  expect(await solicitudesE2E(id)).toEqual([])
  expect(errores).toEqual([])
})

test('la pestaña no recarga en la primera carga del editor (lo trajo la página), sí al volver a ella', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Enviar primera carga')
  const orden = registrarAcciones(page, ['revisionProcesoAction', 'recargarProcesoAction'])
  await abrirAprobacion(page, id)
  await expect.poll(() => orden.includes('<revisionProcesoAction')).toBe(true)
  await page.waitForTimeout(1000)
  expect(orden.filter(x => x.includes('recargarProcesoAction'))).toEqual([])
  await pestana(page, 'Resumen').click()
  await pestana(page, 'Aprobación').click()
  await expect.poll(() => orden.filter(x => x === '<recargarProcesoAction').length).toBe(1)
})

test('Atrás a la pestaña Aprobación con una escritura propia más nueva: se concilia en silencio, sin «Alguien más actualizó…»', async ({ page }) => {
  const nombre = 'E2E · Enviar tras Atrás'
  id = await crearProcesoE2E(nombre)
  // Lista → editor por un enlace: así Atrás restaura el editor de la caché del router, con el `inicial` de esta carga.
  await page.goto('/procesos')
  await page.getByRole('link', { name: nombre, exact: true }).click()
  const objetivo = page.getByLabel('Objetivo', { exact: true })
  await expect(objetivo).toBeVisible()
  await objetivo.fill('Objetivo antes de salir')
  await objetivo.press('Tab')
  await expect(page.locator('.kz-head .kz-save__txt')).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).toBeVisible()
  await page.locator('.kz-head__crumbs').getByRole('button', { name: 'Captura de procesos' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Captura de procesos' })).toBeVisible()
  const vistos = await registrarBrindis(page)
  await page.goBack()
  await expect(pestana(page, 'Aprobación')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.kz-head__sub')).toHaveText('Objetivo antes de salir')
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  await page.waitForTimeout(1500)
  expect(await vistos()).not.toContain(AVISO_CONFLICTO)
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled')
})

test('Atrás y, mientras se concilia, a la pestaña Aprobación: su recarga espera a la conciliación, sin «Alguien más actualizó…»', async ({ page }) => {
  const nombre = 'E2E · Enviar al conciliar'
  id = await crearProcesoE2E(nombre)
  await page.goto('/procesos')
  await page.getByRole('link', { name: nombre, exact: true }).click()
  const objetivo = page.getByLabel('Objetivo', { exact: true })
  await expect(objetivo).toBeVisible()
  await objetivo.fill('Objetivo antes de salir')
  await objetivo.press('Tab')
  await expect(page.locator('.kz-head .kz-save__txt')).toHaveText('Guardado · ahora', { timeout: 10_000 })
  await page.locator('.kz-head__crumbs').getByRole('button', { name: 'Captura de procesos' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Captura de procesos' })).toBeVisible()
  // La conciliación del editor restaurado se queda en vuelo; mientras, la pestaña Aprobación se abre desde la cabecera
  // (fuera del contenido `inert`).
  const conciliacion = await retenerAccion(page, 'revisionProcesoAction')
  const vistos = await registrarBrindis(page)
  await page.goBack()
  await expect.poll(() => conciliacion.retenidas).toBe(1)
  await expect(contenido(page)).toHaveAttribute('inert', '')
  await pestana(page, 'Aprobación').click()
  await expect(page.getByRole('heading', { name: 'Enviar As-Is v1 a revisión' })).toBeVisible()
  conciliacion.soltar()
  await expect(contenido(page)).not.toHaveAttribute('inert', '')
  await expect(page.locator('.kz-head__sub')).toHaveText('Objetivo antes de salir')
  await page.waitForTimeout(1500)
  expect(await vistos()).not.toContain(AVISO_CONFLICTO)
})
