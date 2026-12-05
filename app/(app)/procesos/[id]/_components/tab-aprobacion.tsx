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
   - En revisión, sin «Descargar la fotografía» ni «Registrar una respuesta» pegada (§6.7); el correo de cada persona,
     el registro a mano y el retiro llegan con las tareas 7.2 y 7.3. La pestaña recarga el proceso y sus solicitudes al
     montarse (al volver a ella) y con «Actualizar».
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
     los informados» (en CCO, con el Word adjunto a mano). */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Boton, PanelAprobacion, type EtapaAprobacion } from '@/components/kaze'
import {
  ETAPAS, NOMBRE_PAPEL, correoDePersona, correoInformados, estadoVersion, etapasDeSolicitud, etiquetaVersion, iniciales, informadosDe, seleccionInicial,
  type Seleccion,
} from '@/lib/captura/aprobacion'
import { estadoEnvio, SIN_CONTACTOS, SIN_REVISION, textoErrores, textoRepetidos, type DiagramaDeCopia, type RevisionEnvio } from '@/lib/captura/envio'
import { avisos, fechaCorta, tieneValor } from '@/lib/captura/modelo'
import { lista } from '@/lib/captura/lengua'
import { aprobacionesDe } from '@/lib/captura/word'
import type { DiagramaLienzo } from '@/lib/captura/bpmn/revision'
import type { ResultadoRevision } from '@/lib/captura/bpmn/validar'
import type { Contacto, ProcesoVista, VersionId, VersionVista } from '@/lib/captura/tipos'
import type { PersonaVista, SolicitudVista } from '@/lib/data/aprobaciones'
import type { ComunPestana, Ir } from '../editor'
import { calcularDiagramaDocumento } from './diagrama-documento'
import { apagadoPorTope, Aviso, BotonTope } from './ui'
import { MenuCorreo } from './menu-correo'

/** Copy adaptado de aprobar.jsx:209: ya no hay fotografía adjunta ni respuesta que se pegue (§6.1, §6.7). */
const TEXTO_ENVIO = 'Cada persona recibe un correo con un enlace y su código. Abre el enlace, escribe su código y aprueba o escribe los cambios que pide; su respuesta llega sola a esta pestaña. Mientras está en revisión, nadie edita esta versión.'

/** Los avisos de «Copiar el correo» (aprobar.jsx:51, sin la fotografía adjunta: §6.7). Copy nuevo. */
const COPIADO_INVITACION = 'Correo copiado: pégalo en un mensaje nuevo.'
const COPIADO_INFORMADOS = 'Correo copiado: pégalo en un mensaje nuevo y adjunta el documento Word.'
/** Una persona que salió sin correo en el envío. Copy nuevo: el prototipo decía «Agrega su correo en el Resumen.», pero
 *  la solicitud ya salió con lo que había y lo que se agregue después no le llega (§6.8). */
const SIN_CORREO_ENVIO = 'Sin correo en el envío: escribe su dirección en el mensaje, o registra su respuesta a mano.'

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

