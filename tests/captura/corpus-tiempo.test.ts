import { describe, it, expect } from 'vitest'
import * as M from '@/lib/captura/modelo'
import { leerDocumento } from '@/lib/captura/documento'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { flujoDelModelo, narradorDePasos, narrarActividad, narrarProceso, sipocDe } from '@/lib/captura/narrador'
import { anexosDe } from '@/lib/captura/anexos'
import { armarFotografia, contenidoPublico, leerFotografia } from '@/lib/captura/fotografia'
import { personasDeSeleccion, reglasEnvio, seleccionInicial } from '@/lib/captura/aprobacion'
import { corpusHostil, todoUsaTodo } from './_corpus-hostil'
import { mismoJson } from '@/lib/captura/json'
import { fusionarTrasBloqueo } from '@/lib/captura/editor'
import { revisarDecision } from '@/lib/captura/secuencia'
import { documentoParaGuardar } from '@/lib/data/procesos'

/* Spec §5.3 (Task 4.6c): todo lo que consume el documento es lineal. Cada documento del corpus hostil
   (dentro de los topes) pasa por cada consumidor en menos de 1 s: el mejor de dos intentos (el trabajo
   es determinista; el reloj no). Varios corren en el servidor: la página pública /aprobar/[token]
   (contenidoPublico), el envío a revisión (generarBPMN, revisarDiagrama, armarFotografia…) y la carga
   del editor (leerDocumento). */

const TOPE_MS = 1000

function medir(f: () => unknown): number {
  let ms = Infinity
  for (let i = 0; i < 2; i++) { const t0 = performance.now(); f(); ms = Math.min(ms, performance.now() - t0) }
  return ms
}

describe('corpus hostil: cada consumidor en menos de 1 s', () => {
  it.each(corpusHostil())('%s', (_, d) => {
    expect(leerDocumento(JSON.parse(JSON.stringify(d))).descartes).toEqual([])   // dentro de los topes
    const m = d.versiones.asis
    const vista = M.conInfoDeVersiones(d, { asis: { numero: 1, estado: 'borrador' }, tobe: null })
    const gen = generarBPMN(vista, vista.versiones.asis)
    const anexos = anexosDe(m)
    const foto = armarFotografia(d, 'asis', 1)
    const sel = seleccionInicial(d.participantes, null)
    const flujo = flujoDelModelo(m)
    const primera = Object.keys(m.actividades)[0]
    const tobe = M.crearTobe(m)
    const conTobe = { ...d, versiones: { asis: m, tobe } }
    const copia = JSON.parse(JSON.stringify(d))
    const mapaTobe = Object.fromEntries(Object.keys(m.actividades).map((k, i) => [k, 'a_nueva' + i]).concat(m.decisiones.map((x, i) => [x.clave, 'd_nueva' + i])))
    const tablero = M.fasesTablero(m)
    const tiempos: Record<string, number> = {
      leerDocumento: medir(() => leerDocumento(d)),
      generarBPMN: medir(() => generarBPMN(vista, vista.versiones.asis)),
      revisarDiagrama: medir(() => revisarDiagrama(vista, vista.versiones.asis, gen)),
      narrarProceso: medir(() => narrarProceso(d, m, { anexos })),
      narrarActividad: medir(() => narrarActividad(d, m, primera, { anexos })),
      flujoDelModelo: medir(() => flujoDelModelo(m)),
      sipocDe: medir(() => sipocDe(d, m, flujo)),
      anexosDe: medir(() => anexosDe(m)),
      formatosDelModelo: medir(() => M.formatosDelModelo(m)),
      secuencia: medir(() => M.secuencia(m)),
      avisos: medir(() => M.avisos(d, m)),
      porPreguntar: medir(() => M.porPreguntar(m)),
      roles: medir(() => M.roles(m)),
      crearTobe: medir(() => M.crearTobe(m)),
      cambiosFrenteAsis: medir(() => { Object.values(tobe.actividades).forEach(a => M.cambioFrenteAsis(m, tobe, a)); M.eliminadasFrenteAsis(m, tobe) }),
      armarFotografia: medir(() => armarFotografia(d, 'asis', 1)),
      leerFotografia: medir(() => leerFotografia(JSON.parse(JSON.stringify(foto)))),
      contenidoPublico: medir(() => contenidoPublico(foto)),
      reglasEnvio: medir(() => reglasEnvio(d, m, sel, 0)),
      personasDeSeleccion: medir(() => personasDeSeleccion(d, 'CBM', sel)),
      // Ronda 4 de la revisión: los que faltaban.
      leerDocumentoConTobe: medir(() => leerDocumento(conTobe, true)),
      mismoJson: medir(() => mismoJson(d, copia)),
      fusionarTrasBloqueo: medir(() => fusionarTrasBloqueo(vista, d, { asis: { numero: 1, estado: 'revision' }, tobe: null })),
      documentoParaGuardar: medir(() => documentoParaGuardar(d)),
      remapearDiagrama: medir(() => M.remapearDiagrama(m.diagrama, mapaTobe)),
      // La pestaña Actividades narra cada paso: con un narrador armado una vez (narradorDePasos).
      narrarTodasLasActividades: medir(() => { const paso = narradorDePasos(d, m, { anexos }); Object.keys(m.actividades).forEach(k => paso(k)) }),
      revisarTodasLasDecisiones: medir(() => { const seq = M.secuencia(m); m.decisiones.forEach(x => revisarDecision(x, seq)) }),
      fasesTablero: medir(() => M.fasesTablero(m)),
      aplicarTablero: medir(() => M.aplicarTablero(M.clonar(m), tablero)),
      ponerEnFase: medir(() => { const c = M.clonar(m); M.ponerEnFase(c, primera, m.fases[m.fases.length - 1]?.id ?? null, 0) }),
    }
    console.log('[corpus] ' + _ + ' · ' + Object.entries(tiempos).map(([k, v]) => k + ' ' + Math.round(v)).join(', '))
    const lentos = Object.entries(tiempos).filter(([, v]) => v >= TOPE_MS).map(([k, v]) => k + ' ' + Math.round(v) + ' ms')
    expect(lentos).toEqual([])
  }, 900_000)
})

describe('avisos de orden de los entregables', () => {
  it('cuando todo usa todo, como mucho TOPE_AVISOS_ORDEN avisos (cada uno repite el entregable)', () => {
    const d = todoUsaTodo()
    const orden = M.avisos(d, d.versiones.asis).filter(a => /que entrega ACT-\d+ más adelante/.test(a.texto))
    expect(orden).toHaveLength(M.TOPE_AVISOS_ORDEN)
  })
})
