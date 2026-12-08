import { test, expect, type Page } from '@playwright/test'
import { crearProcesoE2E, borrarProcesoE2E, enviarARevisionE2E, escribirDocumentoE2E, leerProcesoE2E } from './_datos'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { nuevaActividad } from '@/lib/captura/modelo'
import type { Actividad, Version } from '@/lib/captura/tipos'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import type { ProcesoDoc } from '@/lib/captura/tipos'
import BpmnModdle from 'bpmn-moddle'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/* Task 5.2 · La pestaña Diagrama (ESCENARIOS §H, H1–H9): el lienzo de bpmn.io y lo que se dibuja en él, que llega a la
   ficha. Selectores de reference/captura/prototipo/pruebas/test-diagrama.cjs y test-sincronizar.cjs. Las descargas
   (.bpmn, SVG, XML) son de la Task 5.3: aquí solo se comprueba que exportar está bloqueado o permitido por la señal que
   ya existe (la revisión y el aviso «corrígelo para exportar»). Corre en los dos proyectos: el lienzo se encuadra
   sobre lo que se toca (como haría la persona con el zoom), así que a 400 px también se puede trabajar en él.
   Cada prueba crea su propio proceso. */

let id: string | null = null
/* ESCENARIOS: todo escenario termina sin errores en la consola y sin desborde horizontal a 400 px. */
let errores: string[] = []
test.beforeEach(async ({ page }) => {
  errores = []
  page.on('console', m => { if (m.type() === 'error') errores.push(m.text()) })
  page.on('pageerror', e => errores.push(e.message))
  // Como el prototipo: con la marca, el Modeler queda en `window.__kzModeler` (para encuadrar y leer el lienzo).
  await page.addInitScript(() => { (window as unknown as { __KZ_PRUEBA: boolean }).__KZ_PRUEBA = true })
})
test.afterEach(async ({ page }) => {
  expect(errores).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

type Doc = { versiones: { asis: Version } }
const asis = async (): Promise<Version> => ((await leerProcesoE2E(id!)).documento as unknown as Doc).versiones.asis
const act = async (clave: string): Promise<Actividad> => (await asis()).actividades[clave]

const pestana = (page: Page) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: /^Diagrama/ })
const lienzo = (page: Page) => page.locator('.lienzo')
const forma = (page: Page, elId: string) => page.locator(`.djs-element[data-element-id="${elId}"]`)
const bloqueo = (page: Page) => page.locator('.diagrama__bloqueo')
/** La tarjeta «Revisión del diagrama» (sin errores ni avisos no lleva `aria-label`, como en el prototipo). */
const revision = (page: Page) => page.locator('section.revd')
const sinErrores = (page: Page) => page.getByText('✓ Sin errores: el proceso se puede exportar.')
const brindis = (page: Page) => page.locator('.brindis')
const pad = (page: Page, accion: string) => page.locator(`.djs-context-pad .entry[data-action="${accion}"]`)
const editando = (page: Page) => page.locator('.djs-direct-editing-parent')
/* Task 5.3: las tres exportaciones. Apagadas con `aria-disabled` (siguen enfocables, como los «agregar» en un tope) y,
   si es por errores, ligadas al aviso que lo dice. */
const EXPORTAR = ['Exportar .bpmn', 'Exportar SVG', 'Copiar XML'] as const
const exportar = (page: Page, nombre: typeof EXPORTAR[number]) => page.getByRole('button', { name: nombre, exact: true })
async function exportacionesApagadasPorErrores(page: Page) {
  const motivo = await bloqueo(page).getAttribute('id')
  expect(motivo).toBeTruthy()
  for (const n of EXPORTAR) {
    await expect(exportar(page, n)).toHaveAttribute('aria-disabled', 'true')
    await expect(exportar(page, n)).toHaveAttribute('aria-describedby', new RegExp('(^| )' + motivo + '( |$)'))
  }
}
async function exportacionesEncendidas(page: Page) {
  for (const n of EXPORTAR) await expect(exportar(page, n)).not.toHaveAttribute('aria-disabled', 'true')
}
/** El BPMN de la copia guardada, como lo genera Kaze con las opciones por defecto (las de la barra al abrir). */
const bpmnGuardado = async (): Promise<string> => {
  const d = (await leerProcesoE2E(id!)).documento as unknown as ProcesoDoc
  const g = generarBPMN(d, d.versiones.asis)
  if (!g.xml) throw new Error('sin diagrama')
  return g.xml
}

