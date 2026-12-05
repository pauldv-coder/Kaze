/* Seguimiento de una solicitud en revisión (Task 7.3, spec §6.1 paso 5 y §6.6): registrar a mano la respuesta de una
   persona pendiente y retirar de revisión. Lógica pura (sin window ni código de servidor): lo que se dice de cada
   resultado de las acciones, los mensajes de avance del prototipo (aprobar.jsx:128-142), la ventana de fechas del
   registro y por qué «Registrar» no se puede pulsar.
   - Los mensajes de avance salen de la solicitud que trajo la recarga tras registrar (otra persona pudo responder
     entretanto); si la recarga falló, de la de antes con esta respuesta, como el prototipo.
   - Con cambios pedidos, el prototipo decía que el comentario «quedó como pregunta en el Resumen»: ya no es una
     pregunta, sino la sección «Cambios pedidos en la aprobación» del Resumen (§6.9, Task 7.4).
   - La ventana de fechas es la de aprobacion_registrar, por DÍA de Bogotá: desde el día del envío (en la aprobación
     final, desde el del último visto bueno) hasta hoy. */
import { ETAPAS, type Etapa } from './aprobacion'
import { lista } from './lengua'
import { fechaCorta } from './modelo'
import { diaDelNegocio } from '@/lib/data/metrics'
import type { ResultadoRegistro, ResultadoRetiro, SolicitudVista } from '@/lib/data/aprobaciones'

/** El trabajo en curso que dicen la región viva del editor (fuera del contenido `inert`) y, solo a la vista, la
 *  pestaña junto al control. Copy nuevo. */
export const REGISTRANDO = 'Registrando la respuesta…'
export const RETIRANDO = 'Retirando de revisión…'

/** Lo que devuelven `registrarManualAction` y `retirarAction`: `error` es un código de la capa o un mensaje. */
export type RespuestaSeguimiento = { ok: true } | { ok: false; error: string }
/** Lo que ve el usuario. `recargar`: el servidor pudo cambiar (traer lo vigente); `dudoso`: no se sabe si llegó. */
export type SeguimientoLeido = { ok: true } | { ok: false; error: string; recargar: boolean; dudoso?: true }

const conPunto = (t: string): string => (/[.!?]$/.test(t) ? t : t + '.')
const noSeRegistro = (n: string) => 'No se registró la respuesta de ' + n
/** Para «Actualizar» tras un corte (el mismo cierre que el del envío, lib/captura/envio.ts). */
const PULSA_ACTUALIZAR = ' Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.'

/** Cada código de `registrarManual` (lib/data/aprobaciones.ts). Un Record: si la capa suma uno, esto no compila hasta
 *  darle su texto. `n`: el nombre de la persona. */
const ERROR_REGISTRO: Record<Exclude<ResultadoRegistro, 'ok'>, (n: string) => { error: string; recargar: boolean }> = {
  no_existe: n => ({ error: noSeRegistro(n) + ': la solicitud ya no existe. Ves el estado actual.', recargar: true }),
  cerrada: n => ({ error: noSeRegistro(n) + ': esta ronda ya se cerró. Ves el estado actual.', recargar: true }),
  persona: n => ({ error: noSeRegistro(n) + ': ya no está en esta solicitud. Ves el estado actual.', recargar: true }),
  ya_respondio: n => ({ error: n + ' ya había respondido: ves su respuesta.', recargar: true }),
  etapa: n => ({ error: noSeRegistro(n) + ': la aprobación final se abre cuando lleguen todos los vistos buenos. Ves el estado actual.', recargar: true }),
  // La ventana no cambia con una recarga (el último visto bueno ya llegó): el reloj o el día cambiaron.
  fecha: n => ({ error: noSeRegistro(n) + ': la fecha no puede ser anterior al envío (ni, en la aprobación final, al último visto bueno) ni posterior a hoy.', recargar: false }),
  comentario: () => ({ error: 'Escribe qué pidió cambiar.', recargar: false }),
  comentario_largo: () => ({ error: 'El comentario pasa de 4000 caracteres: acórtalo.', recargar: false }),
  invalido: n => ({ error: noSeRegistro(n) + ': el servidor no la aceptó.', recargar: false }),
}
const ERROR_RETIRO: Record<Exclude<ResultadoRetiro, 'ok'>, (e: string) => { error: string; recargar: boolean }> = {
  no_existe: e => ({ error: 'No se retiró ' + e + ' de revisión: la solicitud ya no existe. Ves el estado actual.', recargar: true }),
  no_abierta: e => ({ error: e + ' ya no estaba en revisión: ves su estado actual.', recargar: true }),
}

/** Lo que se dice de `registrarManualAction`; 'sin_red': la acción no respondió (pudo correr). `nombre`: de la persona. */
export function leerRegistro(r: RespuestaSeguimiento | 'sin_red', nombre: string): SeguimientoLeido {
  if (r === 'sin_red') return { ok: false, recargar: true, dudoso: true, error: 'Sin conexión: no sabemos si se registró la respuesta de ' + nombre + '.' + PULSA_ACTUALIZAR }
  if (r.ok) return { ok: true }
  if (Object.hasOwn(ERROR_REGISTRO, r.error)) return { ok: false, ...ERROR_REGISTRO[r.error as keyof typeof ERROR_REGISTRO](nombre) }
  return { ok: false, recargar: false, error: conPunto(r.error) }
}

