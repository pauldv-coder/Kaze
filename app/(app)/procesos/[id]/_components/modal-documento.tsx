'use client'

/* Exportar el documento Word del proceso. Port de `ModalDocumento` (reference/captura/prototipo/src/exportar.jsx), con
   los cambios de la Task 6.3:
   - El bloqueo es la revisión de la copia que se exporta (fix round 1 de 6.2+6.3, I1): la calcula el mismo worker que
     el diagrama del documento (`calcularDiagramaDocumento`), con la ficha de la que sale el documento. No la del
     editor: mientras recalcula enseña la anterior (otra versión, otra copia adoptada, la edición que entró al pulsar
     el botón) y, en una versión enviada, revisa la ficha viva y no la de la fotografía. Como `revisionBloquea`, una
     revisión que se calcula o que falló también bloquea; si falló, «Reintentar» la vuelve a calcular. «Ver en el
     diagrama» cierra el modal y abre la pestaña Diagrama.
   - Los botones apagados van con `aria-disabled` y el motivo ligado (`BotonTope`): el que tiene el foco no lo suelta
     (con `disabled`, al pulsar «Descargar Word» el foco caía al body mientras se armaba).
   - El diagrama del documento sale de un worker propio (`calcularDiagramaDocumento`), no de `generarBPMN` aquí; la
     recomendación «una hoja por fase» llega con él (hasta que la persona marque o desmarque la casilla).
   - De una versión en revisión o aprobada, la ficha sale de la fotografía de su solicitud (`fotografiaSolicitudAction`);
     si la lista del editor no trae esa solicitud (`origenFicha`), no se exporta: no sale con la ficha viva en silencio.
   - Las aprobaciones (portada, «Elaboró», control de cambios) salen de las solicitudes aprobadas (`aprobacionesDe`).
   - Los archivos de los anexos vienen de Storage (`urlDescargaAction` + `fetch`): el que ya no está o no baja se cuenta y
     el .zip sale sin él, como en el prototipo.
   - Sin el paso «Confirma la descarga…» (era del visor de artefactos): `bajar` descarga directo.
   - Con el error, «Reintentar» repite la misma exportación (en el prototipo se volvía a pulsar el botón). El .docx se
     arma en un worker nuevo cada vez (generador-word.ts): así reintentar vuelve a pedir el chunk de `docx`.
   - Si el modal se cierra mientras se arma, no baja nada. */
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { esCorteDeRed } from '@/lib/captura/editor'
import type { DiagramaLienzo } from '@/lib/captura/bpmn/revision'
import type { ResultadoRevision } from '@/lib/captura/bpmn/validar'
import {
  aprobacionesDe, exportarDocumento, fichaDeFotografia, origenFicha, PAPELES, revisarDocumento, type EntornoExportar, type Papel,
} from '@/lib/captura/word'
import type { Fotografia } from '@/lib/captura/fotografia'
import type { ProcesoVista, VersionId, VersionVista } from '@/lib/captura/tipos'
import type { SolicitudVista } from '@/lib/data/aprobaciones'
import { Boton } from '@/components/kaze'
import { fotografiaSolicitudAction, urlDescargaAction } from '../../actions'
import { bajar } from './descargar'
import { pngDeSvg, svgDelDiagrama } from './lienzo'
import { calcularDiagramaDocumento } from './diagrama-documento'
import { generadorEnWorker } from './generador-word'
import { RevisionDiagrama } from './tab-diagrama'
import { BotonTope, Modal, Pensando } from './ui'

/** Una excepción que no es de red (la navegación de la sesión caducada) se relanza fuera de la promesa, para que Next
 *  navegue con el `NEXT_REDIRECT` (como `relanzar` del editor). */
const relanzar = (e: unknown): void => { queueMicrotask(() => { throw e }) }

/** Lo que el navegador le da a `exportarDocumento`: bpmn-js, el canvas, Storage y el generador en un worker. */
const ENTORNO: EntornoExportar = {
  svgDelDiagrama,
  pngDeSvg,
  generador: generadorEnWorker,
  async leerArchivo(ar) {
    let r: Awaited<ReturnType<typeof urlDescargaAction>>
    try {
      r = await urlDescargaAction(ar.path, ar.nombre)
    } catch (e) {
      if (!esCorteDeRed(e)) relanzar(e)
      return null
    }
    if (!r.ok) return null
    try {
      const res = await fetch(r.url)
      if (!res.ok) return null
      return new Uint8Array(await res.arrayBuffer())
    } catch {
      return null
    }
  },
}

