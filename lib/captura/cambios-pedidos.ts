/* «Cambios pedidos en la aprobación» (Task 7.4, spec §6.9). Lógica pura (sin window ni código de servidor).
   - En el prototipo, el comentario de quien pedía cambios se agregaba a `preguntas` del documento
     (`registrarRespuesta`, aprobacion.js:85). En producción la página pública no escribe el documento: el Resumen
     enseña los comentarios de quien pidió cambios, y «Copiar a preguntas» los pasa a `preguntas` con el texto del
     prototipo, como una edición normal del analista.
   - Task 7.4b (§6.9 enmendado, decisión del usuario 2026-12-06): es el historial. Todas las rondas del número vigente de
     la versión que terminaron en cambios, la más reciente primero, cada una con su número, su fecha y su «Copiar a
     preguntas». Se ve en cualquier estado de la versión (reenviada, aprobada…): es la traza de los ajustes. Antes era
     solo la última ronda y solo mientras la versión siguiera en cambios. */
import { TOPES } from './documento'
import type { VersionId } from './tipos'
import { diaDelNegocio } from '@/lib/data/metrics'
import type { SolicitudVista } from '@/lib/data/aprobaciones'

/** Una persona que pidió cambios: quién, cuándo ('AAAA-MM-DD' de Bogotá; null sin fecha) y qué. */
export interface CambioPedido { id: string; nombre: string; cargo: string | null; dia: string | null; comentario: string | null }

/** Una ronda que terminó en cambios: la solicitud (`id`), su número de ronda, el día en que se cerró ('AAAA-MM-DD' de
 *  Bogotá; null sin fecha) y quién pidió qué. */
export interface RondaCambios { id: string; ronda: number; dia: string | null; cambios: CambioPedido[] }

/** El historial de (versión, número): cada solicitud que terminó en cambios, la de ronda más alta primero. Las personas,
 *  en el orden de la solicitud (visto bueno primero), como el panel de la pestaña Aprobación. */
export function rondasConCambios(sols: SolicitudVista[], version: VersionId, numero: number): RondaCambios[] {
  return sols
    .filter(s => s.version === version && s.numero === numero && s.estado === 'cambios')
    .sort((a, b) => b.ronda - a.ronda)
    .map(s => ({
      id: s.id, ronda: s.ronda,
      dia: s.cerrada_at ? diaDelNegocio(new Date(s.cerrada_at)) : null,
      cambios: s.personas.filter(x => x.decision === 'cambios').map(x => ({
        id: x.id, nombre: x.nombre, cargo: x.cargo, comentario: x.comentario,
        dia: x.respondida_at ? diaDelNegocio(new Date(x.respondida_at)) : null,
      })),
    }))
}

/** La pregunta que deja «Copiar a preguntas»: el texto de `registrarRespuesta` del prototipo (aprobacion.js:85). */
export function preguntaDeCambio(c: Pick<CambioPedido, 'nombre' | 'cargo' | 'comentario'>): string {
  return c.nombre + (c.cargo ? ' (' + c.cargo + ')' : '') + ' pide: ' + (c.comentario?.trim() ? c.comentario : 'cambios sin detallar')
}

/** Las preguntas que faltan por copiar: sin repetir las que ya están (abiertas o resueltas) ni entre ellas. */
export function porCopiar(cambios: CambioPedido[], preguntas: { texto: string }[]): string[] {
  const ya = new Set(preguntas.map(q => q.texto))
  const faltan: string[] = []
  for (const c of cambios) {
    const t = preguntaDeCambio(c)
    if (!ya.has(t)) { ya.add(t); faltan.push(t) }
  }
  return faltan
}

/** «Copiar a preguntas» DENTRO de `cambiar`, contra las preguntas del momento (no las del render): todas las que faltan
 *  o ninguna, como dice `motivoCopiar` (fix round 1 de la 7.2–7.4, C-m3). Agrega cada una con `nueva` y devuelve null;
 *  si no copia, devuelve el motivo y deja la lista intacta (el `rechazar` del cambio: ni paso en el deshacer, ni
 *  guardado, ni el aviso de que pasaron). */
export function copiarAPreguntas<Q extends { texto: string }>(preguntas: Q[], cambios: CambioPedido[], nueva: (texto: string) => Q): string | null {
  const faltan = porCopiar(cambios, preguntas)
  const motivo = motivoCopiar(faltan, preguntas.length)
  if (motivo !== null) return motivo
  for (const t of faltan) preguntas.push(nueva(t))
  return null
}

/** Por qué «Copiar a preguntas» no se puede pulsar, o null. Sin sitio para todas no copia ninguna: el tope es el
 *  de «Agregar» en las preguntas (`TOPES.lista`, que cuenta también las resueltas). */
export function motivoCopiar(faltan: string[], preguntas: number): string | null {
  if (faltan.length === 0) return 'Ya están en las preguntas.'
  if (preguntas + faltan.length > TOPES.lista) return 'Hasta ' + TOPES.lista + ' preguntas'
  return null
}
