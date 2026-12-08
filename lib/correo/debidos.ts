/* Correos automáticos de la aprobación (§6.8, Task 7.6b) · lo que el ESTADO de una solicitud debe. Puro.
   No es una cola de eventos: el despachador recalcula esto cada vez y la tabla kaze.aprobacion_correos recuerda lo que
   ya salió. Así, un despachador que muere a medias, una respuesta que llega mientras otro manda o un «Reenviar» tardío
   convergen en lo mismo. */
import { correoValido, etapaAbierta, type Decision, type Etapa, type EstadoSolicitud } from '@/lib/captura/aprobacion'

export type ClaveCorreo = `invitacion:${string}` | 'cambios' | 'aprobada' | 'informados'
export type Debido =
  | { tipo: 'invitacion'; clave: ClaveCorreo; personaId: string }
  | { tipo: 'cambios' | 'aprobada' | 'informados'; clave: ClaveCorreo }

/** Las cuatro formas de clave, con el uuid en minúsculas (como lo escribe Postgres). La misma regla que el check de la
 *  tabla y que `aprobacion_correo_reclamar`. */
const CLAVE = /^(invitacion:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|cambios|aprobada|informados)$/
export const esClaveCorreo = (x: unknown): x is ClaveCorreo => typeof x === 'string' && CLAVE.test(x)

export interface PersonaParaCorreos {
  id: string; etapa: Etapa; decision: Decision; correo: string | null; via: 'enlace' | 'manual' | null
  /** Cuándo se CARGÓ la respuesta (siempre now() en la base): ordena quién cerró. respondida_at no sirve: a mano se
   *  declara un día. */
  registrada_at: string | null
}
export interface EstadoParaCorreos {
  estado: EstadoSolicitud
  /** El correo de quien envió: recibe los avisos del cierre y es el «responder a» de todos. */
  remitente_correo: string | null
  personas: PersonaParaCorreos[]
  /** Los correos válidos de los informados del documento (vivo: la fotografía no guarda contactos, §6.4). */
  informados: string[]
}

const instante = (iso: string | null): number => (iso ? new Date(iso).getTime() || 0 : 0)
/** De las que respondieron, la de la última respuesta cargada (desempate por id: dos en el mismo instante). */
export function laQueCerro<P extends Pick<PersonaParaCorreos, 'id' | 'registrada_at'>>(personas: P[]): P | null {
  let mejor: P | null = null
  for (const p of personas) {
    if (!p.registrada_at) continue
    if (!mejor || instante(p.registrada_at) > instante(mejor.registrada_at)
        || (instante(p.registrada_at) === instante(mejor.registrada_at) && p.id > mejor.id)) mejor = p
  }
  return mejor
}

/** Lo que se debe, en el orden en que sale:
 *  · revisión: la invitación de cada persona pendiente de una etapa abierta y con un correo válido (la final se abre
 *    con el último visto bueno; sin visto bueno, desde el envío);
 *  · cambios: el aviso a quien envió, si quien pidió los cambios respondió por el enlace (registrado a mano, quien lo
 *    registró ya lo sabe);
 *  · aprobada: el aviso a quien envió, si la última respuesta llegó por el enlace; el aviso a los informados, si hay;
 *  · retirada: nada.
 *  Los avisos a quien envió (y el de los informados, que va a su nombre con ellos en copia oculta) piden su correo
 *  válido. */
export function correosDebidos(s: EstadoParaCorreos): Debido[] {
  const analista = correoValido(s.remitente_correo)
  if (s.estado === 'revision') {
    return s.personas
      .filter(p => p.decision === 'pendiente' && etapaAbierta(s.personas, p.etapa) && correoValido(p.correo))
      .map(p => ({ tipo: 'invitacion', clave: `invitacion:${p.id}`, personaId: p.id }))
  }
  if (s.estado === 'cambios') {
    const cerro = laQueCerro(s.personas.filter(p => p.decision === 'cambios'))
    return analista && cerro?.via === 'enlace' ? [{ tipo: 'cambios', clave: 'cambios' }] : []
  }
  if (s.estado === 'aprobada') {
    const debidos: Debido[] = []
    if (analista && laQueCerro(s.personas)?.via === 'enlace') debidos.push({ tipo: 'aprobada', clave: 'aprobada' })
    if (analista && s.informados.length > 0) debidos.push({ tipo: 'informados', clave: 'informados' })
    return debidos
  }
  return []
}

/** Destinatarios del aviso a los informados (fix round 1): Resend documenta un máximo de 50 en `to` y no dice nada de
 *  `bcc`; por las dudas, 50 en total: quien envió en `to` y hasta 49 informados en copia oculta. */
export const TOPE_INFORMADOS = 49

/** Los informados del aviso automático: recortados, sin repetir (sin distinguir mayúsculas), los primeros
 *  TOPE_INFORMADOS; `fuera`, cuántos no caben (el panel lo dice: notaTopeInformados). */
export function informadosDelAviso(correos: string[]): { van: string[]; fuera: number } {
  const vistos = new Set<string>()
  const unicos: string[] = []
  for (const c of correos) {
    const limpio = c.trim()
    if (vistos.has(limpio.toLowerCase())) continue
    vistos.add(limpio.toLowerCase())
    unicos.push(limpio)
  }
  return { van: unicos.slice(0, TOPE_INFORMADOS), fuera: Math.max(0, unicos.length - TOPE_INFORMADOS) }
}

/** La nota del panel cuando hay informados que no caben en el aviso automático; null si caben todos. Copy nuevo. */
export function notaTopeInformados(fuera: number): string | null {
  if (fuera <= 0) return null
  return 'El aviso automático va a los primeros ' + TOPE_INFORMADOS + ' informados; '
    + (fuera === 1 ? 'al que falta, avísale' : 'a los otros ' + fuera + ', avísales') + ' tú con «Avisar a los informados».'
}