const ERROR_RED = 'No se pudo cargar el generador de Word. Revisa tu conexión y vuelve a intentarlo.'
const ERROR_ARMAR = 'No se pudo armar el documento. Vuelve a intentarlo.'
const SIN_REVISION = 'No se pudo revisar el diagrama: mientras tanto no se puede exportar el proceso.'
const SIN_SOLICITUD = 'No se encontró la versión enviada. Recarga la página y vuelve a abrir el documento.'

type Estado = { fase: 'listo' } | { fase: 'armando'; texto: string } | { fase: 'hecho'; texto: string } | { fase: 'error'; texto: string; conAnexos: boolean }
/** La ficha de una versión enviada: se trae la fotografía de su solicitud. */
type Ficha = { tipo: 'viva' } | { tipo: 'cargando' } | { tipo: 'lista'; foto: Fotografia } | { tipo: 'error'; texto: string }
/** El diagrama del documento y su revisión (del worker), con la copia, la versión y el intento de los que salieron. */
type Calculo = { de: ProcesoVista; version: VersionId; intento: number } & ({ tipo: 'lista'; revision: ResultadoRevision; diagrama: DiagramaLienzo } | { tipo: 'fallo' })
type CalculoListo = Extract<Calculo, { tipo: 'lista' }>

export interface ModalDocumentoProps {
  proc: ProcesoVista
  modelo: VersionVista
  version: VersionId
  solicitudes: SolicitudVista[]
  onCerrar: () => void
  onVerDiagrama: () => void
}

