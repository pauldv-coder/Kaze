/* «Enviar a revisión» desde el editor (Task 7.1, spec §6.1): la puerta del botón, el envío y lo que ve el usuario con
   cada respuesta. Lógica pura: nada de `window`, `document` ni `Worker` (lo que los usa, el cálculo del diagrama en
   su worker y el dibujo con bpmn-js, llega inyectado en `PasosEnvio`).

   La lección de la 6.3: la revisión que tiene el editor puede ser de OTRA copia (mientras recalcula enseña la
   anterior; tras un cambio de versión, una copia adoptada de otra persona o una edición que entró al pulsar). Así que
   el envío revisa y dibuja la copia EXACTA que se envía (`copia`, la que había en pantalla al pulsar) y, si la copia
   en pantalla deja de ser esa antes de que corra la acción, la acción no corre. El servidor vuelve a revisar el
   documento guardado (lib/data/aprobaciones.ts): eso no deja pasar un diagrama con errores, pero el SVG que se guarda
   y ven los aprobadores sale de aquí, y tiene que ser el de lo que se envía. */
import type { ResultadoExclusivo } from './guardado'
import type { ResultadoRevision } from './bpmn/validar'
import type { DiagramaLienzo } from './bpmn/revision'
import type { Contacto, ProcesoDoc, ProcesoVista, Version, VersionId } from './tipos'
import type { BloqueoEnvio, CampoPersona, ErrorEnvio, ResultadoEnvio } from '@/lib/data/aprobaciones'
import { MAX_PERSONAS, reglasEnvio, type Seleccion } from './aprobacion'
import { TEXTO_MOTIVO, TEXTO_OCUPADO } from './editor'
import { conPunto } from './formato'
import { textoTrasRecarga } from './seguimiento'
import { MAX_SVG } from './svg'
import { bytesUtf8, soloElDibujo } from './svg-dibujo'

/* ---------- la puerta del botón ---------- */

/** Aviso del prototipo (aprobar.jsx:221) cuando no hay contactos: primero hay que agregarlos. */
export const SIN_CONTACTOS = 'Primero agrega los contactos con su correo en el Resumen (Contactos y RACI).'
/** Mientras se revisa el diagrama de la copia (el de la 6.3). */
export const REVISANDO = 'Revisando el diagrama…'
/** No se pudo revisar el diagrama de la copia: como una revisión con errores, bloquea (`revisionBloquea`, 4.7b). */
export const SIN_REVISION = 'No se pudo revisar el diagrama: mientras tanto no se puede enviar a revisión.'

/** «El diagrama tiene un error / N errores: corrígelos antes de enviarlo.» (aprobar.jsx:227, su primera frase). */
export const textoErrores = (n: number): string => 'El diagrama tiene ' + (n === 1 ? 'un error' : n + ' errores') + ': corrígelos antes de enviarlo.'
/** «Una persona no puede estar en las dos etapas: Marta Ríos.» (aprobar.jsx:216). */
export const textoRepetidos = (nombres: string[]): string => 'Una persona no puede estar en las dos etapas: ' + nombres.join(', ') + '.'

/** El texto de cada bloqueo. Los que el prototipo dice (sin_final, repetidos, errores) van con su texto; sin
 *  actividades, con el de `avisos()` para ese caso; el resto es copy nuevo. Sin datos (`repetidos` sin nombres,
 *  `errores_diagrama` sin cuántos) es como lo dice el servidor, que no los manda. */
const TEXTO_BLOQUEO: Record<BloqueoEnvio, string> = {
  sin_actividades: 'Aún no hay actividades. Empieza por listarlas, cada una en su fase.',
  sin_final: 'Elige quién aprueba al final.',
  vobo_vacio: 'Elige quién da el visto bueno de las áreas.',
  repetidos: 'Una persona no puede estar en las dos etapas.',
  errores_diagrama: 'El diagrama tiene errores: corrígelos antes de enviarlo.',
  demasiadas_personas: 'Hasta ' + MAX_PERSONAS + ' personas por envío.',
}

/** La revisión del diagrama de la copia que se ve: calculándose, fallida o lista con sus errores. */
export type RevisionEnvio = { tipo: 'calculando' } | { tipo: 'fallo' } | { tipo: 'lista'; errores: number }

