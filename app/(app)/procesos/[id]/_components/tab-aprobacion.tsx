'use client'

/* La pestaña Aprobación. Port de `TabAprobacion` (reference/captura/prototipo/src/aprobar.jsx:96-295), `SelectorPersonas`
   (19-43) e `Historial` (296-303), con los cambios de la Task 7.1 (spec §6.1):
   - La aprobación vive en el servidor (`SolicitudVista`), no en `m.aprobacion`: el panel sale de la última solicitud de
     esta versión y número (si su estado es el de la versión), y «Versiones aprobadas», de las aprobadas
     (`aprobacionesDe`, el mismo historial que el Word).
   - Sin «tus datos para las respuestas»: el remitente es el usuario de la sesión.
   - La puerta es `estadoEnvio` (lib/captura/envio.ts): `reglasEnvio` (la del servidor) con los mensajes del prototipo,
     el tope de personas y la revisión del diagrama de la copia que se envía, calculada aquí en su worker
     (`calcularDiagramaDocumento`, como el Word de la 6.3) y no la del editor, que mientras recalcula enseña la
     anterior. Calculándose o fallida también bloquea (`revisionBloquea`, 4.7b). El botón va con `aria-disabled` y su
     motivo ligado (`apagadoPorTope`) al texto que lo dice en pantalla: cada motivo se ve en un solo sitio.
   - «Enviar a revisión» es una server action, por `cola.exclusivo` (`enviarARevision` del editor, con `enviarCopia`): la
     copia en pantalla al pulsar se revisa, se dibuja (el SVG sale de un modeler oculto y temporal, `svgDelDiagrama`,
     esté o no montada la pestaña Diagrama) y se envía.
   - En revisión, sin «Descargar la fotografía» ni «Registrar una respuesta» pegada (§6.7). La pestaña recarga el
     proceso y sus solicitudes al montarse (al volver a ella) y con «Actualizar».
   - Con cambios pedidos, el aviso ya no dice que quedaron como preguntas en el Resumen (§6.9).
   - Los selectores de personas son `fieldset` con su `legend` (un grupo con nombre) y quitar a alguien no suelta el foco.
   - El foco: tras enviar, al título de la etapa; si no entró, al botón (mientras viajaba, el contenido estuvo `inert`).
   - Fix round 1: el error del último envío queda junto al botón (no solo en el brindis, que se va), hasta el siguiente
     intento o hasta que cambie la copia; si no se sabe si llegó (sin red en la acción), con «Actualizar». «Enviando a
     revisión…» lo anuncia el editor fuera del contenido `inert`. La recarga al montarse no va en la carga del editor
     (lo trajo la página) y, restaurado de la caché, espera a la conciliación.
   - Task 7.2 (§6.8): en revisión, cada persona pendiente de la etapa en curso tiene «Enviar correo» (`MenuCorreo`) con
     el enlace de la solicitud (`origen` + /aprobar/ + su token), el código y el correo GUARDADOS en la solicitud y la
     firma del usuario de la sesión. Sin correo guardado, el menú sale sin destinatario y una nota lo dice (el
     prototipo mandaba a agregarlo en el Resumen, pero la solicitud ya salió con lo que había). Aprobada, «Avisar a
     los informados» (en CCO, con el Word adjunto a mano). Fix round 1: cada «Enviar correo» lleva en su nombre a quién
     va («Enviar correo a Marta Ríos», C-m2), y los pasos de la revisión vuelven a decir que los correos los prepara
     quien envía (el paso 2 del prototipo, aprobar.jsx:242, sin la fotografía: C-m1).
   - Task 7.3 (§6.1 paso 5, §6.6): «Registrar a mano» (`RegistroManual`, aprobar.jsx:74-95) para cada persona pendiente
     de la etapa en curso, con la fecha de la respuesta (nueva: la de aprobacion_registrar, del día del envío, o del
     último visto bueno en la final, a hoy) y, si pide cambios, qué pidió (obligatorio: el motivo va junto a
     «Registrar»). «Retirar de revisión» con `Confirmar`. Las dos son server actions que no suben el rev; mientras
     viajan el contenido queda `inert` (el editor dice el estado fuera; aquí, solo a la vista) y después la pestaña trae
     el proceso y sus solicitudes. El avance es el del prototipo (aprobar.jsx:128-142), con lo que trajo la recarga. Un
     error queda en el formulario (o junto a «Retirar de revisión») hasta el siguiente intento o hasta que «Actualizar»
     traiga Y aplique lo vigente (n2 de la 7.1: también el del envío; fix round 1, A-M3: con algo propio sin guardar y
     otro rev en el servidor, la recarga deja las solicitudes pero no el estado, y eso no es «ya se sabe»). El foco: al abrir el formulario, a la decisión; al cerrarlo,
     al enlace que lo abrió; tras registrar o retirar, al título de la vista.
   - Task 7.4 (§6.9): el aviso de cambios pedidos lleva, con «Ver en el Resumen», a la sección «Cambios pedidos en la
     aprobación» del Resumen (con el foco en su título): allí se pasan a las preguntas. Desde la 7.4b esa sección es el
     historial de todas las rondas con cambios; el aviso sigue siendo solo de la versión en cambios.
   - Task 7.6b (§6.8 enmendado): los correos salen solos (invitaciones de la etapa que se abre, avisos del cierre). Bajo
     cada persona pendiente con correo, la línea de su invitación (enviado, el motivo de un fallo, enviando o sin
     enviar) y, si hace falta, «Reenviar»; los avisos del cierre, en el pie del panel. El menú «Enviar correo» queda de
     respaldo. «Reenviar» va como registrar a mano (`reenviarCorreo` del editor): el contenido `inert` mientras viaja,
     luego la recarga y un aviso con lo que pasó; el foco vuelve a «Reenviar» (o al título, si ya no está). */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Boton, PanelAprobacion, type EtapaAprobacion } from '@/components/kaze'
