'use client'

/* La revisión del diagrama del editor, calculada en un Web Worker (Task 4.7b, spec §5.3).

   Por qué un worker y no otra cosa (medido en la 4.7b, con el A* de arrays tipados ya puesto): un proceso
   realista de 200 pasos tarda ~0,45–0,6 s en `generarBPMN` + `revisarDiagrama`, y el cálculo es UN bloque.
   - `useDeferredValue` (lo de la 4.6c) difiere el render, pero no parte el cálculo: tras cada cambio el hilo
     quedaba ese medio segundo ocupado y lo que se escribía en el campo siguiente se congelaba.
   - Un debounce solo lo cambia de sitio: el bloque llega igual, cuando el usuario ya volvió a escribir.
   - Trocearlo cediendo el hilo exigiría reescribir el enrutado (el A*) como un cálculo reanudable.
   - El worker lo saca entero del hilo principal sin tocar el algoritmo; lo que cuesta es copiar el documento
     (structured clone, unos ms).
   Un pedido en vuelo y, de los que llegan mientras tanto, solo el último (`PlanificadorRevision`). Si el
   worker no se puede crear o se cae, se calcula aquí, diferido: como antes, pero sin perder la revisión. */
import { useEffect, useRef, useState } from 'react'
import { PlanificadorRevision, revisionDe, type PedidoRevision, type RespuestaRevision } from '@/lib/captura/bpmn/revision'
import type { ResultadoRevision } from '@/lib/captura/bpmn/validar'
import type { ProcesoVista, VersionId } from '@/lib/captura/tipos'

type Pedido = Omit<PedidoRevision, 'id'>

/** La revisión de `version` en `proc`; null hasta que llega la primera (y siempre en el servidor y en la
 *  hidratación: los efectos solo corren en el cliente). Mientras se recalcula, se ve la anterior. Si el
 *  cálculo falla, null (y el error en la consola): sin revisión no se marca nada, pero el editor sigue. */
export function useRevisionDiagrama(proc: ProcesoVista, version: VersionId): ResultadoRevision | null {
  const [revision, setRevision] = useState<ResultadoRevision | null>(null)
  const pedir = useRef<((p: Pedido) => void) | null>(null)

  // El worker se crea DENTRO del efecto (StrictMode monta, desmonta y vuelve a montar) y se termina al salir.
  useEffect(() => {
    let vivo = true
    let worker: Worker | null = null
    let temporizador: ReturnType<typeof setTimeout> | null = null
    const aplicar = (r: RespuestaRevision | { ok: true; revision: ResultadoRevision }) => {
      if (!vivo) return
      if (r.ok) setRevision(r.revision)
      else { console.error('No se pudo revisar el diagrama: ' + r.error); setRevision(null) }
    }
    // Sin worker: diferido (no en el render), el último gana.
    const calcularAqui = (p: Pedido) => {
      if (temporizador) clearTimeout(temporizador)
      temporizador = setTimeout(() => {
        temporizador = null
        try { aplicar({ ok: true, revision: revisionDe(p.proc, p.version) }) } catch (e) { aplicar({ id: 0, ok: false, error: e instanceof Error ? e.message : String(e) }) }
      }, 0)
    }
    const plan = new PlanificadorRevision<Pedido, RespuestaRevision>(
      (id, p) => { worker?.postMessage({ id, ...p } satisfies PedidoRevision) },
      aplicar,
    )
    const caer = () => {
      worker?.terminate()
      worker = null
      const ultimo = plan.fallar()
      if (ultimo) calcularAqui(ultimo)
    }
    try {
      worker = new Worker(new URL('./revision.worker.ts', import.meta.url))
      worker.onmessage = (e: MessageEvent<RespuestaRevision>) => plan.recibir(e.data.id, e.data)
      worker.onerror = e => { e.preventDefault(); console.error('El cálculo del diagrama en segundo plano falló: se calcula aquí.'); caer() }
      worker.onmessageerror = () => caer()
    } catch {
      worker = null
    }
    pedir.current = p => { if (worker) plan.pedir(p); else calcularAqui(p) }
    return () => {
      vivo = false
      pedir.current = null
      worker?.terminate()
      if (temporizador) clearTimeout(temporizador)
    }
  }, [])

  // Va después del efecto que crea el worker: en el montaje corre detrás de él.
  useEffect(() => { pedir.current?.({ proc, version }) }, [proc, version])

  return revision
}