export interface EstadoEnvio {
  /** La selección que viaja: sin quien ya no está en los contactos (un conflicto o una recarga lo quitó). */
  seleccion: Seleccion
  /** Los de reglasEnvio (§6.1) y `demasiadas_personas`. El diagrama calculándose o fallido no es un bloqueo de
   *  las reglas, pero también deja `motivo`. */
  bloqueos: BloqueoEnvio[]
  /** Nombres de quienes están en las dos etapas (con visto bueno). */
  repetidos: string[]
  /** Nombres de los elegidos sin correo válido: solo avisan (§6.1). */
  sinCorreo: string[]
  /** Por qué no se puede enviar (el primero), o null. Va en el botón (`BotonTope`). */
  motivo: string | null
}

const nombreDe = (c: Pick<Contacto, 'nombre'>): string => c.nombre || 'sin nombre'

/** La puerta de «Enviar … a revisión»: las reglas de aprobar.jsx:117-121 menos el remitente (es el usuario de la
 *  sesión), con `reglasEnvio` (la misma que aplica el servidor) sobre la selección podada. Manda la primera regla:
 *  sin contactos, las de la selección en el orden de reglasEnvio, el tope de personas y, al final, el diagrama
 *  (calculándose, fallido o con errores). */
export function estadoEnvio(doc: Pick<ProcesoDoc, 'participantes'>, m: Pick<Version, 'actividades'>, sel: Seleccion, revision: RevisionEnvio): EstadoEnvio {
  const contactos = doc.participantes
  const existe = new Set(contactos.map(c => c.id))
  const seleccion: Seleccion = { conVobo: sel.conVobo, vobo: sel.vobo.filter(x => existe.has(x)), final: sel.final.filter(x => existe.has(x)) }
  const errores = revision.tipo === 'lista' ? revision.errores : 0
  const r = reglasEnvio(doc, m, seleccion, errores)
  const bloqueos: BloqueoEnvio[] = [...r.bloqueos]
  const elegidos = seleccion.final.length + (seleccion.conVobo ? seleccion.vobo.length : 0)
  if (elegidos > MAX_PERSONAS) bloqueos.push('demasiadas_personas')
  const contacto = (x: string) => contactos.find(c => c.id === x)
  const repetidos = seleccion.conVobo ? seleccion.vobo.filter(x => seleccion.final.includes(x)).map(x => nombreDe(contacto(x)!)) : []
  const sinCorreo = r.sinCorreo.map(x => nombreDe(contacto(x)!))

  const regla = (b: BloqueoEnvio) => (bloqueos.includes(b) ? b : null)
  const primera = regla('sin_actividades') ?? regla('sin_final') ?? regla('vobo_vacio') ?? regla('repetidos') ?? regla('demasiadas_personas')
  const motivo = !contactos.length ? SIN_CONTACTOS
    : primera === 'repetidos' ? textoRepetidos(repetidos)
    : primera ? TEXTO_BLOQUEO[primera]
    : revision.tipo === 'calculando' ? REVISANDO
    : revision.tipo === 'fallo' ? SIN_REVISION
    : revision.errores > 0 ? textoErrores(revision.errores)
    : null
  return { seleccion, bloqueos, repetidos, sinCorreo, motivo }
}

/* ---------- lo que ve el usuario tras el envío ---------- */

/** La respuesta de `enviarARevisionAction`: el `ResultadoEnvio` de lib/data/aprobaciones.ts (su `error` es un código)
 *  o el `ErrorAccion` de la acción (un mensaje: «Datos inválidos», «No se pudo enviar a revisión»). */
export type RespuestaEnvio = ResultadoEnvio | { ok: false; error: string }
/** El trabajo en curso que dice la región viva de fuera del contenido (y que apaga la cabecera) mientras el envío viaja;
 *  junto al botón, el mismo texto solo a la vista (revisión de la 7.1, n1). */
export const ENVIANDO = 'Enviando a revisión…'

/** `recargar`: traer lo del servidor, que pudo cambiar sin que la cola lo sepa. `dudoso`: no se sabe si se envió (la
 *  acción pudo correr y su respuesta no llegó): el aviso pide «Actualizar», y la pestaña lo ofrece junto al error.
 *  `conEstado`: el texto promete que se ve lo vigente: el editor lo completa con `textoTrasRecarga` según la recarga
 *  de después lo haya traído o no (Task 8.2). */
export type EnvioLeido = { ok: true } | { ok: false; error: string; recargar: boolean; dudoso?: true; conEstado?: true }

