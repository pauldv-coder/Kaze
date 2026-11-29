/* La revisión del diagrama del editor, fuera del hilo principal (Task 4.7b, spec §5.3).

   `generarBPMN` + `revisarDiagrama` de un proceso realista de 200 pasos tardan ~0,5 s (medido en la 4.7b,
   después del A* con arrays tipados). `useDeferredValue` difería el render, pero el cálculo es un solo bloque
   síncrono: tras cada cambio el hilo quedaba ocupado ese medio segundo y lo que se escribía en el campo
   siguiente se congelaba. El editor lo calcula en un Web Worker (app/(app)/procesos/[id]/_components/
   revision.worker.ts); aquí va lo que no depende del navegador: el cálculo y el orden de los pedidos.
   Lógica pura: nada de `window`, `self` ni `Worker`. */
import { generarBPMN } from './generar'
import { revisarDiagrama, type ResultadoRevision } from './validar'
import type { ProcesoVista, VersionId } from '../tipos'

/** La revisión de la versión `version` (o del As-Is si no existe), con las opciones por defecto: lo mismo
 *  que calculaba el editor en su `useMemo`. */
export function revisionDe(proc: ProcesoVista, version: VersionId): ResultadoRevision {
  const m = proc.versiones[version] ?? proc.versiones.asis
  return revisarDiagrama(proc, m, generarBPMN(proc, m))
}

/** Lo que el editor le manda al worker y lo que vuelve. `ok: false`: el cálculo lanzó (un defecto del
 *  diagrama, no del documento: el documento ya pasó por el lector al cargar y al guardar). */
export interface PedidoRevision { id: number; proc: ProcesoVista; version: VersionId }
export type RespuestaRevision = { id: number; ok: true; revision: ResultadoRevision } | { id: number; ok: false; error: string }

/** Un pedido en vuelo; de los que llegan mientras tanto solo importa el último, que sale cuando vuelve el
 *  anterior. Así un worker lento no acumula una cola de cálculos viejos, y lo que se pinta siempre es más
 *  nuevo que lo que había. */
export class PlanificadorRevision<P, R> {
  private n = 0
  private enVuelo: { id: number; pedido: P } | null = null
  private pendiente: { pedido: P } | null = null

  constructor(private readonly enviar: (id: number, pedido: P) => void, private readonly alResultado: (r: R) => void) {}

  pedir(pedido: P): void {
    if (this.enVuelo) { this.pendiente = { pedido }; return }
    this.salir(pedido)
  }

  /** La respuesta del pedido `id`. Una que no es la del pedido en vuelo (repetida, de otro) se ignora. */
  recibir(id: number, r: R): void {
    if (!this.enVuelo || this.enVuelo.id !== id) return
    this.enVuelo = null
    const sig = this.pendiente
    this.pendiente = null
    if (sig) this.salir(sig.pedido)
    this.alResultado(r)
  }

  /** El cálculo remoto ya no responde (el worker no cargó o se cayó): se olvida lo que había y se devuelve
   *  lo último pedido, para calcularlo de otro modo. null si no había nada. */
  fallar(): P | null {
    const ultimo = this.pendiente ?? this.enVuelo
    this.enVuelo = null
    this.pendiente = null
    return ultimo ? ultimo.pedido : null
  }

  private salir(pedido: P): void {
    const id = ++this.n
    this.enVuelo = { id, pedido }
    this.enviar(id, pedido)
  }
}
