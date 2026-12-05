/* «Cambios pedidos en la aprobación» (Task 7.4, spec §6.9). Lógica pura (sin window ni código de servidor).
   - En el prototipo, el comentario de quien pedía cambios se agregaba a `preguntas` del documento
     (`registrarRespuesta`, aprobacion.js:85). En producción la página pública no escribe el documento: el Resumen
     enseña los comentarios de la última solicitud de la versión mientras esté en cambios, y «Copiar a preguntas»
     los pasa a `preguntas` con el texto del prototipo, como una edición normal del analista.
   - «La última»: la de ronda más alta del número vigente de la versión (la regla de `estadoVersion`, §6.2). Si ya
     no está en cambios (se reenvió, se retiró), no hay sección: lo de rondas viejas ya se atendió. */
import { TOPES } from './documento'
import type { EstadoVersion, VersionId } from './tipos'
import { diaDelNegocio } from '@/lib/data/metrics'
import type { SolicitudVista } from '@/lib/data/aprobaciones'

/** Una persona que pidió cambios: quién, cuándo ('AAAA-MM-DD' de Bogotá; null sin fecha) y qué. */
export interface CambioPedido { id: string; nombre: string; cargo: string | null; dia: string | null; comentario: string | null }

/** Los cambios pedidos en la última solicitud de (versión, número), si la versión y esa solicitud están en cambios.
 *  En el orden de la solicitud (visto bueno primero), como el panel de la pestaña Aprobación. */
export function cambiosPedidos(sols: SolicitudVista[], version: VersionId, numero: number, estado: EstadoVersion): CambioPedido[] {
  if (estado !== 'cambios') return []
  let ultima: SolicitudVista | null = null
  for (const s of sols) if (s.version === version && s.numero === numero && (!ultima || s.ronda > ultima.ronda)) ultima = s
  if (!ultima || ultima.estado !== 'cambios') return []
  return ultima.personas.filter(x => x.decision === 'cambios').map(x => ({
    id: x.id, nombre: x.nombre, cargo: x.cargo, comentario: x.comentario,
    dia: x.respondida_at ? diaDelNegocio(new Date(x.respondida_at)) : null,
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
