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
import {
  calcularRevision, estadoDeRespuesta, PlanificadorRevision, type DiagramaLienzo, type EstadoRevision, type OpcionesLienzo, type PedidoRevision,
  type RespuestaRevision,
} from '@/lib/captura/bpmn/revision'
import type { ProcesoVista, VersionId } from '@/lib/captura/tipos'

type Pedido = Omit<PedidoRevision, 'id'>

/** El diagrama del lienzo con el pedido del que salió (Task 5.2): la pestaña solo deja editar el lienzo cuando lo
 *  dibujado es de la copia que se ve (`proc`), porque `sincronizar` lee su mapa y su geometría contra ella. */
export type DiagramaCalculado = DiagramaLienzo & { proc: ProcesoVista; version: VersionId; op: OpcionesLienzo }

/** La revisión de `version` en `proc`: `calculando` hasta que llega la primera (y siempre en el servidor y en
 *  la hidratación: los efectos solo corren en el cliente). Mientras se recalcula, se ve la anterior. Si el
 *  cálculo falla, `fallo` (y el error en la consola): el editor sigue, pero lo dice y lo trata como bloqueante
 *  (`alertaDiagrama`, `revisionBloquea`), nunca como «sin errores».
 *  Con `lienzo` (la pestaña Diagrama montada, Task 5.2), cada pedido trae también el diagrama del lienzo con esas
 *  opciones, del mismo worker: `diagrama` es el último que llegó (null hasta el primero). */
export function useRevisionDiagrama(proc: ProcesoVista, version: VersionId, lienzo: OpcionesLienzo | null = null): { revision: EstadoRevision; diagrama: DiagramaCalculado | null } {
  const [revision, setRevision] = useState<EstadoRevision>({ tipo: 'calculando' })
  const [diagrama, setDiagrama] = useState<DiagramaCalculado | null>(null)
  const pedir = useRef<((p: Pedido) => void) | null>(null)

  // El worker se crea DENTRO del efecto (StrictMode monta, desmonta y vuelve a montar) y se termina al salir.
  useEffect(() => {
    let vivo = true
    let worker: Worker | null = null
    let temporizador: ReturnType<typeof setTimeout> | null = null
    // Los pedidos que salieron al worker, por id: la respuesta no trae el documento (sería copiarlo de vuelta).
    const enviados = new Map<number, Pedido>()
    const aplicar = (r: RespuestaRevision, p: Pedido | undefined) => {
      if (!vivo) return
      if (!r.ok) console.error('No se pudo revisar el diagrama: ' + r.error)
      setRevision(estadoDeRespuesta(r))
      if (r.ok && r.diagrama && p && p.lienzo) setDiagrama({ ...r.diagrama, proc: p.proc, version: p.version, op: p.lienzo })
    }
    // Sin worker: diferido (no en el render), el último gana.
    const calcularAqui = (p: Pedido) => {
      if (temporizador) clearTimeout(temporizador)
      temporizador = setTimeout(() => {
        temporizador = null
        try { aplicar({ id: 0, ok: true, ...calcularRevision(p.proc, p.version, p.lienzo) }, p) } catch (e) { aplicar({ id: 0, ok: false, error: e instanceof Error ? e.message : String(e) }, p) }
      }, 0)
    }
    const plan = new PlanificadorRevision<Pedido, RespuestaRevision>(
      (id, p) => { enviados.set(id, p); worker?.postMessage({ id, ...p } satisfies PedidoRevision) },
      r => { const p = enviados.get(r.id); enviados.delete(r.id); aplicar(r, p) },
    )
    const caer = () => {
      worker?.terminate()
      worker = null
      enviados.clear()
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
  useEffect(() => { pedir.current?.({ proc, version, lienzo }) }, [proc, version, lienzo])

  return { revision, diagrama }
}
