/* El Web Worker de la revisión del diagrama (Task 4.7b, spec §5.3): calcula `generarBPMN` + `revisarDiagrama`
   fuera del hilo principal y, si el pedido trae `lienzo` (Task 5.2), también el diagrama de la pestaña Diagrama.
   Lo crea `useRevisionDiagrama` (usar-revision.ts), y el bundler de Next lo empaqueta aparte (un `new Worker(new URL(…))` con este archivo). */
import { calcularRevision, type PedidoRevision, type RespuestaRevision } from '@/lib/captura/bpmn/revision'

/** Lo que este archivo usa del ámbito del worker (el `lib` del tsconfig es el de `dom`, no `webworker`). */
interface AmbitoWorker {
  onmessage: ((e: MessageEvent<PedidoRevision>) => void) | null
  postMessage(m: RespuestaRevision): void
}

const ambito = self as unknown as AmbitoWorker

ambito.onmessage = e => {
  const { id, proc, version, lienzo } = e.data
  let r: RespuestaRevision
  try {
    r = { id, ok: true, ...calcularRevision(proc, version, lienzo) }
  } catch (error) {
    // Un fallo del cálculo vuelve como valor: el worker sigue vivo para el pedido siguiente.
    r = { id, ok: false, error: error instanceof Error ? error.message : String(error) }
  }
  ambito.postMessage(r)
}