async function abrirDiagrama(page: Page) {
  await page.goto(`/procesos/${id}`)
  await pestana(page).click()
  await expect(page.locator('.djs-element').first()).toBeAttached({ timeout: 15_000 })
  // El lienzo se puede editar cuando lo dibujado es de la copia que se ve: lo dice la revisión, que llega con él.
  await expect(revision(page)).toBeVisible()
}

/** Encuadra el lienzo sobre esas formas (y, si se da, un punto extra), a escala 1 o menos: lo que haría la persona con
 *  el zoom antes de tocarlas. A 400 px el diagrama entero cabe a una escala en la que no se puede apuntar. */
async function encuadrar(page: Page, ids: string[], extra?: { x: number; y: number }) {
  // El ratón de Playwright no desplaza la página: el lienzo, entero a la vista (a 400 px queda bajo el pliegue). Pegado
  // abajo y solo si hace falta: arriba lo taparía la cabecera fija.
  await page.evaluate(() => {
    const w = document.querySelector('.lienzo-wrap')!
    if (w.getBoundingClientRect().bottom > window.innerHeight) w.scrollIntoView({ block: 'end' })
  })
  await page.evaluate(([ids, extra]) => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    const reg = m.get<{ get(id: string): { x: number; y: number; width: number; height: number } | undefined }>('elementRegistry')
    const canvas = m.get<{ viewbox(v?: object): { x: number; y: number; width: number; height: number; scale: number } }>('canvas')
    const cajas = ids.map(i => reg.get(i)).filter(Boolean) as { x: number; y: number; width: number; height: number }[]
    if (extra) cajas.push({ x: extra.x, y: extra.y, width: 1, height: 1 })
    const x1 = Math.min(...cajas.map(c => c.x)) - 60, y1 = Math.min(...cajas.map(c => c.y)) - 60
    const x2 = Math.max(...cajas.map(c => c.x + c.width)) + 60, y2 = Math.max(...cajas.map(c => c.y + c.height)) + 60
    const el = document.querySelector('.lienzo')!.getBoundingClientRect()
    const escala = Math.min(1, el.width / (x2 - x1), el.height / (y2 - y1))
    const w = el.width / escala, h = el.height / escala
    canvas.viewbox({ x: (x1 + x2) / 2 - w / 2, y: (y1 + y2) / 2 - h / 2, width: w, height: h })
  }, [ids, extra ?? null] as const)
}

/** El centro de una forma en la pantalla. */
async function centro(page: Page, elId: string) {
  const r = (await forma(page, elId).boundingBox())!
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, r }
}
/** Un clic selecciona la forma (sobre una ya seleccionada, bpmn-js la deselecciona: entonces no se hace). */
async function seleccionar(page: Page, elId: string, encuadre: string[] = [elId]) {
  await encuadrar(page, encuadre)
  if (await forma(page, elId).evaluate(e => e.classList.contains('selected'))) return
  const t = await centro(page, elId)
  await page.mouse.click(t.x, t.y + Math.min(14, t.r.height / 5))
  await expect(forma(page, elId)).toHaveClass(/selected/)
}
/** Ctrl+Z con el foco en el lienzo (el atajo es el del lienzo, que deshace en la captura). */
async function deshacerEnLienzo(page: Page) {
  const l = (await lienzo(page).boundingBox())!
  await page.mouse.click(l.x + 8, l.y + l.height - 8)
  await page.keyboard.press('Control+z')
}
/** Arrastra el centro de una forma (un poco más abajo, para no tomar su nombre) hasta (dx, dy) de pantalla. */
async function arrastrar(page: Page, elId: string, hasta: (t: { x: number; y: number }) => { x: number; y: number }) {
  const t = await centro(page, elId)
  const a = { x: t.x, y: t.y + Math.min(20, t.r.height / 4) }
  const b = hasta(a)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 6 })
  await page.mouse.move(b.x, b.y, { steps: 6 })
  await page.mouse.up()
}

