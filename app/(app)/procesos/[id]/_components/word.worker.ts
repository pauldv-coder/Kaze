/* El Web Worker del documento Word (Task 6.3): carga la librería `docx` (`cargarDocx`, un `import('docx')`) y arma y
   empaqueta el .docx (`armarYEmpaquetar`). Lo crea `generadorEnWorker` (generador-word.ts), uno por exportación.

   Por qué en un worker: el runtime de Turbopack guarda la promesa de cada chunk y, si el chunk no cargó (sin red),
   la deja rechazada para siempre en esa página: un segundo `import('docx')` en el hilo principal fallaría igual
   aunque la red ya hubiera vuelto. Un worker nuevo tiene su propio runtime, así que «Reintentar» vuelve a pedir el
   chunk de verdad, como el <script> que el prototipo quitaba y volvía a poner. De paso, armar y empaquetar (Packer)
   no ocupa el hilo principal. */
import { armarYEmpaquetar, cargarDocx, type EntradaArmado } from '@/lib/captura/word'

export type PedidoWord = { tipo: 'cargar' } | { tipo: 'armar'; entrada: EntradaArmado }
export type RespuestaWord =
  | { tipo: 'cargado'; ok: boolean }
  | { tipo: 'armado'; ok: true; blob: Blob }
  | { tipo: 'armado'; ok: false; error: string }

/** Lo que este archivo usa del ámbito del worker (el `lib` del tsconfig es el de `dom`, no `webworker`). */
interface AmbitoWorker {
  onmessage: ((e: MessageEvent<PedidoWord>) => void) | null
  postMessage(m: RespuestaWord): void
}

const ambito = self as unknown as AmbitoWorker

ambito.onmessage = async e => {
  const p = e.data
  if (p.tipo === 'cargar') {
    try {
      await cargarDocx()
      ambito.postMessage({ tipo: 'cargado', ok: true })
    } catch {
      ambito.postMessage({ tipo: 'cargado', ok: false })
    }
    return
  }
  try {
    const D = await cargarDocx()
    ambito.postMessage({ tipo: 'armado', ok: true, blob: await armarYEmpaquetar(D, p.entrada) })
  } catch (error) {
    ambito.postMessage({ tipo: 'armado', ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
