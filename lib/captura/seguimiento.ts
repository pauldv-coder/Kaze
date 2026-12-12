/* Seguimiento de una solicitud en revisión (Task 7.3, spec §6.1 paso 5 y §6.6): registrar a mano la respuesta de una
   persona pendiente y retirar de revisión. Lógica pura (sin window ni código de servidor): lo que se dice de cada
   resultado de las acciones, los mensajes de avance del prototipo (aprobar.jsx:128-142), la ventana de fechas del
   registro y por qué «Registrar» no se puede pulsar.
   - Los mensajes de avance salen de la solicitud que trajo la recarga tras registrar (otra persona pudo responder
     entretanto); si la recarga falló, de la de antes con esta respuesta, como el prototipo.
   - Con cambios pedidos, el prototipo decía que el comentario «quedó como pregunta en el Resumen»: ya no es una
     pregunta, sino la sección «Cambios pedidos en la aprobación» del Resumen (§6.9, Task 7.4).
   - La ventana de fechas es la de aprobacion_registrar, por DÍA de Bogotá: desde el día del envío (en la aprobación
     final, desde el del último visto bueno) hasta hoy.
   - Fix round 1 de la 7.2–7.4: lo que el editor hacía en `seguir` es `seguirAccion`, con sus guardias probadas (A-M6).
     El genérico de la acción (la capa lanzó, quizá DESPUÉS de que el RPC entrara) y una excepción que no es un corte ni
     la navegación de Next no son un «no»: no sabemos si entró (A-M1, A-M2). «Ves el estado actual» solo se dice si la
     recarga trajo Y aplicó lo vigente (A-M5a, A-M3). */
import { ETAPAS, MAX_COMENTARIO, type Etapa } from './aprobacion'
import { conPunto, DIA } from './formato'
import { lista } from './lengua'
import { fechaCorta } from './modelo'
import { diaDelNegocio } from '@/lib/data/metrics'
import { lineaCorreo, MOTIVO_ERROR, esErrorCorreo } from '@/lib/correo/estado'
import type { ResultadoRegistro, ResultadoRetiro, SolicitudVista } from '@/lib/data/aprobaciones'

/** El trabajo en curso que dicen la región viva del editor (fuera del contenido `inert`) y, solo a la vista, la
 *  pestaña junto al control. Copy nuevo. */
export const REGISTRANDO = 'Registrando la respuesta…'
export const RETIRANDO = 'Retirando de revisión…'
export const REENVIANDO = 'Reenviando el correo…'

/** Lo que devuelven `registrarManualAction` y `retirarAction`: `error` es un código de la capa o un mensaje. */
export type RespuestaSeguimiento = { ok: true } | { ok: false; error: string }
/** Lo que pasó con la acción, visto desde el cliente: su respuesta; 'sin_red', no respondió (un corte: pudo correr);
 *  'excepcion', lanzó algo que no es un corte ni la navegación de Next (un 5xx, una acción que el servidor ya no
 *  reconoce tras un despliegue: pudo correr). */
export type VueltaSeguimiento = RespuestaSeguimiento | 'sin_red' | 'excepcion'
/** Lo que ve el usuario. `recargar`: el servidor pudo cambiar (traer lo vigente); `dudoso`: no se sabe si llegó;
 *  `conEstado`: tras la recarga, el texto dice si se ve el estado actual (`textoTrasRecarga`). */
export type SeguimientoLeido = { ok: true } | { ok: false; error: string; recargar: boolean; dudoso?: true; conEstado?: true }

/** Los mensajes genéricos de las acciones cuando la capa de datos lanza (app/(app)/procesos/actions.ts). Pudo lanzar
 *  después de que el RPC entrara (fetch failed, un 5xx de PostgREST): no son un «no» (A-M1). */
export const NO_SE_PUDO_REGISTRAR = 'No se pudo registrar la respuesta'
export const NO_SE_PUDO_RETIRAR = 'No se pudo retirar de revisión'
export const NO_SE_PUDO_REENVIAR = 'No se pudo reenviar el correo'