test('H1 · el diagrama de la semilla se dibuja con más de 10 elementos y sin errores: se puede exportar', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H1')
  await abrirDiagrama(page)
  // bpmn-js maneja sus teclas: el lienzo es una «aplicación» con nombre (fix round 1).
  await expect(page.getByRole('application', { name: 'Diagrama BPMN del proceso' })).toBeVisible()
  expect(await page.locator('.djs-element').count()).toBeGreaterThan(10)
  await expect(forma(page, 'Act_a_cargar')).toBeAttached()
  await expect(sinErrores(page)).toBeVisible()
  await expect(bloqueo(page)).toHaveCount(0)
  await expect(pestana(page)).toHaveAccessibleName('Diagrama')
  // Las tareas llevan el ícono de quién la ejecuta (la semilla: ACT-03 es del sistema).
  await expect(forma(page, 'Act_a_cuadre').locator('.kz-lienzo-icono--sistema')).toHaveCount(1)
  await expect(page.locator('.leyenda__r')).toContainText('tareas')
})

test('H2 · la paleta solo ofrece lo que la captura sabe guardar; el menú de una forma: agregar, cambiar tipo, conectar, eliminar y «Ficha»', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H2')
  await abrirDiagrama(page)
  const paleta = await page.locator('.djs-palette .entry').evaluateAll(es => es.map(e => e.getAttribute('title')))
  expect(paleta).toEqual(expect.arrayContaining(['Actividad', 'Decisión', 'Fin', 'Entregable (objeto de datos)', 'Anotación']))
  for (const fuera of ['Inicio', 'Almacén de datos', 'Subproceso', 'Participante', 'Grupo']) expect(paleta).not.toContain(fuera)
  await seleccionar(page, 'Act_a_cargar')
  const menu = await page.locator('.djs-context-pad .entry').evaluateAll(es => es.map(e => e.getAttribute('data-action')))
  expect(menu).toEqual(expect.arrayContaining(['append.append-task', 'append.gateway', 'replace', 'connect', 'delete', 'kaze-ficha']))
  await expect(pad(page, 'kaze-ficha')).toHaveText('Ficha')
  // «Ficha» abre la ficha de la actividad.
  await pad(page, 'kaze-ficha').click()
  await expect(page.locator('.ficha__t')).toHaveText('Cargar extracto al sistema contable')
})

