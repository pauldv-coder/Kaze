import { test, expect, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { crearProcesoE2E, borrarProcesoE2E, contarProcesosE2E, leerProcesoE2E } from './_datos'

/* Task 4.6b · Con la sesión caducada, una server action lleva a /login.

   Antes, el proxy respondía un 307 a /login también al POST de la acción: `fetch` lo seguía, Next recibía
   HTML y el cliente lanzaba «An unexpected response was received from the server», que no navega. Ahora el
   proxy deja pasar POST + `next-action` (lib/supabase/middleware.ts) y la guardia de la acción redirige.

   «Caducada» se reproduce borrando las cookies del contexto justo antes de disparar la acción: para el
   servidor es lo mismo que una sesión vencida que ya no se puede refrescar (getUser() sin usuario).
   Del editor: la conciliación al montar y, desde la 4.7b (con los campos de Resumen), editar un campo: acaba
   en /login sin quedarse reintentando. */

const caducar = (page: Page) => page.context().clearCookies()

test.describe('desde la interfaz', () => {
  test('eliminar en la lista lleva a /login y no borra', async ({ page }) => {
    const nombre = `E2E · Sesión caducada al eliminar ${Date.now()}`
    const id = await crearProcesoE2E(nombre)
    try {
      await page.goto('/procesos')
      const fila = page.getByRole('row', { name: new RegExp(nombre) })
      await fila.getByRole('button', { name: `Eliminar ${nombre}`, exact: true }).click()
      const confirmar = page.getByRole('alertdialog')
      await expect(confirmar).toBeVisible()
      await caducar(page)
      await confirmar.getByRole('button', { name: 'Eliminar', exact: true }).click()
      await expect(page).toHaveURL(/\/login(\?|$)/)
      await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
      expect(await contarProcesosE2E(nombre)).toBe(1)
    } finally {
      await borrarProcesoE2E(id)
    }
  })

  test('crear un proceso lleva a /login y no crea nada', async ({ page }) => {
    const nombre = `E2E · Sesión caducada al crear ${Date.now()}`
    await page.goto('/procesos')
    await page.getByRole('button', { name: 'Nuevo proceso' }).click()
    const dialogo = page.getByRole('dialog')
    await dialogo.getByLabel('Nombre del proceso').fill(nombre)
    await dialogo.getByLabel('Cliente').selectOption({ label: 'Despacho Andrade & Vega' })
    await caducar(page)
    await dialogo.getByRole('button', { name: 'Crear proceso' }).click()
    await expect(page).toHaveURL(/\/login(\?|$)/)
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
    expect(await contarProcesosE2E(nombre)).toBe(0)
  })

  test('el editor, al volver con Atrás/Adelante sin sesión, lleva a /login (revisionProcesoAction al montar)', async ({ page }) => {
    const nombre = `E2E · Sesión caducada en el editor ${Date.now()}`
    const id = await crearProcesoE2E(nombre)
    // Qué server actions salen, para saber que /login llegó por la acción y no por un GET de la página
    // (que el proxy también manda a /login): si Next pidiera la página al volver, esto pasaría en falso.
    const acciones: string[] = []
    page.on('request', r => { if (r.method() === 'POST' && r.headers()['next-action']) acciones.push(new URL(r.url()).pathname) })
    try {
      await page.goto('/procesos')
      await page.getByRole('link', { name: nombre }).click()                       // navegación de cliente
      await expect(page.getByRole('heading', { level: 1, name: nombre })).toBeVisible()
      // Atrás a la lista (las migas se ocultan a 400 px: se usa el historial, que vale en los dos proyectos).
      await page.goBack()
      await expect(page.getByRole('heading', { name: 'Captura de procesos' })).toBeVisible()
      acciones.length = 0
      await caducar(page)
      // Adelante: Next restaura el editor de su caché sin pedir la página; el editor monta y concilia.
      await page.goForward()
      await expect(page).toHaveURL(/\/login(\?|$)/)
      await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
      expect(acciones).toContain(`/procesos/${id}`)
    } finally {
      await borrarProcesoE2E(id)
    }
  })

  test('editar un campo del editor lleva a /login, sin quedarse reintentando ni escribir', async ({ page }) => {
    const nombre = `E2E · Sesión caducada en un campo ${Date.now()}`
    const id = await crearProcesoE2E(nombre)
    const guardados: number[] = []
    page.on('request', r => {
      if (r.method() === 'POST' && r.headers()['next-action'] && (r.postData() ?? '').includes('Objetivo sin sesión')) guardados.push(Date.now())
    })
    try {
      await page.goto(`/procesos/${id}`)
      const objetivo = page.getByLabel('Objetivo', { exact: true })
      await expect(objetivo).toBeVisible()
      const antes = await leerProcesoE2E(id)
      await caducar(page)
      await objetivo.fill('Objetivo sin sesión')
      await objetivo.press('Tab')
      // El guardado sale tras la demora, la acción redirige y la cola no lo toma por un corte de red.
      await expect(page).toHaveURL(/\/login(\?|$)/, { timeout: 10_000 })
      await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
      // Más que la primera espera de un reintento (1 s) y que la demora: si reintentara, saldría otro.
      await page.waitForTimeout(3000)
      expect(guardados).toHaveLength(1)
      const despues = await leerProcesoE2E(id)
      expect([despues.rev, despues.documento.objetivo]).toEqual([antes.rev, antes.documento.objetivo])
    } finally {
      await borrarProcesoE2E(id)
    }
  })

  test('invitar en /admin lleva a /login (requireAdmin)', async ({ page }) => {
    await page.goto('/admin')
    await page.getByPlaceholder('Nombre').fill('E2E Sesión caducada')
    // .test no existe: si la acción llegara a correr, no saldría ningún correo a nadie.
    await page.getByPlaceholder('Correo').fill(`e2e-caducada-${Date.now()}@cota.test`)
    await caducar(page)
    await page.getByRole('button', { name: 'Generar invitación' }).click()
    await expect(page).toHaveURL(/\/login(\?|$)/)
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
  })

  test('cambiar la contraseña lleva a /login (requireSesion) y no a «Auth session missing!»', async ({ page }) => {
    await page.goto('/cuenta/contrasena')
    // Distintas a propósito: si la guardia no fuera primero, acabaría en «Las contraseñas no coinciden».
    await page.getByPlaceholder('Nueva contraseña').fill('una-contrasena-1')
    await page.getByPlaceholder('Confirmar contraseña').fill('otra-contrasena-2')
    await caducar(page)
    await page.getByRole('button', { name: 'Guardar' }).click()
    await expect(page).toHaveURL(/\/login(\?|$)/)
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeVisible()
  })
})

/* (a) y (b) · Lo que un anónimo puede hacer con la cabecera. Peticiones a mano, sin cookies. */
test.describe('peticiones sin sesión', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  // Los ids de acción salen del build (`next start`); con `next dev` el manifiesto vive en otro sitio.
  const MANIFIESTO = path.resolve(process.cwd(), '.next/server/server-reference-manifest.json')
  const idDe = (nombre: string): string | null => {
    if (!existsSync(MANIFIESTO)) return null
    const m = JSON.parse(readFileSync(MANIFIESTO, 'utf8')) as { node: Record<string, { exportedName?: string }> }
    return Object.entries(m.node).find(([, v]) => v.exportedName === nombre)?.[0] ?? null
  }
  const INVENTADO = '7f' + '0'.repeat(40)
  // Lo que delataría que se pintó la página protegida: el título de la lista, la sidebar del layout de
  // (app) o el nombre de un cliente del seed.
  const PROTEGIDO = /Captura de procesos|Cerrar sesión|Despacho Andrade/

  test('(a) un GET con next-action sigue yendo a /login', async ({ request, baseURL }) => {
    for (const ruta of ['/procesos', '/admin', '/cuenta/contrasena']) {
      const r = await request.get(ruta, { headers: { 'next-action': INVENTADO, origin: baseURL! }, maxRedirects: 0 })
      expect(r.status(), ruta).toBe(307)
      expect(new URL(r.headers().location, baseURL).pathname, ruta).toBe('/login')
    }
  })

  test('un POST sin next-action sigue yendo a /login', async ({ request, baseURL }) => {
    const r = await request.post('/procesos', { multipart: { x: '1' }, headers: { origin: baseURL! }, maxRedirects: 0 })
    expect(r.status()).toBe(307)
    expect(new URL(r.headers().location, baseURL).pathname).toBe('/login')
  })

  // Desde Next 16.5 (Task 7.8, 7.8-I1) un id desconocido con cuerpo de acción (texto o multipart) responde 409
  // «Server Action unavailable.» con `x-nextjs-action-not-found: 1`; el urlencoded sigue en el 404. Con 16.2.10 eran
  // los tres 404. Lo que se fija es lo mismo: nunca un 200 y nunca la página protegida.
  test('(b) un id de acción inventado no pinta la página protegida', async ({ request, baseURL }) => {
    for (const ruta of ['/procesos', '/admin', '/cuenta/contrasena', '/proyectos']) {
      for (const [tipo, cuerpo, estado] of [
        ['text/plain;charset=UTF-8', '[]', 409],
        ['multipart/form-data; boundary=----x', '------x--\r\n', 409],
        ['application/x-www-form-urlencoded', 'a=1', 404],
      ] as const) {
        const r = await request.post(ruta, {
          headers: { 'next-action': INVENTADO, 'content-type': tipo, origin: baseURL! }, data: cuerpo, maxRedirects: 0,
        })
        const texto = await r.text()
        expect(r.status(), `${ruta} ${tipo}`).toBe(estado)
        if (estado === 409) expect(r.headers()['x-nextjs-action-not-found'], `${ruta} ${tipo}`).toBe('1')
        expect(texto, `${ruta} ${tipo}`).not.toMatch(PROTEGIDO)
      }
    }
  })

  // Desde Next 16.5 (Task 7.8, 7.8-I1) la redirección de una acción por fetch responde 200 (no 303): la manda
  // `x-action-redirect` y el cuerpo puede traer ya el RSC del destino (aquí /login, pública).
  test('(b) una acción real sin sesión responde con redirección de acción a /login, sin la página', async ({ request, baseURL }) => {
    const eliminar = idDe('eliminarProcesoAction')
    const guardar = idDe('guardarProcesoAction')
    test.skip(!eliminar || !guardar, 'sin manifiesto del build (correr contra `next start`)')
    for (const [ruta, accion, args] of [
      ['/procesos', eliminar!, ['00000000-0000-4000-8000-000000000000']],
      ['/procesos/00000000-0000-4000-8000-000000000000', guardar!, ['00000000-0000-4000-8000-000000000000', {}, 0, '00000000-0000-4000-8000-000000000000']],
    ] as const) {
      const r = await request.post(ruta, {
        headers: { 'next-action': accion, 'content-type': 'text/plain;charset=UTF-8', accept: 'text/x-component', origin: baseURL! },
        data: JSON.stringify(args), maxRedirects: 0,
      })
      expect(r.status(), ruta).toBe(200)
      expect(r.headers()['x-action-redirect'] ?? '', ruta).toMatch(/^\/login(;|$)/)
      expect(await r.text(), ruta).not.toMatch(PROTEGIDO)
    }
  })
})
