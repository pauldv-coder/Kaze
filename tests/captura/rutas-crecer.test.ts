import { describe, it, expect } from 'vitest'
import * as Nuevo from '@/lib/captura/bpmn/rutas'
import * as Ref from './_rutas-referencia'

/* La tabla de nodos del A* (lib/captura/bpmn/rutas.ts, modo disperso: rejillas de más de 2^17 nodos) empieza
   con 4096 ranuras y se duplica al pasar de la mitad. Al crecer, el array se cambia por otro: un índice o una
   referencia al array de antes que se use después escribe en el que se tiró. Estas pruebas hacen crecer la
   tabla en cada sitio donde se crean nodos —el reparto de los tramos usados, el estado inicial y los vecinos
   de cada expansión— y comparan contra el ruteador de antes de los arrays tipados (`_rutas-referencia.ts`).

   Rejilla: canales cada 1 px (1601 × 601 líneas; la ventana de 240 px deja 1081 × 481 = 520 000 nodos,
   disperso). Dos tramos usados de 1000 px en y = 150 y 160 y uno de `extra` px en y = 170: cada px usado
   dentro de la ventana crea un nodo antes del estado inicial. Con extra = 294 son 2048 justo, y el nodo
   inicial es el que hace crecer la tabla (el fallo que encontró la revisión: el costo 0 del inicio se
   escribía en el array viejo, la cadena de predecesores daba la vuelta al inicio y la reconstrucción no
   terminaba). Con extra > 294 crece repartiendo los usos; con extra < 294, durante la búsqueda. */

function escenario(R: typeof Nuevo | typeof Ref, extra: number) {
  const xs: number[] = []; for (let x = -1200; x <= 400; x++) xs.push(x)
  const ys: number[] = []; for (let y = -300; y <= 300; y++) ys.push(y)
  const r = R.crearRuteador({ obstaculos: [], canales: { xs, ys }, area: { x1: -5000, y1: -1000, x2: 5000, y2: 1000 } })
  r.marcarUsada([{ x: -900, y: 150 }, { x: 100, y: 150 }])
  r.marcarUsada([{ x: -900, y: 160 }, { x: 100, y: 160 }])
  if (extra) r.marcarUsada([{ x: -900, y: 170 }, { x: -900 + extra, y: 170 }])
  const ruta = r.ruta({ rect: { x: 0, y: -5, w: 10, h: 10 }, lados: ['E'] }, { rect: { x: -600, y: -5, w: 10, h: 10 }, lados: ['E'] })
  // Una segunda ruta con el mismo ruteador: ve los tramos de la primera y reusa la tabla ya crecida.
  const otra = r.ruta({ rect: { x: -300, y: 100, w: 10, h: 10 }, lados: ['S'] }, { rect: { x: 200, y: -200, w: 10, h: 10 }, lados: ['N', 'O'] })
  return { ruta, otra, trabajo: r.trabajo(), agotado: r.agotado() }
}

describe('la tabla dispersa del A* crece en cualquier momento sin cambiar la ruta', () => {
  it.each([0, 150, 290, 292, 293, 294, 295, 296, 298, 400, 1200])('extra = %i px de tramo usado', extra => {
    const esperado = escenario(Ref, extra)
    expect(esperado.ruta).not.toBeNull()
    expect(escenario(Nuevo, extra)).toEqual(esperado)
  }, 60_000)
})