test('H3 · una decisión nueva desde el lienzo: en «Cargar extracto», con errores hasta completarla, y Ctrl+Z la quita', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H3')
  await abrirDiagrama(page)
  await seleccionar(page, 'Act_a_cargar')
  await pad(page, 'append.gateway').click()
  // Queda en la actividad anterior, con su única salida a la siguiente.
  await expect.poll(async () => (await asis()).decisiones.length).toBe(3)
  const dec = (await asis()).decisiones.find(d => d.origen === 'a_cargar')!
  expect(dec.salidas.map(s => [s.destino, s.porDefecto])).toEqual([['a_cuadre', true]])
  const gid = 'Dec_' + dec.clave.replace(/[^A-Za-z0-9_]/g, '_')
  // Queda seleccionada, en rojo, la revisión explica qué falta, la pestaña avisa y no se puede exportar.
  await expect(forma(page, gid)).toHaveClass(/selected/)
  await expect(forma(page, gid)).toHaveClass(/kz-m-error/)
  await expect(revision(page).locator('.revd__i--error').filter({ hasText: /no tiene pregunta/ })).toHaveCount(1)
  await expect(revision(page).locator('.revd__i--error').filter({ hasText: /al menos dos caminos/ })).toHaveCount(1)
  await expect(pestana(page)).toHaveAccessibleName('Diagrama (hay algo por revisar)')
  await expect(bloqueo(page)).toContainText('para exportar el proceso')
  await expect(sinErrores(page)).toHaveCount(0)
  await exportacionesApagadasPorErrores(page)

  // Conectarla con «Revisar y aprobar» le agrega una salida.
  await seleccionar(page, gid, [gid, 'Act_a_revisar'])
  await pad(page, 'connect').click()
  const destino = await centro(page, 'Act_a_revisar')
  await page.mouse.move(destino.x, destino.y, { steps: 8 })
  await page.mouse.click(destino.x, destino.y)
  await expect.poll(async () => (await asis()).decisiones.find(d => d.clave === dec.clave)!.salidas.map(s => s.destino)).toEqual(['a_cuadre', 'a_revisar'])

  // Doble clic: la pregunta.
  await encuadrar(page, [gid])
  const g = await centro(page, gid)
  await page.mouse.dblclick(g.x, g.y)
  await expect(editando(page)).toBeVisible()
  await page.keyboard.type('¿El extracto viene completo?')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await asis()).decisiones.find(d => d.clave === dec.clave)!.pregunta).toBe('¿El extracto viene completo?')

  // Doble clic en el conector nuevo (en medio de su tramo más largo): la condición de esa salida.
  await encuadrar(page, [gid, 'Act_a_revisar'])
  const punto = await page.evaluate(gid => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    type El = { id: string; target: { id: string }; waypoints: { x: number; y: number }[] }
    const gw = m.get<{ get(id: string): { outgoing: El[] } }>('elementRegistry').get(gid)!
    const f = gw.outgoing.find(c => c.target.id === 'Act_a_revisar')!
    const vb = m.get<{ viewbox(): { x: number; y: number; scale: number } }>('canvas').viewbox()
    const r = document.querySelector('.lienzo')!.getBoundingClientRect()
    let a = f.waypoints[0], b = f.waypoints[1]
    for (let i = 1; i < f.waypoints.length; i++) {
      const p = f.waypoints[i - 1], q = f.waypoints[i]
      if (Math.hypot(q.x - p.x, q.y - p.y) > Math.hypot(b.x - a.x, b.y - a.y)) { a = p; b = q }
    }
    return { x: r.x + ((a.x + b.x) / 2 - vb.x) * vb.scale, y: r.y + ((a.y + b.y) / 2 - vb.y) * vb.scale }
  }, gid)
  await page.mouse.dblclick(punto.x, punto.y)
  await expect(editando(page)).toBeVisible()
  await page.keyboard.type('Falta información')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await asis()).decisiones.find(d => d.clave === dec.clave)!.salidas.find(s => s.destino === 'a_revisar')?.condicion).toBe('Falta información')

  // Con pregunta, dos salidas y condición ya no hay errores.
  await expect(sinErrores(page)).toBeVisible()
  await expect(bloqueo(page)).toHaveCount(0)
  await expect(pestana(page)).toHaveAccessibleName('Diagrama')
  await exportacionesEncendidas(page)

  // Ctrl+Z en el lienzo deshace en la captura, paso a paso, hasta quitar la decisión.
  for (let i = 0; i < 8 && (await asis()).decisiones.length > 2; i++) {
    const antes = JSON.stringify(await asis())
    await deshacerEnLienzo(page)
    await expect.poll(async () => JSON.stringify(await asis())).not.toBe(antes)
  }
  expect((await asis()).decisiones).toHaveLength(2)
  await expect(forma(page, gid)).toHaveCount(0)
})

test('H4 · una tarea soltada desde la paleta es una actividad nueva de la fase donde cae', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H4')
  await abrirDiagrama(page)
  await encuadrar(page, ['Act_a_revisar', 'Act_a_enviar'])
  await page.locator('.djs-palette .entry[data-action="create.task"]').click()
  const env = await centro(page, 'Act_a_enviar')
  // A la izquierda de «Enviar informe», en su carril y dentro de la fase Cierre.
  const x = env.r.x - env.r.width * 0.9, y = env.y
  await page.mouse.move(x - 40, y, { steps: 4 })
  await page.mouse.move(x, y, { steps: 4 })
  await page.mouse.down()
  await page.mouse.up()
  await expect(editando(page)).toBeVisible()
  await page.keyboard.type('Validar firmas')
  await page.keyboard.press('Enter')
  await expect.poll(async () => Object.values((await asis()).actividades).some(a => a.nombre === 'Validar firmas')).toBe(true)
  const m = await asis()
  const [clave, nueva] = Object.entries(m.actividades).find(([, a]) => a.nombre === 'Validar firmas')!
  expect(m.fases.find(f => f.actividades.includes(clave))?.nombre).toBe('Cierre')
  expect(nueva.responsable).toBe(m.actividades.a_enviar.responsable)
  // Queda dibujada (y seleccionada) con el id de su actividad.
  await expect(forma(page, 'Act_' + clave.replace(/[^A-Za-z0-9_]/g, '_'))).toBeAttached()
})