/** Lo que se dice de `retirarAction`; 'sin_red': la acción no respondió (pudo correr). `etiqueta`: «As-Is v1». */
export function leerRetiro(r: RespuestaSeguimiento | 'sin_red', etiqueta: string): SeguimientoLeido {
  if (r === 'sin_red') return { ok: false, recargar: true, dudoso: true, error: 'Sin conexión: no sabemos si ' + etiqueta + ' se retiró de revisión.' + PULSA_ACTUALIZAR }
  if (r.ok) return { ok: true }
  if (Object.hasOwn(ERROR_RETIRO, r.error)) return { ok: false, ...ERROR_RETIRO[r.error as keyof typeof ERROR_RETIRO](etiqueta) }
  return { ok: false, recargar: false, error: conPunto(r.error) }
}

/** El aviso del retiro que entró. Copy nuevo (el prototipo no avisaba). */
export const avisoRetiro = (etiqueta: string): string => etiqueta + ' se retiró de revisión: vuelve a estar en borrador.'
/** Registro que entró con la recarga de después fallida: la pestaña no lo ve todavía. */
export const avisoSinRecarga = (nombre: string): string => 'Se registró la respuesta de ' + nombre + ', pero no pudimos traer el estado nuevo: pulsa «Actualizar».'

/** El mensaje de avance tras un registro que entró (aprobar.jsx:128-142). `despues`: la solicitud que trajo la recarga
 *  (null si falló: entonces, la de antes con esta respuesta). */
export function avisoRegistro(a: {
  antes: SolicitudVista; despues: SolicitudVista | null; personaId: string; decision: 'aprobado' | 'cambios'; nombre: string; etiqueta: string
}): string {
  if (a.decision === 'cambios') return a.nombre + ' pide cambios: está en el Resumen, en «Cambios pedidos en la aprobación». Corrige y vuelve a enviar.'
  const s = a.despues ?? { ...a.antes, personas: a.antes.personas.map(x => (x.id === a.personaId ? { ...x, decision: 'aprobado' as const } : x)) }
  if (s.estado === 'aprobada') return a.etiqueta + ' quedó aprobada.'
  if (s.estado === 'cambios') {
    const pidieron = s.personas.filter(x => x.decision === 'cambios').map(x => x.nombre)
    return 'Registrado. ' + lista(pidieron) + (pidieron.length === 1 ? ' pidió' : ' pidieron') + ' cambios: corrige y vuelve a enviar.'
  }
  const etapa: Etapa = s.personas.find(x => x.id === a.personaId)?.etapa ?? 'final'
  const faltan = s.personas.filter(x => x.etapa === etapa && x.decision !== 'aprobado').length
  if (faltan) return 'Registrado. Faltan ' + faltan + (faltan === 1 ? ' respuesta' : ' respuestas') + ' en «' + ETAPAS[etapa].titulo + '».'
  if (etapa === 'vobo') return 'Ya están todos los vistos buenos: envía la aprobación final.'
  return a.etiqueta + ' quedó aprobada.'
}

/** Los días ('AAAA-MM-DD', Bogotá) que admite la fecha de un registro a mano. */
export interface Ventana { min: string; max: string }

/** La ventana de aprobacion_registrar: desde el día del envío (en la final, desde el del último visto bueno) hasta hoy.
 *  Con el reloj del navegador atrasado (hoy antes del mínimo), el máximo es el mínimo: la ventana no queda vacía y el
 *  servidor decide. */
export function ventanaRegistro(s: Pick<SolicitudVista, 'enviada_at' | 'personas'>, etapa: Etapa, ahora: Date): Ventana {
  let min = diaDelNegocio(new Date(s.enviada_at))
  if (etapa === 'final') {
    for (const x of s.personas) {
      if (x.etapa !== 'vobo' || !x.respondida_at) continue
      const d = diaDelNegocio(new Date(x.respondida_at))
      if (d > min) min = d
    }
  }
  const hoy = diaDelNegocio(ahora)
  return { min, max: hoy < min ? min : hoy }
}

const DIA = /^\d{4}-\d{2}-\d{2}$/

/** Por qué «Registrar» no se puede pulsar, o null. Copy nuevo: el prototipo solo lo apagaba (sin fecha). */
export function motivoRegistro(a: { decision: 'aprobado' | 'cambios'; comentario: string; fecha: string; ventana: Ventana }): string | null {
  if (a.decision === 'cambios' && !a.comentario.trim()) return 'Escribe qué pidió cambiar.'
  if (!DIA.test(a.fecha) || a.fecha < a.ventana.min || a.fecha > a.ventana.max) return 'Elige una fecha entre el ' + fechaCorta(a.ventana.min) + ' y hoy.'
  return null
}
