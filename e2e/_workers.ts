import { type Page } from '@playwright/test'

/* Los Web Workers de la página bajo control del test (de la Task 6.3, e2e/documento.spec.ts; también los usa
   e2e/enviar-revision.spec.ts, Task 7.1). */

/** Los Web Workers de la página, controlados desde el test (un `Worker` propio, instalado antes que la página):
 *  - `retener()`: lo que la página manda a los workers que ya existen se guarda sin enviar hasta `soltar()`. Con el
 *    del editor, su revisión «todavía se calcula» y el editor sigue mostrando la anterior.
 *  - `retenerNuevos()`: lo mismo con los que se creen desde ahora (hasta `soltar()`).
 *  - `fallar(n)`: los n workers siguientes que se creen contestan a cada pedido `{ ok: false }`, sin calcular.
 *  - `creados()` y `recibidos()`: los workers creados y las respuestas que llegaron. */
export interface WorkersE2E { retener(): void; retenerNuevos(): void; soltar(): void; fallar(n: number): void; creados(): number; recibidos(): number }
export async function controlarWorkers(page: Page) {
  await page.addInitScript(() => {
    // Sin campos de clase: la función viaja como texto (`toString`) y un helper del transpilador no existiría allí.
    const W = window.Worker
    const estado = new Map<Worker, { retenido: unknown[][] | null; falla: boolean }>()
    let porFallar = 0
    let recibidos = 0
    let nuevosRetenidos = false
    class Controlado extends W {
      constructor(url: string | URL, op?: WorkerOptions) {
        super(url, op)
        estado.set(this, { retenido: nuevosRetenidos ? [] : null, falla: porFallar > 0 })
        if (porFallar > 0) porFallar -= 1
        this.addEventListener('message', () => { recibidos += 1 })
      }
      postMessage(...a: unknown[]): void {
        const e = estado.get(this)
        if (e?.retenido) { e.retenido.push(a); return }
        if (e?.falla) {
          const id = (a[0] as { id?: number } | null)?.id ?? 0
          setTimeout(() => this.dispatchEvent(new MessageEvent('message', { data: { id, ok: false, error: 'falla de prueba' } })), 0)
          return
        }
        ;(W.prototype.postMessage as (...x: unknown[]) => void).apply(this, a)
      }
    }
    window.Worker = Controlado
    const control: WorkersE2E = {
      retener: () => { estado.forEach(e => { e.retenido = e.retenido ?? [] }) },
      retenerNuevos: () => { nuevosRetenidos = true },
      soltar: () => { nuevosRetenidos = false; estado.forEach((e, w) => { const r = e.retenido; e.retenido = null; r?.forEach(a => w.postMessage(...(a as [unknown]))) }) },
      fallar: n => { porFallar = n },
      creados: () => estado.size,
      recibidos: () => recibidos,
    }
    ;(window as unknown as { __kzWorkers: WorkersE2E }).__kzWorkers = control
  })
  const llamar = (que: keyof WorkersE2E, n?: number) => page.evaluate(([q, x]) => {
    const c = (window as unknown as { __kzWorkers: WorkersE2E }).__kzWorkers
    return q === 'fallar' ? (c.fallar(x as number), 0) : q === 'creados' ? c.creados() : q === 'recibidos' ? c.recibidos() : (c[q](), 0)
  }, [que, n] as const)
  return {
    retener: () => llamar('retener'), retenerNuevos: () => llamar('retenerNuevos'), soltar: () => llamar('soltar'), fallar: (n: number) => llamar('fallar', n),
    creados: () => llamar('creados'), recibidos: () => llamar('recibidos'),
  }
}