test('H5 · pasar una tarea a otro carril cambia su responsable y se avisa; Ctrl+Z lo devuelve', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H5')
  await abrirDiagrama(page)
  const carril = await page.evaluate(() => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    const l = m.get<{ get(id: string): { x: number; y: number; width: number; height: number } }>('elementRegistry').get('Carril_jefe_de_contabilidad')
    return { x: l.x, y: l.y, h: l.height }
  })
  const tarea = await page.evaluate(() => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    const t = m.get<{ get(id: string): { x: number } }>('elementRegistry').get('Act_a_registrar')
    return t.x
  })
  await encuadrar(page, ['Act_a_registrar'], { x: tarea, y: carril.y + carril.h / 2 })
  const destino = await page.evaluate(y => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    const vb = m.get<{ viewbox(): { y: number; scale: number } }>('canvas').viewbox()
    return document.querySelector('.lienzo')!.getBoundingClientRect().y + (y - vb.y) * vb.scale
  }, carril.y + carril.h / 2)
  await arrastrar(page, 'Act_a_registrar', a => ({ x: a.x, y: destino }))
  await expect.poll(async () => (await act('a_registrar')).responsable).toBe('Jefe de contabilidad')
  await expect(brindis(page)).toContainText('«Registrar partidas conciliatorias» ahora la hace «Jefe de contabilidad».')
  await deshacerEnLienzo(page)
  await expect.poll(async () => (await act('a_registrar')).responsable).toBe('Analista contable')
})

test('H6 · doble clic renombra, y el nombre llega a la ficha', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H6')
  await abrirDiagrama(page)
  await encuadrar(page, ['Act_a_archivar'])
  const t = await centro(page, 'Act_a_archivar')
  await page.mouse.dblclick(t.x, t.y)
  await expect(editando(page)).toBeVisible()
  await page.keyboard.press('Control+A')
  await page.keyboard.type('Archivar conciliación firmada')
  // Un clic fuera del lienzo termina de renombrar.
  await page.locator('.leyenda').click()
  await expect.poll(async () => (await act('a_archivar')).nombre).toBe('Archivar conciliación firmada')
  await page.getByRole('tab', { name: /^Actividades/ }).click()
  await expect(page.locator('[data-clave="a_archivar"]')).toContainText('Archivar conciliación firmada')
})

test('H7 · cambiar el tipo de tarea cambia «quién la ejecuta»; en un evento, el tipo de espera', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H7')
  await abrirDiagrama(page)
  await seleccionar(page, 'Act_a_descargar')
  await pad(page, 'replace').click()
  await expect(page.locator('.djs-popup')).toBeVisible()
  const ops = await page.locator('.djs-popup .entry').evaluateAll(es => es.map(e => e.getAttribute('data-id')))
  expect(ops.some(x => /subprocess|call-activity|transaction/.test(x || ''))).toBe(false)
  await page.locator('.djs-popup .entry[data-id="replace-with-service-task"]').click()
  await expect.poll(async () => (await act('a_descargar')).ejecucion).toBe('sistema')
  await expect(forma(page, 'Act_a_descargar').locator('.kz-lienzo-icono--sistema')).toHaveCount(1)

  // Un evento agregado después de «Descargar extracto» queda en ella; con la llave pasa a ser una espera de tiempo.
  await seleccionar(page, 'Act_a_descargar')
  await pad(page, 'append.intermediate-event').click()
  await expect.poll(async () => (await act('a_descargar')).eventos.length).toBe(1)
  const ev = (await act('a_descargar')).eventos[0]
  expect(ev).toMatchObject({ tipo: 'hito', momento: 'despues' })
  const evId = 'Ev_' + ev.id.replace(/[^A-Za-z0-9_]/g, '_')
  await expect(forma(page, evId)).toBeAttached()
  await seleccionar(page, evId)
  await pad(page, 'replace').click()
  await page.locator('.djs-popup .entry[data-id="replace-with-timer-intermediate-catch"]').click()
  await expect.poll(async () => (await act('a_descargar')).eventos[0]?.tipo).toBe('tiempo')
})