import {
  ETAPAS, MAX_COMENTARIO, NOMBRE_PAPEL, correoDePersona, correoInformados, correoValido, estadoVersion, etapasDeSolicitud, etiquetaVersion, iniciales, informadosDe,
  seleccionInicial, type Etapa, type Seleccion,
} from '@/lib/captura/aprobacion'
import { ENVIANDO, estadoEnvio, SIN_CONTACTOS, SIN_REVISION, textoErrores, textoRepetidos, type DiagramaDeCopia, type RevisionEnvio } from '@/lib/captura/envio'
import {
  avisoReenvio, avisoRegistro, avisoRetiro, avisoSinRecarga, motivoRegistro, REENVIANDO, REGISTRANDO, RETIRANDO, ventanaRegistro, type Ventana,
} from '@/lib/captura/seguimiento'
import { correosDebidos, informadosDelAviso, notaTopeInformados } from '@/lib/correo/debidos'
import { lineaCorreo } from '@/lib/correo/estado'
import { avisos, fechaCorta, tieneValor } from '@/lib/captura/modelo'
import { lista } from '@/lib/captura/lengua'
import { aprobacionesDe } from '@/lib/captura/word'
import type { DiagramaLienzo } from '@/lib/captura/bpmn/revision'
import type { ResultadoRevision } from '@/lib/captura/bpmn/validar'
import type { Contacto, ProcesoVista, VersionId, VersionVista } from '@/lib/captura/tipos'
import type { CorreoVista, PersonaVista, SolicitudVista } from '@/lib/data/aprobaciones'
import type { ComunPestana, Ir } from '../editor'
import { calcularDiagramaDocumento } from './diagrama-documento'
import { apagadoPorTope, Aviso, BotonTope, Confirmar } from './ui'
import { MenuCorreo } from './menu-correo'

/** Copy adaptado de aprobar.jsx:209: ya no hay fotografía adjunta ni respuesta que se pegue (§6.1, §6.7). */
const TEXTO_ENVIO = 'Cada persona recibe un correo con un enlace y su código. Abre el enlace, escribe su código y aprueba o escribe los cambios que pide; su respuesta llega sola a esta pestaña. Mientras está en revisión, nadie edita esta versión.'

/** Los avisos de «Copiar el correo» (aprobar.jsx:51, sin la fotografía adjunta: §6.7). Copy nuevo. */
const COPIADO_INVITACION = 'Correo copiado: pégalo en un mensaje nuevo.'
const COPIADO_INFORMADOS = 'Correo copiado: pégalo en un mensaje nuevo y adjunta el documento Word.'
/** Una persona que salió sin correo en el envío. Copy nuevo: el prototipo decía «Agrega su correo en el Resumen.», pero
 *  la solicitud ya salió con lo que había y lo que se agregue después no le llega (§6.8). */
const SIN_CORREO_ENVIO = 'Sin correo en el envío: escribe su dirección en el mensaje, o registra su respuesta a mano.'

/** Junto al control mientras su acción viaja, solo a la vista (`aria-hidden`): lo anuncia la región viva del editor,
 *  fuera del contenido `inert` (revisión de la 7.1, n1). */
function Viajando({ texto }: { texto: string }) {
  return <span className="pensando" aria-hidden="true"><span className="pensando__punto" />{texto}</span>
}

/** Los avisos del cierre (Task 7.6b): a quién van y cómo se nombran en «Reenviar» y en sus avisos. Copy nuevo. */
const AVISO_CIERRE = {
  cambios: { linea: (a: string) => 'Aviso de los cambios a ' + a, correo: 'el aviso de los cambios' },
  aprobada: { linea: (a: string) => 'Aviso de la aprobación a ' + a, correo: 'el aviso de la aprobación' },
  informados: { linea: () => 'Aviso a los informados', correo: 'el aviso a los informados' },
} as const
const correoDeInvitacion = (nombre: string) => 'la invitación de ' + nombre
type AvisoCierre = { tipo: keyof typeof AVISO_CIERRE; clave: string }
/** Los avisos del cierre que el estado de la solicitud debe (`correosDebidos`, la misma regla que el despachador). */
const avisosDeCierre = (s: SolicitudVista, informados: string[]): AvisoCierre[] =>
  correosDebidos({ estado: s.estado, remitente_correo: s.remitente_correo, personas: s.personas, informados })
    .flatMap(d => (d.tipo === 'invitacion' ? [] : [{ tipo: d.tipo, clave: d.clave }]))

/** El pie de los avisos del cierre: una línea por aviso, a nombre de su destinatario. */
function CierreCorreos({ s, debidos, reenvio, idReenviar, onReenviar }: {
  s: SolicitudVista; debidos: AvisoCierre[]; reenvio: string | null; idReenviar: (clave: string) => string
  onReenviar: (clave: string, correo: string) => void
}) {
  return (
    <div className="aprob-cierre">{debidos.map(d => (
      <LineaCorreo key={d.clave} etiqueta={AVISO_CIERRE[d.tipo].linea(s.remitente_correo)} fila={s.correos.find(c => c.clave === d.clave) ?? null}
        idReenviar={idReenviar(d.clave)} correo={AVISO_CIERRE[d.tipo].correo} viajando={reenvio === d.clave}
        onReenviar={() => onReenviar(d.clave, AVISO_CIERRE[d.tipo].correo)} />
    ))}</div>
  )
}

/** La línea de un correo automático (Task 7.6b): enviado (con su fecha), el motivo de un fallo, enviando o sin enviar;
 *  con «Reenviar» si hace falta. `etiqueta`: de qué correo es (los del cierre; la invitación va bajo su persona). */
