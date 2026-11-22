/* Sonda de tipos del sistema de diseño: no se ejecuta (Vitest solo recoge *.test.ts), la
   compila `npx tsc --noEmit`. Fija que las props aceptan los datos tal como salen del modelo
   (`lib/captura/tipos.ts`, `fasesTablero`), con las llamadas literales del prototipo
   (actividades.jsx:136 y decisiones.jsx:90 / tabs.jsx:569). Si un tipo de prop se vuelve a
   estrechar más que el modelo (objetivo: string | null, estado: string, decide: string | null,
   tipo: string, clase: string | null), `tsc` falla aquí antes que en los ports de 4.7 y 4.9. */
import { ColumnaFase, TableroFases, TarjetaActividad, TarjetaDecision } from '@/components/kaze'
import { aplicarTablero, fasesTablero, secuencia, type FaseTablero } from '@/lib/captura/modelo'
import type { Decision, Version } from '@/lib/captura/tipos'

declare const modelo: Version
declare const d: Decision
declare const bloq: boolean
declare const fase: FaseTablero

export const tablero = (
  <TableroFases fases={fasesTablero(modelo)} compacto soloLectura={bloq}
    onCambio={f => aplicarTablero(modelo, f)} />
)

export const tarjeta = (
  <TarjetaDecision {...d} estado={d.estado === 'sugerencia' ? 'sugerencia' : d.estado} secuencia={secuencia(modelo)} />
)

export const tarjetaIA = <TarjetaDecision {...d} estado="sugerencia" secuencia={secuencia(modelo)} />

// Las piezas del tablero, también sueltas con una fase del modelo.
export const columna = <ColumnaFase {...fase} />
export const tarjetaActividad = <TarjetaActividad {...fase.actividades[0]} />