test('H8 · «Restablecer diseño» borra los ajustes de posición', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H8')
  await abrirDiagrama(page)
  await expect(page.getByRole('button', { name: 'Restablecer diseño' })).toHaveCount(0)
  await encuadrar(page, ['Act_a_cargar'])
  await arrastrar(page, 'Act_a_cargar', a => ({ x: a.x + 60, y: a.y }))
  await expect.poll(async () => ((await asis()).diagrama.formas as Record<string, { dx: number }> | undefined)?.Act_a_cargar?.dx ?? 0).toBeGreaterThan(20)
  await page.getByRole('button', { name: 'Restablecer diseño' }).click()
  await expect.poll(async () => Object.keys((await asis()).diagrama.formas ?? {}).length).toBe(0)
  await expect(page.getByRole('button', { name: 'Restablecer diseño' })).toHaveCount(0)
  // El botón desaparece: el foco no cae al body.
  await expect(lienzo(page)).toBeFocused()
})

test('H9 · con el flujo roto (ACT-04 sin entrada) no se exporta; al deshacer, sí', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama H9')
  await page.goto(`/procesos/${id}?tab=actividades`)
  await page.locator('[data-clave="a_revisar"]').focus()
  await page.keyboard.press('Alt+ArrowLeft')
  await expect(page.locator('[data-clave="a_revisar"]')).toHaveAttribute('aria-label', /^ACT-03: /)
  await pestana(page).click()
  await expect(revision(page).locator('.revd__i--error').filter({ hasText: /ACT-04 no tiene entrada/ })).toHaveCount(1)
  await expect(bloqueo(page)).toContainText('para exportar el proceso')
  await expect(pestana(page)).toHaveAccessibleName('Diagrama (hay algo por revisar)')
  await exportacionesApagadasPorErrores(page)
  // Apagado de verdad: un clic no descarga (`force`: Playwright no pulsa un botón con aria-disabled).
  let descargas = 0
  page.on('download', () => { descargas++ })
  await exportar(page, 'Exportar .bpmn').click({ force: true })
  await exportar(page, 'Exportar SVG').click({ force: true })
  await page.waitForTimeout(500)
  expect(descargas).toBe(0)
  await page.locator('.kz-head').getByRole('button', { name: /^Deshacer/ }).click()
  await expect(sinErrores(page)).toBeVisible()
  await expect(bloqueo(page)).toHaveCount(0)
  await exportacionesEncendidas(page)
})

test('con la versión bloqueada el diagrama se ve pero no se edita', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama bloqueada')
  await enviarARevisionE2E(id)
  await abrirDiagrama(page)
  await expect(page.getByText('Versión bloqueada: el diagrama se puede ver pero no editar.')).toBeVisible()
  await expect(page.locator('.lienzo-wrap--lectura')).toHaveCount(1)
  await expect(page.locator('.djs-palette .entry')).toHaveCount(0)
  // El menú de una forma solo ofrece la ficha; el doble clic no renombra.
  await seleccionar(page, 'Act_a_cargar')
  expect(await page.locator('.djs-context-pad .entry').evaluateAll(es => es.map(e => e.getAttribute('data-action')))).toEqual(['kaze-ficha'])
  const t = await centro(page, 'Act_a_cargar')
  await page.mouse.dblclick(t.x, t.y)
  await expect(editando(page)).toBeHidden()

  // Fix round 1: tampoco con el teclado ni con varias formas a la vez. Nada de esto cambia el dibujo (ni lo que exporta).
  const como = async () => page.evaluate(() => [...document.querySelectorAll('.lienzo .djs-element[data-element-id]')]
    .map(e => e.getAttribute('data-element-id') + '@' + e.getAttribute('transform') + ':' + (e.textContent || '')).join('|'))
  const antes = await como()
  await seleccionar(page, 'Act_a_cargar')
  // «E» renombra la forma seleccionada (BpmnKeyboardBindings → directEditing).
  await page.keyboard.press('e')
  await expect(editando(page)).toBeHidden()
  await page.keyboard.type('XYZ')
  await page.keyboard.press('Enter')
  // Suprimir y las flechas (mover la selección) tampoco.
  await page.keyboard.press('Delete')
  await page.keyboard.press('ArrowRight')
  // Ctrl+A selecciona todo: el menú de varias formas no ofrece alinear ni nada más.
  await page.keyboard.press('Control+a')
  await expect.poll(async () => page.locator('.djs-element.selected').count()).toBeGreaterThan(1)
  await expect(page.locator('.djs-context-pad .entry')).toHaveCount(0)
  // «S» (abrir o cerrar espacio) y arrastrar.
  await page.mouse.click((await lienzo(page).boundingBox())!.x + 8, (await lienzo(page).boundingBox())!.y + 300)
  await page.keyboard.press('s')
  const c = await centro(page, 'Act_a_cargar')
  await page.mouse.move(c.x - 30, c.y)
  await page.mouse.down()
  await page.mouse.move(c.x + 60, c.y, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(600)
  expect(await como()).toBe(antes)
  const [svg] = await Promise.all([page.waitForEvent('download'), exportar(page, 'Exportar SVG').click()])
  expect(readFileSync((await svg.path())!, 'utf8')).not.toContain('XYZ')
})