function LineaCorreo({ etiqueta, fila, idReenviar, correo, viajando, onReenviar }: {
  etiqueta?: string; fila: CorreoVista | null; idReenviar: string; correo: string; viajando: boolean; onReenviar: () => void
}) {
  const l = lineaCorreo(fila, new Date())
  return (
    <span className={'aprob-correo aprob-correo--' + l.tipo}>
      <span>{etiqueta ? etiqueta + ': ' : ''}{l.texto}</span>
      {l.reenviar && <button type="button" id={idReenviar} className="kz-link" aria-label={'Reenviar ' + correo} onClick={onReenviar}>Reenviar</button>}
      {viajando && <Viajando texto={REENVIANDO} />}
    </span>
  )
}

/** El título de la vista, a donde va el foco tras enviar, registrar o retirar (lo que se pulsó ya no está). */
const TITULO = ':titulo'

/** Una persona del panel (`PersonaAprobacion` del DS), como `panel()` de aprobar.jsx:166-188. `acciones`: las suyas
 *  («Enviar correo»…), si está pendiente en la etapa en curso de una versión en revisión. */
function personaDelPanel(x: PersonaVista, acciones?: ReactNode) {
  return {
    acciones,
    clave: x.id, nombre: x.nombre, iniciales: iniciales(x.nombre), rol: [x.cargo, x.area].filter(Boolean).join(' · ') || 'Sin cargo',
    fecha: x.respondida_at ? fechaCorta(x.respondida_at) : undefined, comentario: x.comentario ?? undefined,
    decision: x.decision === 'aprobado' ? (x.etapa === 'vobo' ? 'vobo' as const : 'aprobado' as const) : x.decision,
    detalle: (
      <span className="aprob__det">{x.correo || <span className="aprob__falta">sin correo</span>}
        {x.codigo ? <> · código <code>{x.codigo}</code></> : null}{x.via === 'manual' && x.decision !== 'pendiente' ? ' · registrado a mano' : ''}</span>
    ),
  }
}

function PanelDeSolicitud({ ap, modelo, etiqueta, acciones, pie, refTitulo }: {
  ap: SolicitudVista; modelo: VersionVista; etiqueta: string
  /** Las acciones de una persona pendiente de la etapa en curso (solo en revisión). */
  acciones?: (x: PersonaVista) => ReactNode
  pie?: ReactNode
  /** Si el título del panel es el de la vista (con cambios, aprobada): enfocable, para el foco tras registrar. */
  refTitulo?: (el: HTMLElement | null) => void
}) {
  const nAct = Object.keys(modelo.actividades).length
  const resumen = nAct + (nAct === 1 ? ' actividad' : ' actividades') + ' · ' + modelo.decisiones.length + (modelo.decisiones.length === 1 ? ' decisión' : ' decisiones')
  const etapas: EtapaAprobacion[] = etapasDeSolicitud(ap).map(et => ({
    titulo: ETAPAS[et.tipo].titulo, estado: et.estado,
    nota: et.estado === 'espera' ? 'Se abre cuando lleguen todos los vistos buenos.' : undefined,
    aprobadores: et.personas.map(x => personaDelPanel(x, acciones && et.estado === 'activa' && x.decision === 'pendiente' ? acciones(x) : undefined)),
  }))
  return (
    <PanelAprobacion titulo={<span tabIndex={-1} ref={refTitulo}>{'Aprobación de ' + etiqueta}</span>} version={'Enviada el ' + fechaCorta(ap.enviada_at) + (ap.remitente_nombre ? ' por ' + ap.remitente_nombre : '')}
      resumen={resumen} estado={modelo.estado} etapas={etapas} pie={pie} />
  )
}

/** Varias personas de una lista desplegable: chips con quitar y «+ Agregar…» (aprobar.jsx:19-43). Un `fieldset`: el
 *  grupo lleva el nombre de la etapa, y la lista también (`aria-labelledby`). Al quitar a alguien, el foco pasa al
 *  chip siguiente (o al anterior, o a la lista): su botón desaparece y el foco caía al body. */
function SelectorPersonas({ etiqueta, ayuda, contactos, ids, onCambiar }: {
  etiqueta: string; ayuda: string; contactos: Contacto[]; ids: string[]; onCambiar: (ids: string[]) => void
}) {
  const id = useId()
  const caja = useRef<HTMLDivElement>(null)
  const foco = useRef<number | null>(null)
  useEffect(() => {
    const i = foco.current
    if (i === null) return
    foco.current = null
    const xs = caja.current?.querySelectorAll<HTMLButtonElement>('.selper__x')
    const destino = xs && xs.length ? xs[Math.min(i, xs.length - 1)] : caja.current?.querySelector('select')
    destino?.focus()
  }, [ids])
  const elegidos = ids.map(x => contactos.find(c => c.id === x)).filter((c): c is Contacto => !!c)
  const libres = contactos.filter(c => !ids.includes(c.id))
  return (
    <fieldset className="campo selper">
      <legend className="campo__rot" id={id + '-rot'}>{etiqueta}</legend>
      <div className="selper__caja" ref={caja}>
        {elegidos.map((c, i) => (
          <span key={c.id} className="selper__chip">
            <span>{c.nombre || 'Sin nombre'}{c.rol ? <span className="selper__cargo"> · {c.rol}</span> : null}</span>
            {!tieneValor(c.correo) && <span className="selper__falta">sin correo</span>}
            <button type="button" className="selper__x" aria-label={'Quitar a ' + (c.nombre || 'esta persona')}
              onClick={() => { foco.current = i; onCambiar(ids.filter(x => x !== c.id)) }}>×</button>
          </span>
        ))}
        {/* Sin `disabled` cuando no quedan contactos: la lista tiene el foco tras elegir al último y lo soltaría. */}
        <select id={id} className="kz-input selper__sel" value="" aria-labelledby={id + '-rot'} aria-describedby={id + '-ayuda'}
          aria-disabled={!libres.length || undefined} onChange={e => { if (e.target.value) onCambiar(ids.concat([e.target.value])) }}>
          <option value="">{libres.length ? '+ Agregar…' : 'No hay más contactos'}</option>
          {libres.map(c => <option key={c.id} value={c.id}>{(c.nombre || 'Sin nombre') + (c.rol ? ' · ' + c.rol : '') + (c.papel && NOMBRE_PAPEL[c.papel] ? ' (' + NOMBRE_PAPEL[c.papel].toLowerCase() + ')' : '')}</option>)}
        </select>
      </div>
      <p className="campo__ayuda" id={id + '-ayuda'}>{ayuda}</p>
    </fieldset>
  )
}

