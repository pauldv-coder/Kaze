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

/** Lo mismo con postes de 3 × 3 px cada 40 px (toda celda del índice tiene obstáculos: cada consulta de
 *  `dentro` cuenta para el trabajo, así que un estado «libre» leído de una ranura equivocada se nota) y el
 *  último tramo usado sobre el pasillo de la ruta (y = -1, desde x = -300, `largo` px): el uso que se pierda
 *  al crecer cambia costos que la búsqueda mira. 1836 nodos de las dos filas lejanas + `largo`: con 212 crece
 *  el inicio; con más, el reparto de usos; con menos, la búsqueda. */
function conPostes(R: typeof Nuevo | typeof Ref, largo: number) {
  const xs: number[] = []; for (let x = -1200; x <= 400; x++) xs.push(x)
  const ys: number[] = []; for (let y = -300; y <= 300; y++) ys.push(y)
  const obstaculos: Nuevo.Obstaculo[] = []
  for (let x = -1180; x <= 380; x += 40) for (let y = -280; y <= 280; y += 40) obstaculos.push({ id: 'p' + x + '_' + y, x: x + 7, y: y + 13, w: 3, h: 3 })
  const r = R.crearRuteador({ obstaculos, canales: { xs, ys }, area: { x1: -5000, y1: -1000, x2: 5000, y2: 1000 } })
  r.marcarUsada([{ x: -900, y: 150 }, { x: 100, y: 150 }])
  r.marcarUsada([{ x: -900, y: 160 }, { x: 100, y: 160 }])
  if (largo) r.marcarUsada([{ x: -300, y: -1 }, { x: -300 + largo, y: -1 }])
  const ruta = r.ruta({ rect: { x: 0, y: -5, w: 10, h: 10 }, lados: ['E'] }, { rect: { x: -600, y: -5, w: 10, h: 10 }, lados: ['E'] })
  const otra = r.ruta({ rect: { x: -300, y: 100, w: 10, h: 10 }, lados: ['S'] }, { rect: { x: 200, y: -200, w: 10, h: 10 }, lados: ['N', 'O'] })
  return { ruta, otra, trabajo: r.trabajo(), agotado: r.agotado() }
}

describe('la tabla dispersa del A* crece en cualquier momento sin cambiar la ruta', () => {
  it.each([0, 293, 294, 295, 1200])('extra = %i px de tramo usado', extra => {
    const esperado = escenario(Ref, extra)
    expect(esperado.ruta).not.toBeNull()
    expect(escenario(Nuevo, extra)).toEqual(esperado)
  }, 60_000)
  it.each([0, 200, 211, 212, 213, 214, 220, 300])('con postes: tramo usado de %i px sobre el pasillo', largo => {
    const esperado = conPostes(Ref, largo)
    expect(esperado.ruta).not.toBeNull()
    expect(conPostes(Nuevo, largo)).toEqual(esperado)
  }, 60_000)
})