test('en el tope de actividades, una tarea nueva del lienzo no entra: avisa y no se queda en el dibujo', async ({ page }) => {
  // La semilla con 285 actividades: las de más, sin fase (no se dibujan, así el diagrama es el de siempre).
  const crudo = JSON.parse(readFileSync(path.resolve(process.cwd(), 'reference/captura/ejemplos/semilla.json'), 'utf8'))
  const doc = documentoDesdePrototipo(crudo, {})
  doc.nombre = 'E2E · Diagrama tope'
  const m = doc.versiones.asis
  for (let i = Object.keys(m.actividades).length; i < 285; i++) { const a = nuevaActividad('Relleno ' + i); m.actividades[a.clave] = a; m.sinFase.push(a.clave) }
  id = await crearProcesoE2E('E2E · Diagrama tope')
  await escribirDocumentoE2E(id, doc)
  await abrirDiagrama(page)
  const tareas = await page.locator('.djs-element[data-element-id^="Act_"]').count()
  await encuadrar(page, ['Act_a_revisar', 'Act_a_enviar'])
  await page.locator('.djs-palette .entry[data-action="create.task"]').click()
  const env = await centro(page, 'Act_a_enviar')
  await page.mouse.move(env.r.x - env.r.width * 0.9 - 40, env.y, { steps: 4 })
  await page.mouse.move(env.r.x - env.r.width * 0.9, env.y, { steps: 4 })
  await page.mouse.down()
  await page.mouse.up()
  await expect(editando(page)).toBeVisible()
  await page.keyboard.type('Una más')
  await page.keyboard.press('Enter')
  await expect(brindis(page)).toContainText('Hasta 285 actividades.')
  // El lienzo vuelve a lo que la captura tiene, y la versión sigue con sus 285.
  await expect(page.locator('.djs-element[data-element-id^="Act_"]')).toHaveCount(tareas)
  await expect(page.locator('.djs-element').filter({ hasText: 'Una más' })).toHaveCount(0)
  expect(Object.keys((await asis()).actividades)).toHaveLength(285)
  await expect(page.getByRole('button', { name: /^Deshacer/ })).toHaveAttribute('aria-disabled', 'true')
})

test('H1 · «Exportar .bpmn» baja el .bpmn directo (sin .zip), con el XML de la copia que se ve, y bpmn-moddle lo lee', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama exportar')
  await abrirDiagrama(page)
  await exportacionesEncendidas(page)
  const [descarga] = await Promise.all([page.waitForEvent('download'), exportar(page, 'Exportar .bpmn').click()])
  expect(descarga.suggestedFilename()).toBe('e2e-diagrama-exportar-as-is-v1.bpmn')
  const xml = readFileSync((await descarga.path())!, 'utf8')
  expect(xml).toBe(await bpmnGuardado())
  const { rootElement, warnings } = await new BpmnModdle().fromXML(xml)
  expect(rootElement.$type).toBe('bpmn:Definitions')
  expect(warnings).toEqual([])
  await expect(page.locator('.diagrama [role="status"]').filter({ hasText: 'Archivo entregado' })).toHaveText('Archivo entregado: e2e-diagrama-exportar-as-is-v1.bpmn.')
})