/** El diagrama y la revisión de la copia que se enviaría (de su worker), con la copia, la versión y el intento de los que
 *  salieron: como `Calculo` de modal-documento.tsx. */
type Calculo = { de: ProcesoVista; version: VersionId; intento: number } & ({ tipo: 'lista'; revision: ResultadoRevision; diagrama: DiagramaLienzo } | { tipo: 'fallo' })

/** El error del último envío, que queda junto al botón; `dudoso`: no se sabe si llegó (con «Actualizar»). */
interface FalloEnvio { error: string; dudoso: boolean }

/** «Enviar … a revisión» (aprobar.jsx:205-236). `anterior`: las personas de la solicitud con cambios pedidos (se
 *  prellenan las mismas, §6.1); null: las de la RACI. `fallo`: el error del último envío, si es de esta copia;
 *  `actualizar`: su botón «Actualizar» (para el dudoso). */
function PrepararEnvio({ proc, modelo, version, etiqueta, anterior, ir, idEnviar, enviar, fallo, actualizar, refTitulo }: {
  proc: ProcesoVista; modelo: VersionVista; version: VersionId; etiqueta: string; anterior: PersonaVista[] | null; ir: Ir
  idEnviar: string; enviar: (seleccion: Seleccion, previo: DiagramaDeCopia | null) => Promise<void>
  fallo: FalloEnvio | null; actualizar: ReactNode
  /** Si su título es el de la vista (en borrador): enfocable, para el foco tras retirar. */
  refTitulo?: (el: HTMLElement | null) => void
}) {
  const base = useId()
  const contactos = proc.participantes
  const reenvio = modelo.estado === 'cambios'
  const [sel, setSel] = useState<Seleccion>(() => seleccionInicial(contactos, anterior))
  const [enviando, setEnviando] = useState(false)

  // La revisión de ESTA copia (la lección de la 6.3): se recalcula cuando cambia la copia, y con «Reintentar».
  const [intento, setIntento] = useState(0)
  const [calculo, setCalculo] = useState<Calculo | null>(null)
  useEffect(() => {
    let vivo = true
    const de = { de: proc, version, intento }
    const c = calcularDiagramaDocumento(proc, version)
    c.promesa.then(r => { if (vivo) setCalculo({ ...de, tipo: 'lista', ...r }) }, (e: unknown) => {
      if (!vivo) return
      console.error('No se pudo revisar el diagrama para enviarlo a revisión: ' + (e instanceof Error ? e.message : String(e)))
      setCalculo({ ...de, tipo: 'fallo' })
    })
    return () => { vivo = false; c.cancelar() }
  }, [proc, version, intento])
  // El de la copia que se ve, o null mientras se calcula: nunca el de otra copia, otra versión u otro intento.
  const actual = calculo && calculo.de === proc && calculo.version === version && calculo.intento === intento ? calculo : null
  const revision: RevisionEnvio = !actual ? { tipo: 'calculando' } : actual.tipo === 'fallo' ? { tipo: 'fallo' } : { tipo: 'lista', errores: actual.revision.errores.length }
  const puerta = estadoEnvio(proc, modelo, sel, revision)
  const nErrores = actual?.tipo === 'lista' ? actual.revision.errores.length : 0
  const av = useMemo(() => avisos(proc, modelo).filter(a => a.nivel !== 'info'), [proc, modelo])

  // Dónde se ve el motivo: el botón lo lleva como descripción (`aria-describedby`) sin repetirlo en otro sitio.
  const ids = { contactos: base + '-contactos', repetidos: base + '-repetidos', errores: base + '-errores', fallo: base + '-fallo', nota: base + '-nota' }
  const motivo = puerta.motivo
  const lugar: keyof typeof ids | null = motivo === null ? null
    : motivo === SIN_CONTACTOS ? 'contactos'
    : puerta.repetidos.length > 0 && motivo === textoRepetidos(puerta.repetidos) ? 'repetidos'
    : nErrores > 0 && motivo === textoErrores(nErrores) ? 'errores'
    : motivo === SIN_REVISION ? 'fallo'
    : 'nota'

  const pulsar = () => {
    if (motivo !== null || enviando || actual?.tipo !== 'lista') return
    setEnviando(true)
    const previo: DiagramaDeCopia = { de: actual.de, version: actual.version, revision: actual.revision, diagrama: actual.diagrama }
    void enviar(puerta.seleccion, previo).finally(() => setEnviando(false))
  }
  /** «Reintentar» la revisión que falló: otro cálculo. Su botón desaparece: el foco, al de enviar. */
  const revisarOtraVez = () => {
    document.getElementById(idEnviar)?.focus()
    setIntento(n => n + 1)
  }

  return (
    <section className="tarjeta aprob-prep" aria-labelledby={base + '-t'}>
      <h2 className="tarjeta__t" id={base + '-t'} tabIndex={-1} ref={refTitulo}>{(reenvio ? 'Enviar de nuevo ' : 'Enviar ') + etiqueta + ' a revisión'}</h2>
      <p className="texto">{TEXTO_ENVIO}</p>
      {contactos.length === 0 ? (
        <Aviso tono="info" acciones={<Boton tamano="sm" onClick={() => ir('resumen')}>Ir al Resumen</Boton>}><span id={ids.contactos}>{SIN_CONTACTOS}</span></Aviso>
      ) : (
        <>
          <label className="check aprob-vobo"><input type="checkbox" checked={sel.conVobo} onChange={e => setSel({ ...sel, conVobo: e.target.checked })} /> Pedir primero el visto bueno de las áreas que intervienen</label>
          {sel.conVobo && <SelectorPersonas etiqueta="1 · Visto bueno de las áreas" contactos={contactos} ids={sel.vobo} onCambiar={v => setSel({ ...sel, vobo: v })}
            ayuda="Cada área revisa lo suyo. La aprobación final se abre cuando lleguen todos los vistos buenos." />}
          <SelectorPersonas etiqueta={(sel.conVobo ? '2 · ' : '') + 'Aprobación final'} contactos={contactos} ids={sel.final} onCambiar={v => setSel({ ...sel, final: v })}
            ayuda="El dueño del proceso, el gerente o quien firme al final." />
          {puerta.repetidos.length > 0 && <p className="kz-field__error" id={ids.repetidos}>{textoRepetidos(puerta.repetidos)}</p>}
          {puerta.sinCorreo.length > 0 && <Aviso tono="alerta">Sin correo válido: {puerta.sinCorreo.join(', ')}. Puedes enviar igual y registrar su respuesta a mano, o agregarlo en el Resumen.</Aviso>}
        </>
      )}
      {av.length > 0 && <Aviso tono="alerta">Antes de enviar, revisa: {av.map(a => a.texto).join(' ')}</Aviso>}
      {nErrores > 0 && (
        <Aviso tono="alerta" acciones={<Boton tamano="sm" onClick={() => ir('diagrama')}>Ver en el diagrama</Boton>}>
          <span id={ids.errores}>{textoErrores(nErrores)}</span> Una versión aprobada no se puede editar, y con errores no se podría exportar.
        </Aviso>
      )}
      {actual?.tipo === 'fallo' && (
        <div className="kz-field__error" role="alert">
          <p id={ids.fallo}>{SIN_REVISION}</p>
          <Boton tamano="sm" onClick={revisarOtraVez}>Reintentar</Boton>
        </div>
      )}
      <div className="kz-row">
        <Boton id={idEnviar} variante="primario" {...apagadoPorTope(motivo, lugar ? ids[lugar] : '')} onClick={pulsar}>
          {reenvio ? 'Enviar de nuevo a revisión' : 'Enviar ' + etiqueta + ' a revisión'}
        </Boton>
        {lugar === 'nota' && <span className="nota" id={ids.nota}>{motivo}</span>}
        {enviando && <Viajando texto={ENVIANDO} />}
      </div>
      {/* Junto al botón y hasta el siguiente intento (el brindis se va a los 4 s): revisión de la 7.1, C-m2. */}
      {fallo && <p className="kz-field__error" role="alert">{fallo.error}</p>}
      {fallo?.dudoso && <div className="kz-row">{actualizar}</div>}
    </section>
  )
}

