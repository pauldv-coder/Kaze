'use client'

/* El generador del .docx en un Web Worker (Task 6.3; el porqué, en word.worker.ts). `generadorEnWorker` crea el worker y
   le pide cargar la librería: resuelve cuando está cargada y rechaza con `Error('red')` si no carga (el worker no
   arrancó o el chunk de `docx` no llegó), como `cargarDocx`. Cada exportación usa un worker nuevo y lo termina al
   acabar (`cerrar`). Sin `Worker` (no debería pasar), arma en este hilo (`generadorAqui`). */
import { generadorAqui, type EntradaArmado, type GeneradorWord } from '@/lib/captura/word'
import type { PedidoWord, RespuestaWord } from './word.worker'

export function generadorEnWorker(): Promise<GeneradorWord> {
  let worker: Worker
  try {
    worker = new Worker(new URL('./word.worker.ts', import.meta.url))
  } catch {
    return generadorAqui()
  }
  const w = worker
  const pedir = (p: PedidoWord) => w.postMessage(p)
  return new Promise<GeneradorWord>((resolver, rechazar) => {
    let cargado = false
    let pendiente: { res: (b: Blob) => void; rej: (e: Error) => void } | null = null
    const caer = (e: Error) => {
      w.terminate()
      if (!cargado) rechazar(e)
      else if (pendiente) { const p = pendiente; pendiente = null; p.rej(e) }
    }
    // El script del worker no llegó (sin red) o el worker se cayó.
    w.onerror = ev => { ev.preventDefault(); caer(new Error(cargado ? 'armar' : 'red')) }
    w.onmessageerror = () => caer(new Error('armar'))
    const armar = (entrada: EntradaArmado) => new Promise<Blob>((res, rej) => {
      pendiente = { res, rej }
      pedir({ tipo: 'armar', entrada })
    })
    w.onmessage = (ev: MessageEvent<RespuestaWord>) => {
      const r = ev.data
      if (r.tipo === 'cargado') {
        if (r.ok) { cargado = true; resolver({ armar, cerrar: () => w.terminate() }) } else caer(new Error('red'))
        return
      }
      if (!pendiente) return
      const p = pendiente
      pendiente = null
      if (r.ok) p.res(r.blob)
      else p.rej(new Error(r.error))
    }
    pedir({ tipo: 'cargar' })
  })
}