const noSeEnvio = (e: string) => 'No se envió ' + e + ' a revisión'

/** Tras una excepción del envío que no es un corte ni la navegación de Next (un 5xx, una acción que el servidor ya no
 *  reconoce tras un despliegue): pudo entrar, y como en la cola de guardado, «recarga la página» (fix round 1 de la
 *  7.2–7.4, A-M2). Copy nuevo. `e`: «As-Is v1». */
export const excepcionEnvio = (e: string): string => 'No pudimos confirmar si ' + e + ' se envió a revisión: recarga la página para ver su estado.'

/** Lo que el editor dice de un envío que falló, tras la recarga que pidió (`aplicada`: trajo y aplicó lo vigente). Con
 *  `conEstado`, «Ves el estado actual» solo si se aplicó; si no, pide «Actualizar» y la pestaña lo ofrece (`dudoso`).
 *  `res`: el error de `leerEnvio`. Task 8.2. */
export function falloDeEnvio(res: { error: string; dudoso?: true; conEstado?: true }, aplicada: boolean): { error: string; dudoso: boolean } {
  return { error: textoTrasRecarga(res, aplicada), dudoso: !!res.dudoso || (!!res.conEstado && !aplicada) }
}

/** Cada código de `enviarARevision` (lib/data/aprobaciones.ts, `ErrorEnvio`). Un Record: si la capa de datos suma
 *  uno, esto no compila hasta darle su texto. `e`: «As-Is v1»… */
const ERROR_ENVIO: Record<ErrorEnvio, (e: string) => { error: string; recargar: boolean; conEstado?: true }> = {
  ocupado: () => ({ error: TEXTO_OCUPADO, recargar: false }),
  rev: e => ({ error: 'Alguien más actualizó este proceso: no se envió ' + e + ' a revisión. Vuelve a intentarlo.', recargar: true }),
  abierta: e => ({ error: e + ' ya está en revisión.', recargar: true, conEstado: true }),
  aprobada: e => ({ error: e + ' ya está aprobada.', recargar: true, conEstado: true }),
  sin_version: e => ({ error: noSeEnvio(e) + ': la versión ya no existe.', recargar: true, conEstado: true }),
  no_existe: e => ({ error: noSeEnvio(e) + ': ' + TEXTO_MOTIVO.no_existe + '.', recargar: false }),
  // Una persona de la selección que no está en el documento guardado: la copia de la pantalla puede ser vieja.
  invalido: e => ({ error: noSeEnvio(e) + ': ' + TEXTO_MOTIVO.respuesta + '.', recargar: true }),
  // Los vuelve a comprobar aprobacion_enviar bajo bloqueo; normalmente llegan antes como bloqueos.
  sin_final: e => ({ error: noSeEnvio(e) + '. ' + TEXTO_BLOQUEO.sin_final, recargar: true }),
  vobo_vacio: e => ({ error: noSeEnvio(e) + '. ' + TEXTO_BLOQUEO.vobo_vacio, recargar: true }),
  repetidos: e => ({ error: noSeEnvio(e) + '. ' + TEXTO_BLOQUEO.repetidos, recargar: true }),
  // El SVG llega dibujado, sin capas y dentro del tope (lo mira el cliente, `enviarCopia`): si el servidor aun así no lo
  // acepta, reintentar no lo arregla (revisión de la 7.1, I1).
  diagrama: e => ({ error: noSeEnvio(e) + ': el servidor no aceptó el dibujo de su diagrama.', recargar: false }),
  documento_grande: e => ({ error: noSeEnvio(e) + ': el proceso es demasiado grande para enviarlo. Acorta los textos más largos.', recargar: false }),
}
const esErrorEnvio = (e: string): e is ErrorEnvio => Object.hasOwn(ERROR_ENVIO, e)
const CAMPO: Record<CampoPersona, string> = { nombre: 'el nombre', cargo: 'el cargo', area: 'el área', correo: 'el correo' }

/** Lo que ve el usuario tras `cola.exclusivo(rev => enviarARevisionAction(…, rev, …))`, como `leerCambioVersion`.
 *  `cola`: lo que devolvió `exclusivo`, o 'sin_red' si rechazó por un corte en la acción, que pudo llegar a correr:
 *  no se sabe si se envió (revisión de la 7.1, A-M3), así que recarga y el aviso lo dice. `vuelta.r`: la respuesta, si
 *  la acción corrió; `vuelta.cambio`: no corrió porque la copia en pantalla ya no era la que se revisó y se dibujó.
 *  `e`: «As-Is v1». */