/** «Registrar a mano» (aprobar.jsx:74-95): la respuesta que llegó sin el enlace (en persona, por teléfono, un correo
 *  suelto). Con la fecha de la respuesta (nueva, §6.6: la ventana de aprobacion_registrar) y el comentario medido como la
 *  base (`maxLength` cuenta unidades UTF-16: nunca deja pasar más de MAX_COMENTARIO caracteres). «Registrar» apagado con
 *  su motivo a la vista y ligado (`apagadoPorTope`). Al abrirse, el enlace que lo abrió desaparece: el foco pasa a la
 *  decisión. `error`: el del último intento, hasta el siguiente. */
function RegistroManual({ etapa, persona, ventana, error, viajando, idRegistrar, onRegistrar, onCancelar }: {
  etapa: Etapa; persona: PersonaVista; ventana: Ventana; error: string | null; viajando: boolean; idRegistrar: string
  onRegistrar: (decision: 'aprobado' | 'cambios', comentario: string, fecha: string) => void
  onCancelar: () => void
}) {
  const base = useId()
  const [decision, setDecision] = useState<'aprobado' | 'cambios'>('aprobado')
  const [coment, setComent] = useState('')
  const [fecha, setFecha] = useState(ventana.max)
  const primero = useRef<HTMLButtonElement>(null)
  useEffect(() => { primero.current?.focus() }, [])
  const si = etapa === 'vobo' ? 'Dio su visto bueno' : 'Aprobó'
  const motivo = motivoRegistro({ decision, comentario: coment, fecha, ventana })
  const ids = { coment: base + '-c', fecha: base + '-f', motivo: base + '-m' }
  return (
    <div className="rmanual">
      <div className="segmento" role="group" aria-label={'Respuesta de ' + persona.nombre}>
        <button type="button" ref={primero} aria-pressed={decision === 'aprobado'} onClick={() => setDecision('aprobado')}>{si}</button>
        <button type="button" aria-pressed={decision === 'cambios'} onClick={() => setDecision('cambios')}>Pidió cambios</button>
      </div>
      <label className="campo__rot" htmlFor={ids.coment}>{decision === 'cambios' ? 'Qué pidió cambiar (obligatorio)' : 'Comentario (opcional)'}</label>
      <textarea id={ids.coment} className="kz-input kz-input--area" rows={2} maxLength={MAX_COMENTARIO} value={coment} onChange={e => setComent(e.target.value)} />
      <label className="campo__rot" htmlFor={ids.fecha}>Fecha de la respuesta</label>
      <input id={ids.fecha} type="date" className="kz-input" min={ventana.min} max={ventana.max} value={fecha} onChange={e => setFecha(e.target.value)} />
      <div className="kz-row">
        <Boton id={idRegistrar} tamano="sm" variante="primario" {...apagadoPorTope(motivo, ids.motivo)}
          onClick={() => { if (!motivo && !viajando) onRegistrar(decision, coment, fecha) }}>Registrar</Boton>
        <Boton tamano="sm" onClick={() => { if (!viajando) onCancelar() }}>Cancelar</Boton>
        {motivo && <span className="nota" id={ids.motivo}>{motivo}</span>}
        {viajando && <Viajando texto={REGISTRANDO} />}
      </div>
      {error && <p className="kz-field__error" role="alert">{error}</p>}
    </div>
  )
}

