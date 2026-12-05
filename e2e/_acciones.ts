import { type Page, type Request } from '@playwright/test'
import { idDeAccion } from './_datos'

/* Las server actions de la página bajo control del test (de la Task 6.3, e2e/documento.spec.ts; también las usa
   e2e/enviar-revision.spec.ts, Task 7.1). Una acción es un POST a la página con la cabecera `next-action`: su id, el del
   manifiesto del build (`idDeAccion`, por eso estas pruebas corren contra `next start`). Next las despacha de a una: la
   siguiente no sale hasta que vuelve la anterior. */

/** El POST de la acción con ese id. */
export const esAccion = (r: Request, accion: string | null): boolean => r.method() === 'POST' && !!accion && r.headers()['next-action'] === accion

/** Retiene la llamada a la acción `nombre` hasta `soltar()`; `retenidas` cuenta las que llegaron. */
export async function retenerAccion(page: Page, nombre: string) {
  const accion = idDeAccion(nombre)
  let soltar!: () => void
  const suelto = new Promise<void>(r => { soltar = r })
  const estado = { retenidas: 0, soltar: () => soltar() }
  await page.route(u => u.pathname.startsWith('/procesos/'), async route => {
    if (!esAccion(route.request(), accion)) return route.fallback()
    estado.retenidas++
    await suelto
    await route.continue()
  })
  return estado
}

/** Las próximas `n` llamadas a la acción `nombre` desde `cortar(n)` fallan como un corte de red (`route.abort`). */
export async function cortarAccion(page: Page, nombre: string) {
  const accion = idDeAccion(nombre)
  const estado = { porCortar: 0, cortadas: 0 }
  await page.route(u => u.pathname.startsWith('/procesos/'), async route => {
    if (!esAccion(route.request(), accion) || estado.porCortar === 0) return route.fallback()
    estado.porCortar--
    estado.cortadas++
    await route.abort('failed')
  })
  return { cortar: (n = 1) => { estado.porCortar += n }, cortadas: () => estado.cortadas }
}

/** Las próximas `n` llamadas a la acción `nombre` desde `fallar(n)` vuelven con un 500 sin llegar al servidor (no
 *  corren): en el cliente, una excepción que no es un corte de red ni la navegación de Next (como un 5xx, o una acción
 *  que el servidor ya no reconoce tras un despliegue). Fix round 1 de la 7.2–7.4, A-M2. */
export async function fallarAccion(page: Page, nombre: string) {
  const accion = idDeAccion(nombre)
  const estado = { porFallar: 0, falladas: 0 }
  await page.route(u => u.pathname.startsWith('/procesos/'), async route => {
    if (!esAccion(route.request(), accion) || estado.porFallar === 0) return route.fallback()
    estado.porFallar--
    estado.falladas++
    await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' })
  })
  return { fallar: (n = 1) => { estado.porFallar += n }, falladas: () => estado.falladas }
}

/** Las llamadas a esas acciones, en orden: `nombre>` cuando sale y `<nombre` cuando llega su respuesta (la acción ya
 *  corrió en el servidor; el cuerpo, el árbol RSC, puede seguir llegando y Next cortarlo), o `x nombre` si falló sin
 *  respuesta. */
export function registrarAcciones(page: Page, nombres: string[]): string[] {
  const ids = new Map(nombres.map(n => [idDeAccion(n), n] as const))
  const de = (r: Request) => (r.method() === 'POST' ? ids.get(r.headers()['next-action'] ?? null) : undefined)
  const orden: string[] = []
  const respondidas = new WeakSet<Request>()
  page.on('request', r => { const n = de(r); if (n) orden.push(n + '>') })
  page.on('response', res => { const r = res.request(); const n = de(r); if (n) { respondidas.add(r); orden.push('<' + n) } })
  page.on('requestfailed', r => { const n = de(r); if (n && !respondidas.has(r)) orden.push('x ' + n) })
  return orden
}
