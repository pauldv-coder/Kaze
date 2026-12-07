import { test, expect, type Page } from '@playwright/test'
import * as M from '@/lib/captura/modelo'
import { calcularRevision, OPCIONES_LIENZO } from '@/lib/captura/bpmn/revision'
import { leerDocumento } from '@/lib/captura/documento'
import type { ProcesoDoc } from '@/lib/captura/tipos'
import { MAX_SVG } from '@/lib/captura/svg'
import { documentoAlTope } from '../tests/captura/_corpus-hostil'
import { borrarProcesoE2E, crearProcesoE2E, idDeAccion, solicitudesE2E } from './_datos'
import { controlarWorkers } from './_workers'
import { esAccion } from './_acciones'

/* Task 7.4b (spec §5.3 y §6.5, decisión del usuario 2026-12-06): los topes que suman formas al diagrama están puestos para
   que el SVG de envío del documento con TODO al tope (`documentoAlTope` del corpus de la 4.6c: actividades, cada una con su
   carril, su fase y su entregable; decisiones con todas sus salidas; los eventos de la versión; las notas; los pools
   externos hasta TOPE_POOLS) quepa en MAX_SVG (2 MB). Fix round 1 (punto medio medido, regla del controlador), dos casos:
   - el realista: nombres de actividad de 70 caracteres (como la medida de la 7.1) y los demás textos del dibujo de 40,
     con un 10 % de margen (≤ 1,8 MB);
   - el extremo: TODOS los textos del dibujo de 70 caracteres, sin margen (≤ MAX_SVG): un documento al tope siempre se
     puede enviar.
   Se mide lo que de verdad viaja: el editor dibuja ese diagrama (su BPMN, el de `calcularRevision` con OPCIONES_LIENZO, le
   llega por el worker en lugar del de la semilla: `cambiarXml`, como en la 7.1), le quita las capas de interacción y llama a
   la acción. La prueba lee el SVG del cuerpo de esa llamada y la corta: no se crea ninguna solicitud. bpmn-js necesita un
   navegador de verdad (getBBox), por eso es un e2e. Solo en escritorio: el dibujo no depende del ancho de la ventana.
   Corta la acción por su id del manifiesto del build: corre contra `next start`. */

const MARGEN = 0.9 * MAX_SVG
const mb = (b: number) => (b / (1024 * 1024)).toFixed(3) + ' MB'

let id: string | null = null
test.afterEach(async () => { if (id) await borrarProcesoE2E(id); id = null })

const pestana = (page: Page, t: string) => page.getByRole('tablist', { name: 'Vistas del proceso' }).getByRole('tab', { name: new RegExp('^' + t) })
const enviar = (page: Page) => page.getByRole('button', { name: 'Enviar As-Is v1 a revisión', exact: true })
const errorEnvio = (page: Page) => page.locator('.aprob-prep').getByRole('alert')

/** Los bytes del SVG que el editor manda a enviarARevisionAction para el documento `doc` (la llamada se corta). */
async function pesoDelEnvio(page: Page, doc: ProcesoDoc, caso: string): Promise<number> {
  expect(leerDocumento(JSON.parse(JSON.stringify(doc))).descartes).toEqual([])          // dentro de los topes
  const vista = M.conInfoDeVersiones(doc, { asis: { numero: 1, estado: 'borrador' }, tobe: null })
  const xml = calcularRevision(vista, 'asis', OPCIONES_LIENZO).diagrama?.xml
  if (!xml) throw new Error('sin diagrama')

  id = await crearProcesoE2E('E2E · SVG al tope')
  const w = await controlarWorkers(page)
  const accion = idDeAccion('enviarARevisionAction')
  expect(accion).not.toBeNull()
  let recibir: (cuerpo: string) => void = () => {}
  const cuerpo = new Promise<string>(r => { recibir = r })
  await page.route(u => u.pathname.startsWith('/procesos/'), async route => {
    if (!esAccion(route.request(), accion)) return route.fallback()
    recibir(route.request().postData() ?? '')
    await route.abort('failed')
  })
  await page.goto(`/procesos/${id}?tab=fases`)
  await expect(page.getByRole('textbox', { name: 'Nombre de la fase' }).first()).toBeVisible()
  // Desde aquí, el diagrama que trae un worker es el del documento al tope: el que se dibuja al enviar.
  await w.cambiarXml(xml)
  await pestana(page, 'Aprobación').click()
  await expect(enviar(page)).not.toHaveAttribute('aria-disabled', { timeout: 30_000 })
  await enviar(page).click()
  // Si pasara de MAX_SVG, el editor no llamaría a la acción: lo diría junto al botón, con el peso.
  const llego = await Promise.race([cuerpo, errorEnvio(page).waitFor({ timeout: 150_000 }).then(() => null)])
  if (llego === null) throw new Error('No se llamó a la acción: ' + await errorEnvio(page).textContent())
  // El SVG de bpmn-js empieza con la declaración XML y un comentario: se busca el argumento que lleva el <svg.
  const svg = (JSON.parse(llego) as unknown[]).find((x): x is string => typeof x === 'string' && x.includes('<svg'))
  if (!svg) throw new Error('la llamada no lleva el SVG: ' + llego.slice(0, 200))
  const bytes = Buffer.byteLength(svg, 'utf8')
  console.log('[svg] ' + caso + ': ' + mb(bytes) + ' (' + bytes + ' bytes; margen ' + mb(MARGEN) + ', MAX_SVG ' + mb(MAX_SVG) + ')')
  // Es el dibujo del documento al tope (el de la semilla pesa unos KB) y ya sin las capas de interacción.
  expect(bytes).toBeGreaterThan(MAX_SVG / 2)
  expect(svg).not.toContain('djs-hit')
  // La llamada se cortó: no hay solicitud.
  expect(await solicitudesE2E(id)).toEqual([])
  return bytes
}

test('el SVG de envío del documento con todo al tope y nombres largos pesa como mucho el 90 % de MAX_SVG', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio', 'el dibujo no depende del ancho de la ventana')
  test.slow()
  expect(await pesoDelEnvio(page, documentoAlTope({ nombres: 70 }), 'todo al tope, nombres de 70')).toBeLessThanOrEqual(MARGEN)
})

test('con todos los textos del dibujo de 70 caracteres, el SVG de envío cabe en MAX_SVG', async ({ page }, info) => {
  test.skip(info.project.name !== 'escritorio', 'el dibujo no depende del ancho de la ventana')
  test.slow()
  expect(await pesoDelEnvio(page, documentoAlTope({ nombres: 70, largo: 70 }), 'todo al tope, todos los textos de 70')).toBeLessThanOrEqual(MAX_SVG)
})
