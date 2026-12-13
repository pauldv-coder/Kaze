import { test, expect } from '@playwright/test'

/* ESCENARIOS A1–A2 de la lista de Captura de procesos.
   Por debajo de 768 px la sidebar se colapsa a un header y su <nav> queda oculto
   (`hidden … md:flex` en app/(app)/_components/sidebar.tsx): con display:none el enlace
   no está en el árbol de accesibilidad y getByRole no lo ve. El ítem activo solo se
   comprueba, entonces, en el proyecto de escritorio. */
const ESCRITORIO = 768

test('A1 · la lista y el ítem activo', async ({ page }) => {
  await page.goto('/procesos')
  if ((page.viewportSize()?.width ?? 0) >= ESCRITORIO) {
    await expect(page.getByRole('link', { name: 'Captura de procesos' })).toHaveClass(/font-semibold/)
  }
  await expect(page.getByRole('heading', { name: 'Captura de procesos' })).toBeVisible()
  // El proceso de ejemplo que siembra scripts/seed.ts (solo local, A3-014): su fila lleva el código del
  // documento, el cliente, el proyecto A3 y el estado de su única versión.
  const fila = page.getByRole('row', { name: /Conciliación bancaria mensual/ })
  await expect(fila).toContainText('PR-CON-01')
  await expect(fila).toContainText('Despacho Andrade & Vega')
  await expect(fila).toContainText('A3-014')
  await expect(fila).toContainText('Borrador')
  // A 400 px nada desborda a lo ancho: la tabla scrollea dentro de su propio contenedor.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('A2 · nuevo proceso con cliente obligatorio y A3 filtrado', async ({ page }) => {
  // Nombre único por corrida: el proceso queda en la base y este archivo corre en DOS
  // proyectos (escritorio y móvil). Con un nombre fijo, la segunda corrida encontraría
  // dos filas y el modo estricto de Playwright fallaría en el último expect.
  const nombre = `E2E · Radicación de facturas ${Date.now()}`
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const dialogo = page.getByRole('dialog')
  await dialogo.getByLabel('Nombre del proceso').fill(nombre)
  await expect(dialogo.getByRole('button', { name: 'Crear proceso' })).toBeDisabled()
  await dialogo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  const opciones = dialogo.getByLabel('Proyecto A3 (opcional)').locator('option')
  // No basta con que A3-014 esté: `toContainText` casa por SUBSECUENCIA y pasaría igual SIN filtrar.
  // El seed trae 8 proyectos, 2 de Despacho Andrade & Vega → «Sin proyecto A3» + esos 2.
  // Los 2 los fija tests/data/procesos.test.ts, para que un cambio del seed falle allí con su porqué.
  await expect(opciones).toContainText(['A3-014'])
  await expect(opciones).toHaveCount(3)
  await dialogo.getByRole('button', { name: 'Crear proceso' }).click()
  // El editor llega en F4: por ahora la URL del proceso existe aunque la ruta aún no.
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)
  await page.goto('/procesos')
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toContainText('Borrador')
})

/* Crea su propio proceso y lo borra: autocontenido, porque corre en los dos proyectos.
   Un proceso recién creado no tiene solicitudes, así que su fila SÍ ofrece «Eliminar».
   El caso contrario (con solicitudes no aparece el enlace) necesita una solicitud, que
   hoy solo se puede fabricar escribiendo en la base a mano: queda para la 8.1 con el seed. */
test('A3 · eliminar un proceso desde la lista', async ({ page }) => {
  const nombre = `E2E · Proceso desechable ${Date.now()}`
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const nuevo = page.getByRole('dialog')
  await nuevo.getByLabel('Nombre del proceso').fill(nombre)
  await nuevo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  await nuevo.getByRole('button', { name: 'Crear proceso' }).click()
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)

  await page.goto('/procesos')
  const fila = page.getByRole('row', { name: new RegExp(nombre) })
  await expect(fila).toBeVisible()
  // Nombre accesible PROPIO por fila: sin el aria-label, la lista de elementos de un lector de
  // pantalla muestra N botones «Eliminar» indistinguibles. `exact` para que lo compruebe de verdad:
  // por defecto `name` casa por subcadena y «Eliminar» a secas pasaría igual.
  await fila.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).click()

  // alertdialog, no dialog: es una confirmación destructiva y así no se confunde con el
  // diálogo de «Nuevo proceso». El foco por defecto es «Cancelar», nunca el destructivo.
  const confirmar = page.getByRole('alertdialog')
  await expect(confirmar).toContainText(`¿Eliminar «${nombre}»? No se puede deshacer.`)
  await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await confirmar.getByRole('button', { name: 'Eliminar' }).click()

  // eliminarProcesoAction ya hace revalidatePath + redirect('/procesos'): la fila se va sola.
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toHaveCount(0)
})

/** Deja un proceso nuevo en la lista y devuelve su nombre. */
async function crearProceso(page: import('@playwright/test').Page, etiqueta: string) {
  const nombre = `E2E · ${etiqueta} ${Date.now()}`
  await page.goto('/procesos')
  await page.getByRole('button', { name: 'Nuevo proceso' }).click()
  const nuevo = page.getByRole('dialog')
  await nuevo.getByLabel('Nombre del proceso').fill(nombre)
  await nuevo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
  await nuevo.getByRole('button', { name: 'Crear proceso' }).click()
  await expect(page).toHaveURL(/\/procesos\/[0-9a-f-]{36}/)
  return nombre
}