function PanelDeSolicitud({ ap, modelo, etiqueta, acciones, pie }: {
  ap: SolicitudVista; modelo: VersionVista; etiqueta: string
  /** Las acciones de una persona pendiente de la etapa en curso (solo en revisión). */
  acciones?: (x: PersonaVista) => ReactNode
  pie?: ReactNode
}) {
  const nAct = Object.keys(modelo.actividades).length
  const resumen = nAct + (nAct === 1 ? ' actividad' : ' actividades') + ' · ' + modelo.decisiones.length + (modelo.decisiones.length === 1 ? ' decisión' : ' decisiones')
  const etapas: EtapaAprobacion[] = etapasDeSolicitud(ap).map(et => ({
    titulo: ETAPAS[et.tipo].titulo, estado: et.estado,
    nota: et.estado === 'espera' ? 'Se abre cuando lleguen todos los vistos buenos.' : undefined,
    aprobadores: et.personas.map(x => personaDelPanel(x, acciones && et.estado === 'activa' && x.decision === 'pendiente' ? acciones(x) : undefined)),
  }))
  return (
    <PanelAprobacion titulo={'Aprobación de ' + etiqueta} version={'Enviada el ' + fechaCorta(ap.enviada_at) + (ap.remitente_nombre ? ' por ' + ap.remitente_nombre : '')}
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
function PrepararEnvio({ proc, modelo, version, etiqueta, anterior, ir, idEnviar, enviar, fallo, actualizar }: {
  proc: ProcesoVista; modelo: VersionVista; version: VersionId; etiqueta: string; anterior: PersonaVista[] | null; ir: Ir
  idEnviar: string; enviar: (seleccion: Seleccion, previo: DiagramaDeCopia | null) => Promise<void>
  fallo: FalloEnvio | null; actualizar: ReactNode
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
      <h2 className="tarjeta__t" id={base + '-t'}>{(reenvio ? 'Enviar de nuevo ' : 'Enviar ') + etiqueta + ' a revisión'}</h2>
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
      </div>
      {/* Junto al botón y hasta el siguiente intento (el brindis se va a los 4 s): revisión de la 7.1, C-m2. */}
      {fallo && <p className="kz-field__error" role="alert">{fallo.error}</p>}
      {fallo?.dudoso && <div className="kz-row">{actualizar}</div>}
    </section>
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

export function TabAprobacion({ proc, modelo, version, ir, solicitudes, enviarARevision, actualizarAprobacion, ocupado, conciliando, yo, origen, avisar }: ComunPestana) {
  const etiqueta = etiquetaVersion(version, modelo.numero)
  const idEnviar = useId()
  const idActualizar = useId()
  const titulo = useRef<HTMLHeadingElement>(null)
  // A dónde va el foco cuando el contenido deja de estar `inert` (tras enviar) o tras «Actualizar».
  const foco = useRef<'titulo' | 'enviar' | 'actualizar' | null>(null)
  const [, repintar] = useState(0)
  const [actualizando, setActualizando] = useState(false)
  // El error del último envío y la copia que quedó en pantalla con él: se ve mientras se vea esa copia.
  const [fallo, setFallo] = useState<(FalloEnvio & { de: ProcesoVista }) | null>(null)

  // Al volver a la pestaña (se monta cada vez), lo del servidor: las respuestas que llegaron y el estado de la versión.
  // Restaurado de la caché, después de conciliar: antes, el rev propio más nuevo se tomaría por ajeno (A-M1).
  useEffect(() => { if (!conciliando) void actualizarAprobacion(false) }, [conciliando, actualizarAprobacion])
  useEffect(() => {
    if (ocupado || !foco.current) return
    const que = foco.current
    foco.current = null
    const destino = que === 'titulo' ? titulo.current : document.getElementById(que === 'enviar' ? idEnviar : idActualizar)
    // Si lo que se buscaba ya no está (la vista cambió), a la pestaña: el foco no cae al body.
    ;(destino ?? titulo.current ?? document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus()
  })

  const enviar = async (seleccion: Seleccion, previo: DiagramaDeCopia | null) => {
    setFallo(null)
    const r = await enviarARevision({ version, seleccion, previo })
    if (!r.ok && r.error) setFallo({ error: r.error, dudoso: r.dudoso, de: r.copia })
    foco.current = r.ok ? 'titulo' : 'enviar'
    repintar(x => x + 1)
  }
  const actualizar = async () => {
    if (actualizando) return
    setActualizando(true)
    try {
      await actualizarAprobacion(true)
    } finally {
      setActualizando(false)
      foco.current = 'actualizar'
    }
  }
  const botonActualizar = <BotonTope id={idActualizar} tamano="sm" tope={actualizando ? 'Actualizando…' : null} onClick={() => { void actualizar() }}>Actualizar</BotonTope>

  // La última solicitud de esta versión y número; vale si su estado es el de la versión (con la lista al día).
  const ultima = solicitudes.filter(s => s.version === version && s.numero === modelo.numero).sort((a, b) => b.ronda - a.ronda)[0] ?? null
  const ap = ultima && estadoVersion(solicitudes, version, modelo.numero) === modelo.estado ? ultima : null
  const historial = <Historial solicitudes={solicitudes} version={version} numero={modelo.numero} />
  const preparar = (anterior: SolicitudVista | null) => (
    <PrepararEnvio key={anterior?.id ?? 'raci'} proc={proc} modelo={modelo} version={version} etiqueta={etiqueta} anterior={anterior?.personas ?? null}
      ir={ir} idEnviar={idEnviar} enviar={enviar} fallo={fallo && fallo.de === proc ? fallo : null} actualizar={botonActualizar} />
  )

  if (modelo.estado === 'borrador') return <div className="aprobacion">{preparar(null)}{historial}</div>

  if (modelo.estado === 'cambios') {
    const pidieron = ap ? ap.personas.filter(x => x.decision === 'cambios').map(x => x.nombre) : []
    return (
      <div className="aprobacion">
        {pidieron.length > 0 && <Aviso tono="alerta">{lista(pidieron)} {pidieron.length === 1 ? 'pidió' : 'pidieron'} cambios: edita esta versión y vuelve a enviarla.</Aviso>}
        {ap && <PanelDeSolicitud ap={ap} modelo={modelo} etiqueta={etiqueta} />}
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
          <h2 className="tarjeta__t" id={idEnviar + '-sin'} tabIndex={-1} ref={titulo}>{modelo.estado === 'revision' ? 'En revisión' : 'Aprobada'}</h2>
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
          <h2 className="tarjeta__t" id={idEnviar + '-pasos'} tabIndex={-1} ref={titulo}>{enCurso}</h2>
          <p className="texto">Cada persona responde desde el enlace de su correo y su respuesta llega a esta pestaña.</p>
          <div className="kz-row">{botonActualizar}</div>
        </section>
        <PanelDeSolicitud ap={ap} modelo={modelo} etiqueta={etiqueta} acciones={x => (
          <>
            <MenuCorreo avisar={avisar} copiado={COPIADO_INVITACION}
              correo={correoDePersona({ proceso: proc.nombre, codigoDoc: proc.codigoDoc, solicitud: ap, persona: x, origen, remitente: yo.nombre })} />
            {!x.correo && <span className="nota">{SIN_CORREO_ENVIO}</span>}
          </>
        )} />
        {historial}
      </div>
    )
  }

  // Aprobada: «Avisar a los informados» (aprobar.jsx:275-283), de los contactos de ahora con correo válido.
  const informados = informadosDe(proc.participantes)
  const pie = informados.length > 0 && (
    <div className="kz-row aprob-inf"><span className="texto">Avisa a los informados ({informados.map(c => c.nombre).join(', ')}) y adjunta el documento Word.</span>
      <MenuCorreo etiqueta="Avisar a los informados" avisar={avisar} copiado={COPIADO_INFORMADOS}
        correo={correoInformados(proc.nombre, proc.codigoDoc, version, ap.numero, informados.map(c => c.correo.trim()), yo.nombre)} /></div>
  )
  return (
    <div className="aprobacion">
      <PanelDeSolicitud ap={ap} modelo={modelo} etiqueta={etiqueta} pie={pie || undefined} />
      {historial}
    </div>
  )
}