export function ModalDocumento({ proc, modelo, version, solicitudes, onCerrar, onVerDiagrama }: ModalDocumentoProps) {
  const idWord = useId()
  const idZip = useId()
  // De dónde sale la ficha (spec §5.4): la viva, o la solicitud abierta de una versión en revisión o la aprobada de una
  // aprobada. Bloqueada sin esa solicitud, `sin`: un error, no la ficha viva.
  const origen = origenFicha(solicitudes, version, modelo)
  const sinSolicitud = origen.tipo === 'sin'
  const idSolicitud = origen.tipo === 'solicitud' ? origen.id : null
  // La respuesta, con la solicitud de la que es: si cambia la solicitud, lo que había ya no vale.
  const [leida, setLeida] = useState<{ id: string; ficha: Ficha } | null>(null)
  const ficha = useMemo<Ficha>(() => (sinSolicitud ? { tipo: 'error', texto: SIN_SOLICITUD }
    : !idSolicitud ? { tipo: 'viva' } : leida && leida.id === idSolicitud ? leida.ficha : { tipo: 'cargando' }), [sinSolicitud, idSolicitud, leida])
  useEffect(() => {
    if (!idSolicitud) return undefined
    let vivo = true
    void (async () => {
      let r: Awaited<ReturnType<typeof fotografiaSolicitudAction>>
      try {
        r = await fotografiaSolicitudAction(idSolicitud)
      } catch (e) {
        if (!esCorteDeRed(e)) relanzar(e)
        if (vivo) setLeida({ id: idSolicitud, ficha: { tipo: 'error', texto: 'No se pudo traer la versión enviada. Revisa tu conexión y vuelve a abrir el documento.' } })
        return
      }
      if (!vivo) return
      setLeida({ id: idSolicitud, ficha: r.ok ? { tipo: 'lista', foto: r.fotografia } : { tipo: 'error', texto: r.error + '. Vuelve a abrir el documento.' } })
    })()
    return () => { vivo = false }
  }, [idSolicitud])
  const procDoc = useMemo(() => (ficha.tipo === 'viva' ? proc : ficha.tipo === 'lista' ? fichaDeFotografia(proc, ficha.foto) : null), [ficha, proc])

  // El diagrama del documento y la revisión de esa misma copia, en su worker: de ella sale la puerta (I1). Se recalcula
  // cuando cambia la copia que se exporta, y con «Reintentar» (`intento`) si el cálculo falló.
  const [intento, setIntento] = useState(0)
  const [calculo, setCalculo] = useState<Calculo | null>(null)
  useEffect(() => {
    if (!procDoc) return undefined
    let vivo = true
    const de = { de: procDoc, version, intento }
    const c = calcularDiagramaDocumento(procDoc, version)
    c.promesa.then(r => { if (vivo) setCalculo({ ...de, tipo: 'lista', ...r }) }, (e: unknown) => {
      if (!vivo) return
      console.error('No se pudo revisar el diagrama del documento: ' + (e instanceof Error ? e.message : String(e)))
      setCalculo({ ...de, tipo: 'fallo' })
    })
    return () => { vivo = false; c.cancelar() }
  }, [procDoc, version, intento])
  // El de la copia que se exporta, o null mientras se calcula: nunca el de otra copia, otra versión u otro intento.
  const actual = calculo && calculo.de === procDoc && calculo.version === version && calculo.intento === intento ? calculo : null

  const rev = useMemo(() => revisarDocumento(procDoc ?? proc, modelo, actual?.tipo === 'lista' ? actual.diagrama.geo : null), [procDoc, proc, modelo, actual])
  const aprobaciones = useMemo(() => aprobacionesDe(solicitudes, version, modelo.numero), [solicitudes, version, modelo.numero])
  const [papel, setPapel] = useState<Papel['id']>('carta')
  // null: lo recomendado (llega con el diagrama); un booleano, lo que eligió la persona.
  const [elegido, setPorFase] = useState<boolean | null>(null)
  const porFase = elegido ?? rev.diagramaChico
  const [estado, setEstado] = useState<Estado>({ fase: 'listo' })
  const vivo = useRef(true)
  useEffect(() => { vivo.current = true; return () => { vivo.current = false } }, [])
  const poner = (e: Estado) => { if (vivo.current) setEstado(e) }
  const etiqueta = (version === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + modelo.numero
  const ocupado = estado.fase === 'armando'

  /** Exporta la copia revisada (`c.de`) con su diagrama: lo que sale es lo que pasó la puerta. */
  const exportar = async (conAnexos: boolean, c: CalculoListo) => {
    poner({ fase: 'armando', texto: 'Preparando…' })
    try {
      const r = await exportarDocumento(ENTORNO, c.de, modelo, version, {
        papel, porFase, conAnexos, aprobaciones, avance: t => poner({ fase: 'armando', texto: t }),
        diagrama: () => Promise.resolve(c.diagrama),
      })
      // Se cerró el modal mientras se armaba: no baja nada.
      if (!vivo.current) return
      const d = bajar(r.nombre, r.datos)
      if (d.ok) {
        const extra = r.perdidos ? ' ' + r.perdidos + (r.perdidos === 1 ? ' archivo adjunto no se pudo traer y no va en el .zip.' : ' archivos adjuntos no se pudieron traer y no van en el .zip.') : ''
        poner({ fase: 'hecho', texto: 'Archivo entregado: ' + d.nombre + '.' + extra })
      } else poner({ fase: 'error', texto: d.msg, conAnexos })
    } catch (e) {
      poner({ fase: 'error', texto: e instanceof Error && e.message === 'red' ? ERROR_RED : ERROR_ARMAR, conAnexos })
    }
  }
  const sin = !rev.actividades
  const errores = actual?.tipo === 'lista' ? actual.revision.errores : []
  const conErrores = errores.length > 0
  // Por qué no se puede exportar (el motivo de los botones apagados), o null. La revisión es la de la ficha de la que
  // sale el documento: hasta tenerla (la fotografía de una versión enviada), no hay nada que revisar.
  const motivo = sin ? 'Ubica al menos una actividad en una fase: el documento describe las actividades en su secuencia.'
    : ficha.tipo === 'cargando' ? 'Trayendo la versión enviada…'
    : ficha.tipo === 'error' ? ficha.texto
    : !actual ? 'Revisando el diagrama…'
    : actual.tipo === 'fallo' ? SIN_REVISION
    : conErrores ? 'No se puede exportar: el diagrama tiene ' + (errores.length === 1 ? 'un error' : errores.length + ' errores') + '.'
    : null
  // La copia que se puede exportar: revisada y sin errores. Si no, null.
  const listo = motivo === null && actual?.tipo === 'lista' ? actual : null
  /** «Reintentar» la exportación: el foco pasa antes al botón de esa exportación (el de «Reintentar» desaparece al
   *  empezar). Si mientras tanto la copia ya no se puede exportar, el error se va y el botón dice por qué. */
  const reintentar = (conAnexos: boolean) => {
    document.getElementById(conAnexos ? idZip : idWord)?.focus()
    if (listo) void exportar(conAnexos, listo)
    else poner({ fase: 'listo' })
  }
  /** «Reintentar» la revisión que falló: otro cálculo (un worker nuevo). El foco, a «Descargar Word». */
  const revisarOtraVez = () => {
    document.getElementById(idWord)?.focus()
    setIntento(n => n + 1)
  }
  const apagado = ocupado ? (estado.fase === 'armando' ? estado.texto : null) : motivo
  return (
    <Modal titulo="Exportar documento del proceso" onCerrar={onCerrar} ancho={640}
      pie={<>
        <BotonTope id={idWord} variante="primario" tope={apagado} onClick={() => { if (listo && !ocupado) void exportar(false, listo) }}>Descargar Word</BotonTope>
        {rev.conArchivo > 0 && <BotonTope id={idZip} tope={apagado} onClick={() => { if (listo && !ocupado) void exportar(true, listo) }}>Word con anexos (.zip)</BotonTope>}
        <Boton onClick={onCerrar}>Cerrar</Boton>
      </>}>
      <p className="texto">Un documento Word de <b>{etiqueta}</b> que cuenta el proceso como un relato para quien lo ejecuta: objetivo, alcance, el SIPOC, el diagrama en una hoja horizontal y el paso a paso por fases, en tercera persona. Al final van los anexos: los formatos y la ficha técnica de cada actividad.</p>
      <p className="doc-cuenta">{rev.actividades} {rev.actividades === 1 ? 'actividad' : 'actividades'} en {rev.fases} {rev.fases === 1 ? 'fase' : 'fases'} · {rev.anexos} {rev.anexos === 1 ? 'formato' : 'formatos'}{rev.conArchivo ? ' (' + rev.conArchivo + ' con archivo)' : ''} · {rev.referencias} {rev.referencias === 1 ? 'referencia' : 'referencias'}</p>
      <div className="doc-op">
        <span className="doc-op__rot" id={idWord + '-papel'}>Tamaño de página</span>
        <div className="segmento" role="group" aria-labelledby={idWord + '-papel'}>
          {Object.values(PAPELES).map(p => <button key={p.id} type="button" aria-pressed={papel === p.id} onClick={() => setPapel(p.id)} disabled={ocupado}>{p.nombre}</button>)}
        </div>
      </div>
      {rev.fases > 1 && (
        <label className="check doc-check"><input type="checkbox" checked={porFase} disabled={ocupado} onChange={e => setPorFase(e.target.checked)} /> <span>Agregar una hoja por fase con el diagrama ampliado
          <span className="campo__ayuda">{rev.diagramaChico ? 'Recomendado: el proceso completo se reduce tanto para caber en una hoja que impreso no se lee.' : 'El diagrama completo cabe legible en una hoja; esto es opcional.'}</span></span></label>
      )}
      {sin && <p className="kz-field__error">Ubica al menos una actividad en una fase: el documento describe las actividades en su secuencia.</p>}
      {!sin && conErrores && actual?.tipo === 'lista' && (
        <div className="doc-bloqueo" role="alert">
          <p className="doc-bloqueo__tit"><b>No se puede exportar: el diagrama tiene {errores.length === 1 ? 'un error' : errores.length + ' errores'}.</b> Un documento con el flujo mal dibujado o incompleto no sirve para cumplirlo. Corrígelos y vuelve a exportar.</p>
          <RevisionDiagrama rev={actual.revision} compacta onIr={() => onVerDiagrama()} />
          <Boton onClick={onVerDiagrama}>Ver en el diagrama</Boton>
        </div>
      )}
      {!sin && actual?.tipo === 'fallo' && (
        <div className="kz-field__error" role="alert">
          <p>{SIN_REVISION}</p>
          <Boton tamano="sm" onClick={revisarOtraVez}>Reintentar</Boton>
        </div>
      )}
      {ficha.tipo === 'error' && <p className="kz-field__error" role="alert">{ficha.texto}</p>}
      {!sin && !conErrores && rev.notas.length > 0 && (
        <div className="doc-notas"><h3 className="kz-label">Antes de exportar</h3><ul className="lista-avisos">{rev.notas.map((n, i) => <li key={i}>{n}</li>)}</ul></div>
      )}
      <p className="nota">Si al abrirlo Word pregunta si actualiza los campos, acepta: así el contenido muestra los números de página.</p>
      {estado.fase === 'armando' && <Pensando texto={estado.texto} />}
      {estado.fase === 'hecho' && <p className="nota doc-ok" role="status">{estado.texto}</p>}
      {estado.fase === 'error' && (
        <div className="kz-field__error" role="alert">
          <p>{estado.texto}</p>
          <Boton tamano="sm" onClick={() => reintentar(estado.conAnexos)}>Reintentar</Boton>
        </div>
      )}
    </Modal>
  )
}