export function leerEnvio(cola: ResultadoExclusivo | 'sin_red', vuelta: { r?: RespuestaEnvio; cambio?: boolean }, e: string): EnvioLeido {
  if (cola === 'sin_red') return { ok: false, recargar: true, dudoso: true,
    error: 'Sin conexión: no sabemos si ' + e + ' llegó a enviarse a revisión. Cuando vuelva la conexión, pulsa «Actualizar» para ver su estado.' }
  if (!cola.ok) {
    // El vaciado no pudo guardar lo pendiente: la acción no corrió.
    if (cola.motivo === 'sin_conexion') return { ok: false, recargar: true,
      error: 'Sin conexión: no se envió ' + e + ' a revisión. Vuelve a intentarlo cuando vuelva la conexión.' }
    // La cola ya trató el conflicto (alConflicto: lo vigente a la vista y su aviso).
    if (cola.motivo === 'conflicto') return { ok: false, recargar: false,
      error: noSeEnvio(e) + ': alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.' }
    return { ok: false, recargar: false, error: noSeEnvio(e) + ': tus cambios pendientes no se pudieron guardar (' + TEXTO_MOTIVO[cola.motivo] + ').' }
  }
  if (vuelta.cambio) return { ok: false, recargar: false, error: noSeEnvio(e) + ': el proceso cambió mientras se preparaba el envío. Vuelve a intentarlo.' }
  const r = vuelta.r
  if (!r) return { ok: false, recargar: true, error: noSeEnvio(e) + ': ' + TEXTO_MOTIVO.respuesta + '.' }
  if (r.ok) return { ok: true }
  if ('bloqueos' in r) return { ok: false, recargar: true, error: noSeEnvio(e) + '. ' + r.bloqueos.map(b => TEXTO_BLOQUEO[b]).join(' ') }
  if ('campo' in r) return { ok: false, recargar: false,
    error: noSeEnvio(e) + ': ' + CAMPO[r.campo] + ' de «' + r.contacto + '» pasa de ' + r.maximo + ' caracteres. Corrígelo en el Resumen.' }
  if (esErrorEnvio(r.error)) return { ok: false, ...ERROR_ENVIO[r.error](e) }
  return { ok: false, recargar: true, error: conPunto(r.error) }
}

/* ---------- el envío ---------- */

/** El diagrama de una copia (con las opciones del documento, `OPCIONES_LIENZO`) y la revisión de esa misma copia. */
export interface DiagramaCopia { revision: ResultadoRevision; diagrama: DiagramaLienzo }
/** Uno ya calculado (lo calcula la pestaña para su puerta), con la copia y la versión de las que salió. */
export type DiagramaDeCopia = DiagramaCopia & { de: ProcesoVista; version: VersionId }

/** Lo que el envío necesita del navegador y del editor. */
export interface PasosEnvio {
  /** La copia en pantalla al pulsar: la que se revisa, se dibuja y se envía. */
  copia: ProcesoVista
  version: VersionId
  /** La selección de la pestaña (se poda contra los contactos de `copia`). */
  seleccion: Seleccion
  /** La copia en pantalla AHORA (`histRef.current.local`), o null si ya no hay editor (se fue: su cola se destruyó). */
  vigente(): ProcesoVista | null
  /** Lo que ya calculó la pestaña: solo vale si es de `copia` y `version`. */
  previo: DiagramaDeCopia | null
  /** El diagrama y su revisión de esa copia (`calcularDiagramaDocumento`, en su worker). */
  calcular(copia: ProcesoVista, version: VersionId): Promise<DiagramaCopia>
  /** El SVG del XML (`svgDelDiagrama`: un modeler oculto y temporal), tal como lo da bpmn-js. */
  dibujar(xml: string): Promise<string>
  /** `cola.exclusivo`. */
  exclusivo(fn: (rev: number) => Promise<number>): Promise<ResultadoExclusivo>
  /** `enviarARevisionAction(id, version, rev, seleccion, svg)`. */
  enviar(rev: number, seleccion: Seleccion, svg: string): Promise<RespuestaEnvio>
  esCorteDeRed(e: unknown): boolean
}