test('A4 · el borrado correcto no pinta NEXT_REDIRECT, anuncia y devuelve el foco', async ({ page }) => {
  const nombre = await crearProceso(page, 'Proceso anunciado')

  /* El fallo que esto vigila duraba ~130 ms: `redirect()` lanza NEXT_REDIRECT y el reducer de
     server actions RECHAZA la promesa de la acción antes de navegar, así que un try/catch en el
     cliente lo pintaba como si fuera un error del usuario. Un assert posterior no lo vería, así
     que se instala un MutationObserver que apunta CUALQUIER texto con NEXT_REDIRECT que toque el
     DOM. Va en addInitScript, que corre antes que el script de la página en cada navegación. */
  await page.addInitScript(() => {
    const visto: string[] = []
    ;(window as unknown as { __redirectVisto: string[] }).__redirectVisto = visto
    const mirar = (n: Node) => {
      const t = n.textContent ?? ''
      if (t.includes('NEXT_REDIRECT')) visto.push(t.slice(0, 160))
    }
    new MutationObserver(ms => {
      for (const m of ms) {
        if (m.type === 'characterData') mirar(m.target)
        m.addedNodes.forEach(mirar)
      }
    }).observe(document, { childList: true, subtree: true, characterData: true })
  })

  await page.goto('/procesos')
  const fila = page.getByRole('row', { name: new RegExp(nombre) })
  await expect(fila).toBeVisible()
  await fila.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar', exact: true }).click()
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toHaveCount(0)

  expect(await page.evaluate(() => (window as unknown as { __redirectVisto: string[] }).__redirectVisto)).toEqual([])
  // El diálogo se cierra solo al desaparecer la fila (el éxito no vuelve por el await).
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(page.getByRole('status')).toHaveText('Proceso eliminado')
  // El disparador se desmontó con su fila: sin devolver el foco acabaría en <body>. El ancla es el
  // <h1>, que necesita tabIndex={-1} (ANCLA_FOCO en app/(app)/procesos/procesos-tabla.tsx).
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('procesos-titulo')
})

test('A5 · con el borrado en vuelo no se puede cancelar ni cerrar', async ({ page }) => {
  const nombre = await crearProceso(page, 'Proceso lento')
  await page.goto('/procesos')

  // Se frena la respuesta de la server action para que «en vuelo» sea un estado observable.
  // 1200 ms y no 2500: el retraso se come el presupuesto de los expect de más abajo.
  await page.route('**/procesos', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await new Promise(r => setTimeout(r, 1200))
    // Si algo canceló el POST mientras dormía, fallback() rechaza DENTRO del handler y la corrida
    // se cae por un fallo de infraestructura, no del código bajo prueba.
    try { await route.fallback() } catch { /* petición ya cancelada */ }
  })

  const fila = page.getByRole('row', { name: new RegExp(nombre) })
  await fila.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).click()
  const confirmar = page.getByRole('alertdialog')
  await confirmar.getByRole('button', { name: 'Eliminar', exact: true }).click()

  // Si el diálogo se cerrara aquí, el borrado seguiría y un fallo (23503, red caída) se escribiría
  // dentro de un diálogo ya display:none: el usuario no vería nada.
  await expect(confirmar.getByRole('button', { name: 'Eliminando…' })).toBeDisabled()
  await expect(confirmar.getByRole('button', { name: 'Cancelar' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(confirmar).toBeVisible()

  // Timeout generoso: al llegar aquí ya se han gastado los 1200 ms del retraso artificial, y los
  // 5 s por defecto de expect dejaban la corrida al borde (falló 1 de 12 por timeout en móvil).
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toHaveCount(0, { timeout: 15_000 })
})

test('A6 · si el borrado falla, no se anuncia ni se mueve el foco y la fila sigue', async ({ page }) => {
  const nombre = await crearProceso(page, 'Proceso que sobrevive')
  await page.goto('/procesos')

  /* La señal de «acabo de borrar» se pone ANTES del await y solo se retira si la promesa resuelve,
     así que cualquier rechazo que no sea el redirect del éxito —red caída, 500, sesión caducada,
     un intruso sin fila en profiles— la dejaba pegada. Aquí se aborta el POST de la acción para
     reproducir esa familia entera con el caso más barato. */
  await page.route('**/procesos', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    await route.abort('failed')
  })

  const fila = page.getByRole('row', { name: new RegExp(nombre) })
  await fila.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar', exact: true }).click()

  // El fallo de transporte tira la pantalla al error boundary (precio aceptado de no envolver la
  // acción en try/catch). Lo que importa es lo que pasa al VOLVER a la lista.
  await page.unroute('**/procesos')
  await page.goto('/procesos')

  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('')
  expect(await page.evaluate(() => document.activeElement?.id ?? '')).not.toBe('procesos-titulo')

  // Y la señal no se queda para envenenar la visita siguiente.
  await page.goto('/procesos')
  await expect(page.getByRole('status')).toHaveText('')

  // Limpieza: el proceso sigue vivo, así que se borra de verdad para no dejar basura.
  await page.getByRole('row', { name: new RegExp(nombre) })
    .getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Eliminar', exact: true }).click()
  await expect(page.getByRole('row', { name: new RegExp(nombre) })).toHaveCount(0, { timeout: 15_000 })
})
