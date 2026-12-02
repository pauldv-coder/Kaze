'use client'

/* El diagrama del documento Word (Task 6.3): el BPMN con las opciones por defecto (`OPCIONES_LIENZO`: fases,
   entregables y números, las `OPCIONES_DIAGRAMA` de documento.js), calculado UNA vez en un Web Worker propio.

   Por qué un worker aparte y no el de la revisión del editor (`useRevisionDiagrama`):
   - `generarBPMN` no corre en el hilo principal (Task 4.7b: ~0,5 s con 200 pasos, más en los topes).
   - El worker del editor calcula el diagrama de la copia que se ve y, con la pestaña Diagrama montada, con las
     casillas de SU barra (`pedirDiagrama`): el modal tendría que pisarlas mientras está abierto (y la pestaña,
     detrás, dibujaría otra cosa), o esperar a que coincidieran.
   - De una versión en revisión o aprobada, el documento se arma con la ficha de la fotografía (nombre, disparador,
     resultados…, que entran en el diagrama): no es la copia que revisa el editor.
   Así que se crea otro worker del mismo archivo (`revision.worker.ts`, el mismo chunk), se le pide el diagrama
   con `lienzo: OPCIONES_LIENZO` y se termina al responder. La revisión que bloquea la exportación sigue siendo la
   del editor (`revisionBloquea`). Si el worker no se puede crear o se cae, se calcula aquí, diferido. */
import { calcularRevision, OPCIONES_LIENZO, type DiagramaLienzo, type PedidoRevision, type RespuestaRevision } from '@/lib/captura/bpmn/revision'
import type { ProcesoVista, VersionId } from '@/lib/captura/tipos'

export interface CalculoDiagrama {
  /** El diagrama; rechaza si el cálculo falla o se cancela. */
  promesa: Promise<DiagramaLienzo>
  /** Termina el worker (y rechaza la promesa si aún no respondió). */
  cancelar: () => void
}

export function calcularDiagramaDocumento(proc: ProcesoVista, version: VersionId): CalculoDiagrama {
  let worker: Worker | null = null
  let temporizador: ReturnType<typeof setTimeout> | null = null
  let terminado = false
  let rechazar: (e: Error) => void = () => {}
  const cerrar = () => {
    terminado = true
    worker?.terminate()
    worker = null
    if (temporizador) clearTimeout(temporizador)
    temporizador = null
  }
  const promesa = new Promise<DiagramaLienzo>((resolver, rechazo) => {
    rechazar = rechazo
    const listo = (d: DiagramaLienzo | null | undefined, error?: string) => {
      if (terminado) return
      cerrar()
      if (d) resolver(d)
      else rechazo(new Error(error || 'sin diagrama'))
    }
    // Sin worker: diferido (no en el render ni en el clic), como `useRevisionDiagrama`.
    const aqui = () => {
      worker?.terminate()
      worker = null
      if (terminado) return
      temporizador = setTimeout(() => {
        temporizador = null
        try { listo(calcularRevision(proc, version, OPCIONES_LIENZO).diagrama) } catch (e) { listo(null, e instanceof Error ? e.message : String(e)) }
      }, 0)
    }
    try {
      worker = new Worker(new URL('./revision.worker.ts', import.meta.url))
      worker.onmessage = (e: MessageEvent<RespuestaRevision>) => { const r = e.data; listo(r.ok ? r.diagrama : null, r.ok ? undefined : r.error) }
      worker.onerror = e => { e.preventDefault(); aqui() }
      worker.onmessageerror = () => aqui()
      worker.postMessage({ id: 1, proc, version, lienzo: OPCIONES_LIENZO } satisfies PedidoRevision)
    } catch {
      aqui()
    }
  })
  // Nadie la espera hasta que se exporta: un rechazo (cancelar) no es un error sin manejar.
  promesa.catch(() => {})
  return { promesa, cancelar: () => { if (terminado) return; cerrar(); rechazar(new Error('cancelado')) } }
}