/** «No se puede enviar As-Is v1 a revisión: su diagrama pesa 2,3 MB y el máximo es 2 MB.…» (revisión de la 7.1, I1). El
 *  peso, con un decimal y redondeado hacia arriba: nunca dice «2,0 MB» de algo que pasa del tope. Sin «Vuelve a
 *  intentarlo»: el mismo diagrama pesará lo mismo. */
export function textoDiagramaGrande(e: string, bytes: number): string {
  const mb = (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1).replace('.', ',')
  return 'No se puede enviar ' + e + ' a revisión: su diagrama pesa ' + mb + ' MB y el máximo es ' + MAX_SVG / (1024 * 1024) +
    ' MB. Para enviarlo, divide el proceso en otros más pequeños.'
}

/** Envía `copia` a revisión (§6.1 paso 2):
 *  1. la revisión y el diagrama de ESA copia (los de la pestaña si son de ella; si no, se calculan);
 *  2. la puerta (`estadoEnvio`) con esa revisión: nada sale con un bloqueo;
 *  3. el SVG de ese diagrama: sin él no se envía (decisión 2026-09-25: un error visible, no un envío sin diagrama). Va
 *     solo el dibujo (`soloElDibujo`: sin las capas de interacción de bpmn-js) y, si aun así pasa de `MAX_SVG` bytes,
 *     no sale (spec §6.5; el servidor lo rechazaría, y por encima del límite del cuerpo, la acción ni respondería);
 *  4. `exclusivo`: vacía lo pendiente (la copia, con lo que se editó, queda guardada) y, con el rev vigente, corre la
 *     acción, salvo que la copia en pantalla ya no sea `copia` (un conflicto adoptado al vaciar, una recarga; o null:
 *     el editor se fue): entonces no corre y el rev queda igual. Fija el rev nuevo solo si entró: el de un conflicto es
 *     de OTRA escritura.
 *  Un corte de red se vuelve el aviso de sin conexión; cualquier otra excepción (la navegación de la sesión caducada)
 *  se propaga. */
export async function enviarCopia(p: PasosEnvio): Promise<EnvioLeido> {
  const m = p.copia.versiones[p.version]
  // Sin la versión, `calcularRevision` caería en el As-Is: se revisaría y dibujaría otra versión.
  if (!m) return { ok: false, recargar: true, error: 'La versión ya no existe: no se envió a revisión.' }
  const e = (p.version === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + m.numero
  let calc: DiagramaCopia
  if (p.previo && p.previo.de === p.copia && p.previo.version === p.version) calc = p.previo
  else {
    try {
      calc = await p.calcular(p.copia, p.version)
    } catch {
      return { ok: false, recargar: false, error: 'No se pudo revisar el diagrama: no se envió ' + e + ' a revisión. Vuelve a intentarlo.' }
    }
  }
  const puerta = estadoEnvio(p.copia, m, p.seleccion, { tipo: 'lista', errores: calc.revision.errores.length })
  if (puerta.motivo !== null) return { ok: false, recargar: false, error: noSeEnvio(e) + '. ' + puerta.motivo }
  const sinDibujo = { ok: false, recargar: false, error: 'No se pudo dibujar el diagrama: no se envió ' + e + ' a revisión. Vuelve a intentarlo.' } as const
  if (calc.diagrama.xml == null) return sinDibujo
  let svg: string
  try {
    svg = soloElDibujo(await p.dibujar(calc.diagrama.xml))
  } catch {
    return sinDibujo
  }
  const peso = bytesUtf8(svg)
  if (peso > MAX_SVG) return { ok: false, recargar: false, error: textoDiagramaGrande(e, peso) }
  const cambio = { ok: false, recargar: false, error: noSeEnvio(e) + ': el proceso cambió mientras se preparaba el envío. Vuelve a intentarlo.' } as const
  if (p.vigente() !== p.copia) return cambio
  const vuelta: { r?: RespuestaEnvio; cambio?: boolean } = {}
  let ex: ResultadoExclusivo | 'sin_red'
  try {
    ex = await p.exclusivo(async rev => {
      // Tras vaciar: si la copia en pantalla ya no es la revisada y dibujada, lo que se guardó no es lo que se dibujó.
      if (p.vigente() !== p.copia) { vuelta.cambio = true; return rev }
      const r = await p.enviar(rev, puerta.seleccion, svg)
      vuelta.r = r
      return r.ok ? r.rev : rev
    })
  } catch (error) {
    if (!p.esCorteDeRed(error)) throw error
    ex = 'sin_red'
  }
  return leerEnvio(ex, vuelta, e)
}