/** «Versiones aprobadas» (aprobar.jsx:296-303), de las solicitudes aprobadas de esta versión. */
function Historial({ solicitudes, version, numero }: { solicitudes: SolicitudVista[]; version: VersionId; numero: number }) {
  const historial = aprobacionesDe(solicitudes, version, numero).historial
  const id = useId()
  if (!historial.length) return null
  return (
    <section className="tarjeta" aria-labelledby={id}>
      <h2 className="tarjeta__t" id={id}>Versiones aprobadas</h2>
      <ul className="lista-avisos">{historial.slice().reverse().map((h, i) => (
        <li key={h.numero + '-' + i}><b>{etiquetaVersion(version, h.numero)}</b> · aprobada el {fechaCorta(h.fecha)} por {lista(h.aprobadores) || '—'}{h.vobo.length ? ', con el visto bueno de ' + lista(h.vobo) : ''}</li>
      ))}</ul>
    </section>
  )
}

export function TabAprobacion({
  proc, modelo, version, ir, solicitudes, enviarARevision, actualizarAprobacion, registrarRespuesta, retirarSolicitud, reenviarCorreo, ocupado, conciliando, yo, origen, avisar,
}: ComunPestana) {
  const etiqueta = etiquetaVersion(version, modelo.numero)
  const idEnviar = useId()
  const idActualizar = useId()
  const idBase = useId()
  const idRegistrar = idBase + '-registrar'
  const idRetirar = idBase + '-retirar'
  const idAMano = (x: PersonaVista) => idBase + '-amano-' + x.id
  const idReenviar = (clave: string) => idBase + '-reenviar-' + clave.replace(/[^a-z0-9-]/g, '-')
  // El título de la vista que se ve (uno solo a la vez: ver cada vista). Un ref de función: unas vistas lo ponen en un
  // h2 y otras en el título del panel.
  const titulo = useRef<HTMLElement | null>(null)
  const refTitulo = useCallback((el: HTMLElement | null) => { titulo.current = el }, [])
  // A dónde va el foco cuando el contenido deja de estar `inert` (tras enviar, registrar o retirar), tras «Actualizar»
  // o al cerrar un formulario: el primero que exista de estos ids (TITULO: el título de la vista); si ninguno, la pestaña.
  const foco = useRef<string[] | null>(null)
  const [, repintar] = useState(0)
  const [actualizando, setActualizando] = useState(false)
  // El error del último envío y la copia que quedó en pantalla con él: se ve mientras se vea esa copia.
  const [fallo, setFallo] = useState<(FalloEnvio & { de: ProcesoVista }) | null>(null)
  // Seguimiento (Task 7.3): la persona con el formulario abierto; la solicitud con la confirmación del retiro abierta;
  // el error del último registro o retiro (de esa solicitud y persona); y cuál viaja (para su indicador).
  const [manual, setManual] = useState<string | null>(null)
  const [confRetiro, setConfRetiro] = useState<string | null>(null)
  const [errRegistro, setErrRegistro] = useState<{ solicitud: string; persona: string; error: string } | null>(null)
  const [errRetiro, setErrRetiro] = useState<{ solicitud: string; error: string } | null>(null)
  const [viaje, setViaje] = useState<'registro' | 'retiro' | null>(null)
  // El correo que se está reenviando (Task 7.6b): su clave, para el indicador junto a su «Reenviar».
  const [reenvio, setReenvio] = useState<string | null>(null)

  // Al volver a la pestaña (se monta cada vez), lo del servidor: las respuestas que llegaron y el estado de la versión.
  // Restaurado de la caché, después de conciliar: antes, el rev propio más nuevo se tomaría por ajeno (A-M1).
  useEffect(() => { if (!conciliando) void actualizarAprobacion(false) }, [conciliando, actualizarAprobacion])
  useEffect(() => {
    if (ocupado || !foco.current) return
    const candidatos = foco.current
    foco.current = null
    for (const c of candidatos) {
      const el = c === TITULO ? titulo.current : document.getElementById(c)
      if (el) { el.focus(); return }
    }
    // Si nada de eso está (la vista cambió), a la pestaña: el foco no cae al body.
    document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  })

  const enviar = async (seleccion: Seleccion, previo: DiagramaDeCopia | null) => {
    setFallo(null)
    const r = await enviarARevision({ version, seleccion, previo })
    if (!r.ok && r.error) setFallo({ error: r.error, dudoso: r.dudoso, de: r.copia })
    foco.current = r.ok ? [TITULO] : [idEnviar, TITULO]
    repintar(x => x + 1)
  }
  const actualizar = async () => {
    if (actualizando) return
    setActualizando(true)
    try {
      // Si trajo lo vigente, ya se sabe lo que pasó: los errores de antes sobran, también el «no sabemos si llegó…»
      // con su «Actualizar» (revisión de la 7.1, n2). Si falló, quedan.
      if (await actualizarAprobacion(true)) { setFallo(null); setErrRegistro(null); setErrRetiro(null) }
    } finally {
      setActualizando(false)
      // Sin el error, su «Actualizar» se va: el foco, a «Enviar».
      foco.current = [idActualizar, idEnviar, TITULO]
    }
  }
  const botonActualizar = <BotonTope id={idActualizar} tamano="sm" tope={actualizando ? 'Actualizando…' : null} onClick={() => { void actualizar() }}>Actualizar</BotonTope>

  // La última solicitud de esta versión y número; vale si su estado es el de la versión (con la lista al día).
  const ultima = solicitudes.filter(s => s.version === version && s.numero === modelo.numero).sort((a, b) => b.ronda - a.ronda)[0] ?? null
  const ap = ultima && estadoVersion(solicitudes, version, modelo.numero) === modelo.estado ? ultima : null
  const historial = <Historial solicitudes={solicitudes} version={version} numero={modelo.numero} />
  const preparar = (anterior: SolicitudVista | null) => (
    <PrepararEnvio key={anterior?.id ?? 'raci'} proc={proc} modelo={modelo} version={version} etiqueta={etiqueta} anterior={anterior?.personas ?? null}
      ir={ir} idEnviar={idEnviar} enviar={enviar} fallo={fallo && fallo.de === proc ? fallo : null} actualizar={botonActualizar}
      refTitulo={anterior ? undefined : refTitulo} />
  )

  /** Registra a mano (Task 7.3). Con el ok, el avance (con lo que trajo la recarga) y el foco al título de la vista; si
   *  no, el error queda en el formulario y el foco vuelve a «Registrar» (o al título, si el formulario ya no está). */
  const registrar = async (s: SolicitudVista, x: PersonaVista, decision: 'aprobado' | 'cambios', comentario: string, fecha: string) => {
    if (viaje) return
    setErrRegistro(null)
    setViaje('registro')
    const r = await registrarRespuesta({ solicitudId: s.id, personaId: x.id, decision, comentario: comentario.trim() ? comentario : null, fecha, nombre: x.nombre })
    setViaje(null)
    if (r.ok) {
      setManual(null)
      avisar(r.solicitudes
        ? avisoRegistro({ antes: s, despues: r.solicitudes.find(y => y.id === s.id) ?? null, personaId: x.id, decision, nombre: x.nombre, etiqueta })
        : avisoSinRecarga(x.nombre))
      foco.current = [TITULO]
    } else {
      if (r.error) setErrRegistro({ solicitud: s.id, persona: x.id, error: r.error })
      foco.current = [idRegistrar, TITULO]
    }
    repintar(n => n + 1)
  }
  /** Retira de revisión (Task 7.3). Con el ok, su aviso y el foco al título de la vista (la de borrador); si no, el error
   *  queda junto a «Retirar de revisión» y el foco vuelve a él (o al título, si la vista cambió). */
  const retirar = async (s: SolicitudVista) => {
    if (viaje) return
    setErrRetiro(null)
    setViaje('retiro')
    const r = await retirarSolicitud({ solicitudId: s.id, version, etiqueta })
    setViaje(null)
    setConfRetiro(null)
    if (r.ok) {
      avisar(avisoRetiro(etiqueta))
      foco.current = [TITULO]
    } else {
      if (r.error) setErrRetiro({ solicitud: s.id, error: r.error })
      foco.current = [idRetirar, TITULO]
    }
    repintar(n => n + 1)
  }

  /** «Reenviar» (Task 7.6b). Con el ok, el aviso dice si salió (con lo que trajo la recarga); si no, el error de la
   *  acción. El foco vuelve a su «Reenviar» o, si ya no está (salió), al título de la vista. */
  const reenviar = async (s: SolicitudVista, clave: string, correo: string) => {
    if (viaje || reenvio) return
    setReenvio(clave)
    const r = await reenviarCorreo({ solicitudId: s.id, clave, correo })
    setReenvio(null)
    if (r.ok) avisar(avisoReenvio({ solicitudes: r.solicitudes, solicitudId: s.id, clave, correo }))
    foco.current = [idReenviar(clave), TITULO]
    repintar(n => n + 1)
  }
  /** Los avisos del cierre que el estado de la solicitud debe (con cambios, aprobada). */
  const informadosDeAhora = informadosDe(proc.participantes)
  const cierreDe = (s: SolicitudVista) => avisosDeCierre(s, informadosDeAhora.map(c => c.correo.trim()))

  if (modelo.estado === 'borrador') return <div className="aprobacion">{preparar(null)}{historial}</div>

  if (modelo.estado === 'cambios') {
    const pidieron = ap ? ap.personas.filter(x => x.decision === 'cambios').map(x => x.nombre) : []
    return (
      <div className="aprobacion">
        {/* Task 7.4: lleva a «Cambios pedidos en la aprobación» del Resumen (§6.9), con el foco en su título. */}
        {pidieron.length > 0 && (
          <Aviso tono="alerta" acciones={<Boton tamano="sm" onClick={() => ir('resumen', null, { ancla: 'cambios-pedidos' })}>Ver en el Resumen</Boton>}>
            {lista(pidieron)} {pidieron.length === 1 ? 'pidió' : 'pidieron'} cambios: edita esta versión y vuelve a enviarla.
          </Aviso>
        )}
        {ap && <PanelDeSolicitud ap={ap} modelo={modelo} etiqueta={etiqueta} refTitulo={refTitulo} pie={cierreDe(ap).length > 0 ? (
          <CierreCorreos s={ap} debidos={cierreDe(ap)} reenvio={reenvio} idReenviar={idReenviar}
            onReenviar={(clave, correo) => { void reenviar(ap, clave, correo) }} />
        ) : undefined} />}
        {preparar(ap)}
        {historial}
      </div>
    )
  }

  if (!ap) {
    // En revisión o aprobada, pero la lista no trae su solicitud (la recarga tras enviar falló).
    return (
      <div className="aprobacion">
        <section className="tarjeta" aria-labelledby={idEnviar + '-sin'}>
          <h2 className="tarjeta__t" id={idEnviar + '-sin'} tabIndex={-1} ref={refTitulo}>{modelo.estado === 'revision' ? 'En revisión' : 'Aprobada'}</h2>
          <p className="texto">No pudimos traer la solicitud de {etiqueta}. Actualiza para verla.</p>
          <div className="kz-row">{botonActualizar}</div>
        </section>
        {historial}
      </div>
    )
  }

  if (modelo.estado === 'revision') {
    const etapas = etapasDeSolicitud(ap)
    const actual = etapas.findIndex(e => e.estado === 'activa')
    const enCurso = actual >= 0 ? (etapas.length > 1 ? 'Etapa ' + (actual + 1) + ': ' : '') + ETAPAS[etapas[actual].tipo].titulo : 'En revisión'
    return (
      <div className="aprobacion">
        <section className="tarjeta aprob-pasos" aria-labelledby={idEnviar + '-pasos'}>
          <h2 className="tarjeta__t" id={idEnviar + '-pasos'} tabIndex={-1} ref={refTitulo}>{enCurso}</h2>
          <ol className="aprob-pasos__l">
            <li><span>Kaze le manda a cada persona un correo con su enlace y su código; bajo su nombre ves si salió. Si no salió, usa <b>Reenviar</b>, o prepáralo tú con <b>Enviar correo</b>.</span></li>
            <li><span>Cada persona responde desde el enlace de su correo y su respuesta llega a esta pestaña.</span></li>
          </ol>
          <div className="kz-row">{botonActualizar}</div>
        </section>
        <PanelDeSolicitud ap={ap} modelo={modelo} etiqueta={etiqueta} acciones={x => (manual === x.id ? (
          <RegistroManual etapa={x.etapa} persona={x} ventana={ventanaRegistro(ap, x.etapa, new Date())} idRegistrar={idRegistrar}
            error={errRegistro && errRegistro.solicitud === ap.id && errRegistro.persona === x.id ? errRegistro.error : null}
            viajando={viaje === 'registro'} onRegistrar={(d, c, f) => { void registrar(ap, x, d, c, f) }}
            onCancelar={() => { setManual(null); setErrRegistro(null); foco.current = [idAMano(x), TITULO] }} />
        ) : (
          <>
            <MenuCorreo nombre={'Enviar correo a ' + x.nombre} avisar={avisar} copiado={COPIADO_INVITACION}
              correo={correoDePersona({ proceso: proc.nombre, codigoDoc: proc.codigoDoc, solicitud: ap, persona: x, origen, remitente: yo.nombre })} />
            {/* Sin correo o con uno no válido (fix round 1, C-M3): no le sale la invitación automática. */}
            {!correoValido(x.correo) && <span className="nota">{SIN_CORREO_ENVIO}</span>}
            {correoValido(x.correo) && (
              <LineaCorreo fila={ap.correos.find(c => c.clave === 'invitacion:' + x.id) ?? null} idReenviar={idReenviar('invitacion:' + x.id)}
                correo={correoDeInvitacion(x.nombre)} viajando={reenvio === 'invitacion:' + x.id}
                onReenviar={() => { void reenviar(ap, 'invitacion:' + x.id, correoDeInvitacion(x.nombre)) }} />
            )}
            <button type="button" id={idAMano(x)} className="kz-link" aria-label={'Registrar a mano la respuesta de ' + x.nombre}
              onClick={() => { setErrRegistro(null); setManual(x.id) }}>Registrar a mano</button>
          </>
        ))} />
        <div className="kz-row aprob-retirar">
          {confRetiro === ap.id ? (
            <>
              <Confirmar texto={'¿Retirar ' + etiqueta + ' de revisión? Vuelve a borrador; las respuestas que ya llegaron se pierden.'} accion="Retirar de revisión"
                onSi={() => { void retirar(ap) }} onNo={() => { if (!viaje) { setConfRetiro(null); foco.current = [idRetirar, TITULO] } }} />
              {viaje === 'retiro' && <Viajando texto={RETIRANDO} />}
            </>
          ) : (
            <button type="button" id={idRetirar} className="kz-link" onClick={() => { setErrRetiro(null); setConfRetiro(ap.id) }}>Retirar de revisión</button>
          )}
        </div>
        {errRetiro && errRetiro.solicitud === ap.id && <p className="kz-field__error" role="alert">{errRetiro.error}</p>}
        {historial}
      </div>
    )
  }

  // Aprobada: «Avisar a los informados» (aprobar.jsx:275-283), de los contactos de ahora con correo válido; antes, las
  // líneas de los avisos automáticos del cierre (Task 7.6b).
  const informados = informadosDeAhora
  const cierre = cierreDe(ap)
  // Más de 49 informados (fix round 1): el aviso automático va a los primeros; el panel dice cuántos quedan fuera.
  const notaTope = cierre.some(d => d.tipo === 'informados') ? notaTopeInformados(informadosDelAviso(informados.map(c => c.correo)).fuera) : null
  const pie = (cierre.length > 0 || informados.length > 0) && (<>
    {cierre.length > 0 && <CierreCorreos s={ap} debidos={cierre} reenvio={reenvio} idReenviar={idReenviar}
      onReenviar={(clave, correo) => { void reenviar(ap, clave, correo) }} />}
    {notaTope && <p className="nota">{notaTope}</p>}
    {informados.length > 0 && <div className="kz-row aprob-inf"><span className="texto">Avisa a los informados ({informados.map(c => c.nombre).join(', ')}) y adjunta el documento Word.</span>
      <MenuCorreo etiqueta="Avisar a los informados" avisar={avisar} copiado={COPIADO_INFORMADOS}
        correo={correoInformados(proc.nombre, proc.codigoDoc, version, ap.numero, informados.map(c => c.correo.trim()), yo.nombre)} /></div>}
  </>)
  return (
    <div className="aprobacion">
      <PanelDeSolicitud ap={ap} modelo={modelo} etiqueta={etiqueta} pie={pie || undefined} refTitulo={refTitulo} />
      {historial}
    </div>
  )
}
