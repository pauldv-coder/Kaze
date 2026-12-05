import { type Page } from '@playwright/test'

/* Los Web Workers de la página bajo control del test (de la Task 6.3, e2e/documento.spec.ts; también los usa
   e2e/enviar-revision.spec.ts, Task 7.1). */

/** Los Web Workers de la página, controlados desde el test (un `Worker` propio, instalado antes que la página):
 *  - `retener()`: lo que la página manda a los workers que ya existen se guarda sin enviar hasta `soltar()`. Con el
 *    del editor, su revisión «todavía se calcula» y el editor sigue mostrando la anterior.
 *  - `retenerNuevos()`: lo mismo con los que se creen desde ahora (hasta `soltar()`).
 *  - `fallar(n)`: los n workers siguientes que se creen contestan a cada pedido `{ ok: false }`, sin calcular.
 *  - `cambiarXml(xml)`: desde ahora, a quien escucha con `onmessage` le llega cada respuesta que trae un diagrama con
 *    ese BPMN en lugar del calculado (la revisión, la calculada); null lo deja de cambiar. Así se dibuja un diagrama
 *    que el documento no da (Task 7.1: uno que pesa más que el tope del SVG).
 *  - `creados()` y `recibidos()`: los workers creados y las respuestas que llegaron. */
export interface WorkersE2E {
  retener(): void; retenerNuevos(): void; soltar(): void; fallar(n: number): void; cambiarXml(xml: string | null): void; creados(): number; recibidos(): number
}
export async function controlarWorkers(page: Page) {
  await page.addInitScript(() => {
    // Sin campos de clase: la función viaja como texto (`toString`) y un helper del transpilador no existiría allí.
    const W = window.Worker
    const estado = new Map<Worker, { retenido: unknown[][] | null; falla: boolean }>()
    let porFallar = 0
    let recibidos = 0
    let nuevosRetenidos = false
    let xmlFalso: string | null = null
    const cambiar = (ev: MessageEvent): MessageEvent => {
      const d = ev.data as { ok?: boolean; diagrama?: { xml?: unknown } | null } | null
      if (xmlFalso === null || !d || !d.ok || !d.diagrama || typeof d.diagrama.xml !== 'string') return ev
      return new MessageEvent('message', { data: { ...d, diagrama: { ...d.diagrama, xml: xmlFalso } } })
    }
    class Controlado extends W {
      constructor(url: string | URL, op?: WorkerOptions) {
        super(url, op)
        estado.set(this, { retenido: nuevosRetenidos ? [] : null, falla: porFallar > 0 })
        if (porFallar > 0) porFallar -= 1
        this.addEventListener('message', () => { recibidos += 1 })
      }
      set onmessage(fn: ((this: Worker, ev: MessageEvent) => unknown) | null) {
        super.onmessage = fn ? (ev: MessageEvent) => fn.call(this, cambiar(ev)) : null
      }
      get onmessage(): ((this: Worker, ev: MessageEvent) => unknown) | null { return super.onmessage }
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
      cambiarXml: x => { xmlFalso = x },
      creados: () => estado.size,
      recibidos: () => recibidos,
    }
    ;(window as unknown as { __kzWorkers: WorkersE2E }).__kzWorkers = control
  })
  const llamar = (que: keyof WorkersE2E, n?: number | string | null) => page.evaluate(([q, x]) => {
    const c = (window as unknown as { __kzWorkers: WorkersE2E }).__kzWorkers
    return q === 'fallar' ? (c.fallar(x as number), 0) : q === 'cambiarXml' ? (c.cambiarXml(x as string | null), 0)
      : q === 'creados' ? c.creados() : q === 'recibidos' ? c.recibidos() : (c[q](), 0)
  }, [que, n ?? null] as const)
  return {
    retener: () => llamar('retener'), retenerNuevos: () => llamar('retenerNuevos'), soltar: () => llamar('soltar'), fallar: (n: number) => llamar('fallar', n),
    cambiarXml: (xml: string | null) => llamar('cambiarXml', xml), creados: () => llamar('creados'), recibidos: () => llamar('recibidos'),
  }
}
