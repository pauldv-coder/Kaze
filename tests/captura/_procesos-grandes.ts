// tests/captura/_procesos-grandes.ts  (no termina en .test.ts: Vitest no lo corre)
/* Procesos grandes deterministas (las claves no salen de uid()) para medir el diagrama (Task 4.6c, spec
   §5.3): los realistas de las medidas de la ronda 3 y el más hostil dentro de los topes. */
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import * as M from '@/lib/captura/modelo'
import type { Actividad, Decision, Evento, Fase, ProcesoDoc, TipoEvento } from '@/lib/captura/tipos'
import { TOPES } from '@/lib/captura/documento'
import { semillaPrototipo } from './_fixtures'

const pad = (i: number) => String(i).padStart(4, '0')
const clave = (i: number) => 'a_' + pad(i)
const evento = (id: string, tipo: TipoEvento, extra: Partial<Evento> = {}): Evento => ({ ...M.nuevoEvento(tipo), id, ...extra })

/** Un proceso realista de `n` actividades: fases de 10, un rol cada 8 actividades, una decisión de dos
 *  salidas cercanas cada 5, un mensaje con el cliente cada 10 y un límite de tiempo cada 15. */
export function procesoRealista(n: number): ProcesoDoc {
  const d = documentoDesdePrototipo(semillaPrototipo(), {})
  const roles = Math.max(1, Math.ceil(n / 8))
  const actividades: Record<string, Actividad> = {}
  const fases: Fase[] = []
  for (let i = 0; i < n; i++) {
    const k = clave(i)
    const a = M.nuevaActividad('Revisar el paso ' + i, { clave: k, responsable: 'Rol ' + (i % roles), entregable: 'Documento ' + i })
    const eventos: Evento[] = []
    if (i % 10 === 3) eventos.push(evento('e_m' + pad(i), 'mensaje', { externo: true, quien: 'Cliente' }))
    if (i % 15 === 7 && i + 2 < n) eventos.push(evento('e_l' + pad(i), 'limite', { n: 3, destino: clave(i + 2) }))
    a.eventos = eventos
    actividades[k] = a
    const f = Math.floor(i / 10)
    if (!fases[f]) fases[f] = { id: 'f_' + pad(f), nombre: 'Fase ' + (f + 1), objetivo: null, entrada: null, entregables: [], salida: null, actividades: [] }
    fases[f].actividades.push(k)
  }
  const decisiones: Decision[] = []
  for (let i = 0; i < n - 2; i += 5) {
    decisiones.push(M.nuevaDecision({ clave: 'd_' + pad(i), pregunta: '¿Está completo el paso ' + i + '?', origen: clave(i), tipo: 'exclusiva',
      salidas: [{ condicion: 'Sí', destino: clave(i + 1), porDefecto: true, clase: null }, { condicion: 'No', destino: clave(i + 2), porDefecto: false, clase: 'retrabajo' }] }))
  }
  d.versiones.asis = { fases, sinFase: [], actividades, decisiones, diagrama: {} }
  return d
}

/** `d` con solo lo que cabe en los topes de decisiones y eventos (Task 7.4b, fix round 1): las primeras TOPES.decisiones
 *  decisiones y, en el orden de las actividades, los primeros eventos hasta TOPES.eventosPorActividad por actividad y
 *  TOPES.eventosPorVersion en la versión (lo mismo que dejaría leerDocumento). procesoRealista (una decisión cada 5
 *  actividades, un evento cada 6) pasa del de decisiones hacia las 150 actividades y del de eventos hacia las 240.
 *  Cambia `d` y lo devuelve. */
export function dentroDeTopes(d: ProcesoDoc): ProcesoDoc {
  const m = d.versiones.asis
  m.decisiones = m.decisiones.slice(0, TOPES.decisiones)
  let quedan: number = TOPES.eventosPorVersion
  for (const a of Object.values(m.actividades)) {
    a.eventos = a.eventos.slice(0, Math.min(TOPES.eventosPorActividad, quedan))
    quedan -= a.eventos.length
  }
  return d
}

/** `eventosPorVersion` (opcional) acota el total: las primeras actividades llevan `eventosPorActividad` hasta llenarlo y las
 *  demás ninguno (Task 7.4b: el tope de la versión bajó a 50, y a 40 en su fix round 1). */
export interface CantidadesHostiles { actividades: number; eventosPorActividad: number; decisiones: number; salidasPorDecision: number; roles: number; actividadesPorFase?: number; eventosPorVersion?: number }
/** El documento más hostil para el diagrama: cada actividad con su propio rol (un carril cada una),
 *  eventos de todos los tipos (mensajes externos y límites que saltan lejos) y decisiones con salidas
 *  lejanas, hacia atrás y hacia adelante. */
export function procesoHostil(c: CantidadesHostiles): ProcesoDoc {
  const d = documentoDesdePrototipo(semillaPrototipo(), {})
  const n = c.actividades
  const actividades: Record<string, Actividad> = {}
  const fases: Fase[] = []
  const tipos: TipoEvento[] = ['mensaje', 'limite', 'tiempo', 'aviso', 'error', 'condicion', 'fecha', 'hito']
  let quedan = c.eventosPorVersion ?? Infinity
  for (let i = 0; i < n; i++) {
    const k = clave(i)
    const a = M.nuevaActividad('Hacer ' + i, { clave: k, responsable: 'Rol ' + (i % c.roles), entregable: 'Doc ' + i })
    const ne = Math.min(c.eventosPorActividad, quedan)
    quedan -= ne
    a.eventos = Array.from({ length: ne }, (_, j) => {
      const t = tipos[j % tipos.length]
      return evento('e_' + pad(i) + '_' + j, t, { externo: t === 'mensaje' || t === 'aviso', quien: 'Externo ' + (j % 7), n: 1,
        destino: t === 'limite' || t === 'error' ? clave((i * 37 + j * 101 + 13) % n) : null })
    })
    actividades[k] = a
    const f = Math.floor(i / (c.actividadesPorFase ?? 10))
    if (!fases[f]) fases[f] = { id: 'f_' + pad(f), nombre: 'Fase ' + (f + 1), objetivo: null, entrada: null, entregables: [], salida: null, actividades: [] }
    fases[f].actividades.push(k)
  }
  const decisiones: Decision[] = []
  for (let i = 0; i < Math.min(c.decisiones, n); i++) {
    const origen = Math.floor(i * n / c.decisiones)
    decisiones.push(M.nuevaDecision({ clave: 'd_' + pad(i), pregunta: '¿' + i + '?', origen: clave(origen), tipo: i % 3 === 0 ? 'paralela' : i % 3 === 1 ? 'inclusiva' : 'exclusiva',
      salidas: Array.from({ length: c.salidasPorDecision }, (_, j) => ({ condicion: 'c' + j, destino: clave((origen * 53 + j * 211 + 7) % n), porDefecto: j === 0, clase: null })) }))
  }
  d.versiones.asis = { fases, sinFase: [], actividades, decisiones, diagrama: {} }
  return d
}