const noSeRegistro = (n: string) => 'No se registró la respuesta de ' + n
/** Para «Actualizar» tras un corte (el mismo cierre que el del envío, lib/captura/envio.ts). */
const PULSA_ACTUALIZAR = ' Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.'
/** Tras una excepción: como la cola de guardado (TEXTO_MOTIVO.excepcion, lib/captura/editor.ts). */
const RECARGA_LA_PAGINA = ': recarga la página para ver su estado.'

type Texto = { error: string; recargar: boolean; conEstado?: true }
/** Un código que dice que el servidor cambió: recarga, y el texto lo remata la recarga. */
const conRecarga = (error: string): Texto => ({ error, recargar: true, conEstado: true })

/** Cada código de `registrarManual` (lib/data/aprobaciones.ts). Un Record: si la capa suma uno, esto no compila hasta
 *  darle su texto. `n`: el nombre de la persona. */
const ERROR_REGISTRO: Record<Exclude<ResultadoRegistro, 'ok'>, (n: string) => Texto> = {
  no_existe: n => conRecarga(noSeRegistro(n) + ': la solicitud ya no existe.'),
  cerrada: n => conRecarga(noSeRegistro(n) + ': esta ronda ya se cerró.'),
  persona: n => conRecarga(noSeRegistro(n) + ': ya no está en esta solicitud.'),
  ya_respondio: n => conRecarga(n + ' ya había respondido.'),
  etapa: n => conRecarga(noSeRegistro(n) + ': la aprobación final se abre cuando lleguen todos los vistos buenos.'),
  // La ventana no cambia con una recarga (el último visto bueno ya llegó): el reloj o el día cambiaron.
  fecha: n => ({ error: noSeRegistro(n) + ': la fecha no puede ser anterior al envío (ni, en la aprobación final, al último visto bueno) ni posterior a hoy.', recargar: false }),
  comentario: () => ({ error: 'Escribe qué pidió cambiar.', recargar: false }),
  comentario_largo: () => ({ error: 'El comentario pasa de ' + MAX_COMENTARIO + ' caracteres: acórtalo.', recargar: false }),
  invalido: n => ({ error: noSeRegistro(n) + ': el servidor no la aceptó.', recargar: false }),
}
const ERROR_RETIRO: Record<Exclude<ResultadoRetiro, 'ok'>, (e: string) => Texto> = {
  no_existe: e => conRecarga('No se retiró ' + e + ' de revisión: la solicitud ya no existe.'),
  // Lo que se sabe es que ESA ronda ya no está abierta: otra persona pudo retirarla y volver a enviar la versión, que
  // sigue en revisión en otra ronda (A-M5b).
  no_abierta: e => conRecarga('No se retiró ' + e + ' de revisión: esa ronda ya se había cerrado.'),
}

/** Los códigos de `reenviarCorreoAction` (Task 7.6b). `c`: qué correo («la invitación de Marta Ríos»). Fix round 1:
 *  `espera`, salió hace menos de un minuto (A-M2: el panel estaba viejo); `fallo`, el despachador falló por dentro y no
 *  lo intentó (C-M2: no es «ya no corresponde»; no cambió nada, así que no recarga). Task 7.8 (7.6b-N3): `agotado`, la
 *  vuelta se quedó sin plazo antes de llegar a ese correo (lo mismo que `fallo`: no cambió nada); `enviando`, otro lo está
 *  mandando (recarga: el panel dirá «Enviando…»). Copy nuevo el de `enviando`. */
type ResultadoReenvio = 'no_existe' | 'no_debido' | 'espera' | 'fallo' | 'agotado' | 'enviando'
const noSePudoReenviar = (c: string): Texto => ({ error: 'No se pudo reenviar ' + c + '. Vuelve a intentarlo.', recargar: false })
const ERROR_REENVIO: Record<ResultadoReenvio, (c: string) => Texto> = {
  no_existe: c => conRecarga('No se reenvió ' + c + ': la solicitud ya no existe.'),
  no_debido: c => conRecarga('No se reenvió ' + c + ': ya no corresponde enviarlo.'),
  espera: c => conRecarga('No se reenvió ' + c + ': salió hace menos de un minuto.'),
  fallo: noSePudoReenviar,
  agotado: noSePudoReenviar,
  enviando: c => conRecarga('No se reenvió ' + c + ': ya se está enviando.'),
}