test('H1 · «Exportar SVG» baja el dibujo como .svg', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama exportar SVG')
  await abrirDiagrama(page)
  const [descarga] = await Promise.all([page.waitForEvent('download'), exportar(page, 'Exportar SVG').click()])
  expect(descarga.suggestedFilename()).toBe('e2e-diagrama-exportar-svg-as-is-v1.svg')
  const svg = readFileSync((await descarga.path())!, 'utf8')
  expect(svg).toContain('<svg')
  expect(svg).toContain('data-element-id="Act_a_cargar"')
})

test.describe('con permiso para leer el portapapeles', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] })
  test('H1 · «Copiar XML» copia el BPMN de la copia que se ve', async ({ page }) => {
    id = await crearProcesoE2E('E2E · Diagrama copiar')
    await abrirDiagrama(page)
    await exportar(page, 'Copiar XML').click()
    await expect(page.locator('.diagrama [role="status"]').filter({ hasText: 'XML copiado' }))
      .toHaveText('XML copiado. Pégalo en un archivo .bpmn para abrirlo en Bizagi u otra herramienta.')
    // El portapapeles de Windows devuelve los saltos como CRLF.
    expect((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(await bpmnGuardado())
    // Copiar no suelta el foco del botón.
    await expect(exportar(page, 'Copiar XML')).toBeFocused()
  })
})

test('fix round 1 · mover un punto de quiebre de un conector se guarda (enderezado), sin aviso de topes', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama quiebre')
  await abrirDiagrama(page)
  // Un conector con un codo: su punto de quiebre del medio.
  const con = await page.evaluate(() => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    type El = { id: string; type: string; waypoints?: { x: number; y: number }[]; source: { id: string }; target: { id: string } }
    const c = m.get<{ filter(f: (e: El) => boolean): El[] }>('elementRegistry')
      .filter(e => e.type === 'bpmn:SequenceFlow' && !!e.waypoints && e.waypoints.length >= 3)[0]
    return { id: c.id, src: c.source.id, tgt: c.target.id, p: c.waypoints![1] }
  })
  await encuadrar(page, [con.src, con.tgt])
  const punto = await page.evaluate(p => {
    const m = window.__kzModeler as unknown as { get<T>(n: string): T }
    const vb = m.get<{ viewbox(): { x: number; y: number; scale: number } }>('canvas').viewbox()
    const r = document.querySelector('.lienzo')!.getBoundingClientRect()
    return { x: r.x + (p.x - vb.x) * vb.scale, y: r.y + (p.y - vb.y) * vb.scale }
  }, con.p)
  await page.mouse.move(punto.x + 3, punto.y + 3)
  await page.mouse.move(punto.x, punto.y)
  await expect(page.locator('.djs-bendpoint').first()).toBeAttached()
  await page.mouse.down()
  await page.mouse.move(punto.x + 20, punto.y + 15, { steps: 4 })
  await page.mouse.move(punto.x + 45, punto.y + 35, { steps: 6 })
  await page.mouse.up()
  type Ruta = { puntos: [number, number][] }
  await expect.poll(async () => ((await asis()).diagrama.rutas as Record<string, Ruta> | undefined)?.[con.id]?.puntos.length ?? 0).toBeGreaterThan(1)
  const puntos = ((await asis()).diagrama.rutas as Record<string, Ruta>)[con.id].puntos
  expect(puntos.every((q, i) => i === 0 || q[0] === puntos[i - 1][0] || q[1] === puntos[i - 1][1])).toBe(true)
  await expect(brindis(page)).not.toContainText('topes')
})

test('fix round 1 · con un nombre a medio escribir en el lienzo no se exporta (el SVG saldría del lienzo)', async ({ page }) => {
  id = await crearProcesoE2E('E2E · Diagrama editando')
  await abrirDiagrama(page)
  await exportacionesEncendidas(page)
  await encuadrar(page, ['Act_a_archivar'])
  const t = await centro(page, 'Act_a_archivar')
  await page.mouse.dblclick(t.x, t.y)
  await expect(editando(page)).toBeVisible()
  await page.keyboard.type(' (borrador)')
  for (const n of EXPORTAR) await expect(exportar(page, n)).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')
  await expect(editando(page)).toBeHidden()
  await exportacionesEncendidas(page)
})
