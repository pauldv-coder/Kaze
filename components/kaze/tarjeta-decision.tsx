import type * as React from 'react'
import { DESTINO_FIN, revisarDecision, type ActividadSecuenciada, type MotivoRevision } from '@/lib/captura/secuencia'
import { Boton } from './boton'
import { cx } from './cx'
import { ElementoBPMN } from './elemento-bpmn'
import { EstadoConfirmacion } from './estado'
import { ValorCampo } from './valor-campo'

export interface SalidaDecision {
  condicion: string
  /** Clave de la actividad destino, DESTINO_FIN, o null si aún no se sabe. */
  destino?: string | null
  /** Obsoleto: texto libre para maquetas. */
  siguiente?: string
  porDefecto?: boolean
  /** 'retrabajo' | 'rechazo' | 'cancelacion' | 'excepcion' (string del modelo). */
  clase?: string | null
}

export interface Decision {
  pregunta: string
  /** Clave de la actividad de la que sale la decisión. */
  origen?: string | null
  decide?: string | null
  /** 'exclusiva' | 'inclusiva' | 'paralela' (string del modelo; otro valor se pinta como exclusiva). */
  tipo?: string
  salidas: SalidaDecision[]
  /** Guardado al confirmar: la fase del origen en ese momento. */
  contexto?: { faseOrigen?: string | null }
  /** Ids de motivos que el analista decidió mantener. */
  aceptados?: string[]
}

export interface TarjetaDecisionProps extends Decision {
  /** Obsoleto: texto libre del punto del proceso. */
  punto?: string
  /** 'confirmado' | 'sugerencia' | 'pregunta' (string del modelo). */
  estado?: string
  /** Secuencia actual para mostrar números y calcular la revisión. */
  secuencia?: ActividadSecuenciada[]
  /** Motivos ya calculados; si falta, se calculan con revisarDecision. */
  motivos?: MotivoRevision[]
  onMantener?: (ids: string[]) => void
  onReasignarOrigen?: () => void
  onEliminar?: () => void
  onMarcarRetrabajo?: (salida: number) => void
  onCambiarDestino?: (salida: number) => void
  onEditar?: () => void
}

const TIPO_DECISION: Record<string, { label: string; bpmn: string }> = {
  exclusiva: { label: 'Solo un camino', bpmn: 'Compuerta exclusiva' },
  inclusiva: { label: 'Uno o varios caminos', bpmn: 'Compuerta inclusiva' },
  paralela: { label: 'Todos a la vez', bpmn: 'Compuerta paralela' },
}

/** El tipo del modelo es un string: el rombo solo se dibuja para los tres de compuerta; otro valor cae en
    exclusiva, igual que su texto (TIPO_DECISION[tipo] ?? exclusiva). */
const compuerta = (tipo: string): 'exclusiva' | 'inclusiva' | 'paralela' => (tipo === 'inclusiva' || tipo === 'paralela' ? tipo : 'exclusiva')

const CLASES_SALIDA: Record<string, string> = { retrabajo: 'Retrabajo', rechazo: 'Rechazo', cancelacion: 'Cancelación', excepcion: 'Excepción' }