/** Lo común de leer una vuelta: el corte, la excepción, los códigos de la capa (`codigos`, con `x`: el nombre o la
 *  etiqueta), el genérico de la acción y un mensaje cualquiera. `noSabemos`: «… si se registró la respuesta de Marta
 *  Ríos». */
function leer(r: VueltaSeguimiento, noSabemos: string, generico: string, codigos: Record<string, (x: string) => Texto>, x: string): SeguimientoLeido {
  if (r === 'sin_red') return { ok: false, recargar: true, dudoso: true, error: 'Sin conexión: no sabemos' + noSabemos + '.' + PULSA_ACTUALIZAR }
  if (r === 'excepcion') return { ok: false, recargar: false, dudoso: true, error: 'No pudimos confirmar' + noSabemos + RECARGA_LA_PAGINA }
  if (r.ok) return { ok: true }
  const codigo = Object.hasOwn(codigos, r.error) ? codigos[r.error] : undefined
  if (codigo) return { ok: false, ...codigo(x) }
  if (r.error === generico) return { ok: false, recargar: true, dudoso: true, conEstado: true, error: 'No pudimos confirmar' + noSabemos + '.' }
  return { ok: false, recargar: false, error: conPunto(r.error) }
}

/** Lo que se dice de `registrarManualAction`. `nombre`: de la persona. */
export function leerRegistro(r: VueltaSeguimiento, nombre: string): SeguimientoLeido {
  return leer(r, ' si se registró la respuesta de ' + nombre, NO_SE_PUDO_REGISTRAR, ERROR_REGISTRO, nombre)
}

/** Lo que se dice de `retirarAction`. `etiqueta`: «As-Is v1». */
export function leerRetiro(r: VueltaSeguimiento, etiqueta: string): SeguimientoLeido {
  return leer(r, ' si ' + etiqueta + ' se retiró de revisión', NO_SE_PUDO_RETIRAR, ERROR_RETIRO, etiqueta)
}

/** Lo que se dice de `reenviarCorreoAction`. `correo`: «la invitación de Marta Ríos», «el aviso a los informados». Que el
 *  correo no saliera no es un error de la acción: lo dice la línea del panel tras la recarga. */
export function leerReenvio(r: VueltaSeguimiento, correo: string): SeguimientoLeido {
  return leer(r, ' si se reenvió ' + correo, NO_SE_PUDO_REENVIAR, ERROR_REENVIO, correo)
}

/** El aviso de un reenvío que entró (Task 7.6b), con lo que trajo la recarga: si salió, si no salió (con su motivo) o, si
 *  la recarga no trajo nada o la fila no se ve, que se pidió. `correo`: «la invitación de Marta Ríos». Copy nuevo. */
export function avisoReenvio(a: { solicitudes: SolicitudVista[] | null; solicitudId: string; clave: string; correo: string }): string {
  const fila = a.solicitudes?.find(s => s.id === a.solicitudId)?.correos.find(c => c.clave === a.clave) ?? null
  if (!fila) return 'Se pidió reenviar ' + a.correo + ', pero no pudimos traer su estado: pulsa «Actualizar».'
  const l = lineaCorreo(fila)
  if (l.tipo === 'enviado') return 'Se reenvió ' + a.correo + '.'
  if (l.tipo === 'error') return 'No se pudo reenviar ' + a.correo + ': ' + MOTIVO_ERROR[esErrorCorreo(fila.error) ? fila.error : 'red'] + '.'
  return 'Se está reenviando ' + a.correo + ': pulsa «Actualizar» en unos segundos.'
}

/** El texto de un error tras la recarga que pidió: con `conEstado`, «Ves el estado actual» solo si la recarga trajo y
 *  aplicó lo vigente (`aplicada`); si no, pide «Actualizar» (A-M5a). Sin `conEstado`, tal cual. Copy nuevo. */
export function textoTrasRecarga(l: { error: string; conEstado?: true }, aplicada: boolean): string {
  if (!l.conEstado) return l.error
  return l.error + (aplicada ? ' Ves el estado actual.' : ' Pulsa «Actualizar» para ver el estado actual.')
}

/** Cómo terminó un registro o un retiro. Entró: `solicitudes`, las que trajo la recarga de después (null si no trajo o
 *  no se aplicó). Si no: su error (ya avisado), y si no se sabe si llegó (`dudoso`). `error` null: no hay nada que decir
 *  (otro trabajo en curso, el editor se fue o la navegación de Next). */
export type SeguimientoHecho = { ok: true; solicitudes: SolicitudVista[] | null } | { ok: false; error: string | null; dudoso: boolean }

/** Lo que `seguirAccion` necesita del editor. */
export interface DepsSeguir {
  /** Otra acción en curso, o sin editor: no se entra. */
  ocupado(): boolean
  /** El contenido `inert` y el estado en la región viva; `terminar` lo deshace (siempre, también si calla). */
  empezar(): void
  terminar(): void
  /** El editor sigue en pie (no se fue mientras la acción o la recarga viajaban). */
  vivo(): boolean
  accion(): Promise<RespuestaSeguimiento>
  leer(r: VueltaSeguimiento): SeguimientoLeido
  esCorteDeRed(e: unknown): boolean
  esNavegacion(e: unknown): boolean
  /** Fuera de cualquier promesa, para que Next navegue. */
  relanzar(e: unknown): void
  /** Para quien depura (la consola): la excepción no se relanza. */
  registrarError(e: unknown): void
  /** Lo vigente del servidor: las solicitudes si la recarga trajo Y aplicó el estado de la copia; si no, null. */
  recargar(): Promise<SolicitudVista[] | null>
  avisar(texto: string): void
  /** Entró y la recarga no trajo (o no aplicó): lo que se sabe del servidor, a mano. */
  siNoTrae?(): void
}

/** Registrar a mano o retirar de revisión (Task 7.3; el `seguir` del editor, aquí para probar sus guardias, A-M6). No
 *  entra con otra acción en curso. Si el editor se fue mientras viajaba, calla. La navegación de Next se relanza; un
 *  corte y cualquier otra excepción se vuelven valores (A-M2). Con un código que pide recargar, recarga y el texto dice
 *  si se ve lo vigente (A-M5a). Con el ok, la recarga y, si no trajo, `siNoTrae`. Nunca rechaza. */
export async function seguirAccion(d: DepsSeguir): Promise<SeguimientoHecho> {
  const callado: SeguimientoHecho = { ok: false, error: null, dudoso: false }
  if (d.ocupado()) return callado
  d.empezar()
  try {
    let r: VueltaSeguimiento
    try {
      r = await d.accion()
    } catch (e) {
      if (!d.vivo()) return callado
      if (d.esCorteDeRed(e)) r = 'sin_red'
      else if (d.esNavegacion(e)) { d.relanzar(e); return callado }
      else { d.registrarError(e); r = 'excepcion' }
    }
    if (!d.vivo()) return callado
    const l = d.leer(r)
    if (!l.ok) {
      let aplicada = false
      if (l.recargar) {
        aplicada = (await d.recargar()) !== null
        if (!d.vivo()) return callado
      }
      const error = textoTrasRecarga(l, aplicada)
      d.avisar(error)
      return { ok: false, error, dudoso: !!l.dudoso }
    }
    const solicitudes = await d.recargar()
    if (!solicitudes && d.vivo()) d.siNoTrae?.()
    return { ok: true, solicitudes }
  } finally {
    d.terminar()
  }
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
  // La ronda se retiró entre el registro y la recarga (A-M5c): no hay avance que contar.
  if (a.despues?.estado === 'retirada') return 'Se registró la respuesta de ' + a.nombre + ', pero entretanto ' + a.etiqueta + ' se retiró de revisión.'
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

/** Por qué «Registrar» no se puede pulsar, o null. Copy nuevo: el prototipo solo lo apagaba (sin fecha). */
export function motivoRegistro(a: { decision: 'aprobado' | 'cambios'; comentario: string; fecha: string; ventana: Ventana }): string | null {
  if (a.decision === 'cambios' && !a.comentario.trim()) return 'Escribe qué pidió cambiar.'
  if (!DIA.test(a.fecha) || a.fecha < a.ventana.min || a.fecha > a.ventana.max) return 'Elige una fecha entre el ' + fechaCorta(a.ventana.min) + ' y hoy.'
  return null
}