export function TarjetaDecision({ pregunta, punto, decide, tipo = 'exclusiva', salidas, estado = 'confirmado',
  origen, secuencia, motivos: motivosProp, contexto, aceptados,
  onMantener, onReasignarOrigen, onEliminar, onMarcarRetrabajo, onCambiarDestino, onEditar }: TarjetaDecisionProps): React.ReactElement {
  const t = TIPO_DECISION[tipo] ?? TIPO_DECISION.exclusiva
  const idx: Record<string, ActividadSecuenciada> = {}
  ;(secuencia || []).forEach(a => { idx[a.clave] = a })
  // `revisarDecision` pide `destino` explícito (string | null): undefined y null significan lo mismo ahí (!s.destino).
  const motivos = motivosProp || (secuencia
    ? revisarDecision({ origen, salidas: salidas.map(s => ({ ...s, destino: s.destino ?? null })), contexto, aceptados }, secuencia)
    : [])
  const revisar = motivos.length > 0
  const etiqueta = (clave: string): React.ReactElement => {
    if (clave === DESTINO_FIN) return <span className="kz-dec__fin">Termina el proceso</span>
    const a = idx[clave]
    if (!a) return <span className="kz-dec__roto">Actividad eliminada</span>
    return <span><b className="kz-dec__cod">{a.codigo || 'Sin número'}</b> · {a.nombre}</span>
  }
  const puntoVista = origen !== undefined
    ? (origen ? <span>Después de {etiqueta(origen)}</span> : <ValorCampo valor="desconocido" />)
    : (punto || <ValorCampo valor="desconocido" />)
  const porSalida: Record<number, MotivoRevision[]> = {}
  motivos.forEach(m => { if (m.salida != null) (porSalida[m.salida] = porSalida[m.salida] || []).push(m) })
  const todosMantenibles = revisar && motivos.every(m => m.mantenible)
  const sinOrigen = motivos.some(m => m.tipo === 'origen-eliminado' || m.tipo === 'origen-sin-fase' || m.tipo === 'origen-cambio-fase')
  return (
    <article className={cx('kz-dec', estado === 'sugerencia' && !revisar && 'kz-dec--ia', revisar && 'kz-dec--revisar')}>
      {revisar && (
        <div className="kz-dec__rev" role="status">
          <div className="kz-dec__rev-t">Revisar esta decisión</div>
          <ul className="kz-dec__rev-l">{motivos.map(m => <li key={m.id}>{m.texto}</li>)}</ul>
          {(onMantener || onReasignarOrigen || onEliminar) && (
            <div className="kz-row">
              {todosMantenibles && onMantener && <Boton tamano="sm" onClick={() => onMantener(motivos.map(m => m.id))}>Mantener así</Boton>}
              {sinOrigen && onReasignarOrigen && <Boton tamano="sm" onClick={onReasignarOrigen}>Reasignar origen</Boton>}
              {onEliminar && <Boton tamano="sm" variante="destructivo" onClick={onEliminar}>Eliminar decisión</Boton>}
            </div>
          )}
        </div>
      )}
      <header className="kz-dec__head">
        <div className="kz-dec__q">{pregunta}</div>
        <div className="kz-row">
          <EstadoConfirmacion estado={revisar ? 'revisar' : estado} />
          {onEditar && <Boton tamano="sm" onClick={onEditar}>Editar</Boton>}
        </div>
      </header>
      <dl className="kz-dec__meta">
        <dt>Dónde</dt><dd>{puntoVista}</dd>
        <dt>Decide</dt><dd>{decide || <ValorCampo valor="desconocido" />}</dd>
        <dt>Tipo</dt><dd><span className="kz-dec__type"><ElementoBPMN tipo={compuerta(tipo)} tamano={18} />{t.label}</span><span className="kz-dec__bpmn"> · {t.bpmn}</span></dd>
      </dl>
      <ol className="kz-dec__outs">
        {(salidas || []).map((s, i) => {
          const ms = porSalida[i] || []
          const atras = ms.some(m => m.tipo === 'hacia-atras')
          const roto = ms.some(m => m.tipo === 'destino-eliminado' || m.tipo === 'destino-sin-fase')
          const destinoVista = s.destino !== undefined
            ? (s.destino ? etiqueta(s.destino) : <ValorCampo valor="desconocido" />)
            : (s.siguiente || <ValorCampo valor="desconocido" />)
          return (
            <li key={i} className={cx('kz-dec__out', s.clase && 'kz-dec__out--' + s.clase, ms.length > 0 && 'kz-dec__out--revisar')}>
              <span className="kz-dec__cond">{s.condicion}</span>
              <span className="kz-dec__arrow" aria-hidden="true">{atras || s.clase === 'retrabajo' ? '↩' : '→'}</span>
              <span className="kz-dec__next">{destinoVista}</span>
              {s.porDefecto && <span className="kz-tag">Por defecto</span>}
              {s.clase && <span className={cx('kz-tag', 'kz-tag--' + s.clase)}>{CLASES_SALIDA[s.clase]}</span>}
              {atras && onMarcarRetrabajo && <Boton tamano="sm" onClick={() => onMarcarRetrabajo(i)}>Es retrabajo</Boton>}
              {(atras || roto) && onCambiarDestino && <Boton tamano="sm" onClick={() => onCambiarDestino(i)}>Cambiar destino</Boton>}
            </li>
          )
        })}
      </ol>
    </article>
  )
}
