'use client'

import type * as React from 'react'
import { cx } from './cx'
import { NombreEnLinea } from './nombre-en-linea'
import { TarjetaActividad, type TarjetaActividadProps } from './tarjeta-actividad'
import { ValorCampo } from './valor-campo'

export interface ColumnaFaseProps extends React.HTMLAttributes<HTMLElement> {
  nombre: string
  numero?: number
  /** Texto del modelo: null o 'desconocido' = falta; 'na' = no aplica. */
  objetivo?: string | null
  entrada?: string | null
  entregables?: string[]
  salida?: string | null
  actividades: Array<TarjetaActividadProps & { clave?: string }>
  /** Columna de actividades aún sin fase: sin número. */
  sinFase?: boolean
  /** Es la fase donde caerá la tarjeta que se arrastra. */
  destino?: boolean
  /** Oculta objetivo y criterios: columna del paso «listar y agrupar». */
  compacta?: boolean
  /** Enlace «Objetivo y criterios · faltan N» (compacta) o «Editar criterios». */
  onEditar?: () => void
  /** Hace del nombre un botón que pide corregirlo. */
  onPedirRenombrar?: () => void
  renombrando?: boolean
  onRenombrar?: (nombre: string) => void
  onCancelarRenombrar?: () => void
  /** Debajo de las tarjetas (TableroFases pone «+ Agregar actividad»). */
  pie?: React.ReactNode
  /** Tarjetas ya compuestas (TableroFases); si no, pinta actividades. */
  children?: React.ReactNode
}

const faltaCriterio = (v: string | null | undefined) => v == null || v === '' || v === 'desconocido'
const criterio = (v: string | null | undefined) => (faltaCriterio(v) ? <ValorCampo valor="desconocido" /> : v === 'na' ? <ValorCampo valor="na" /> : v)

export function ColumnaFase({ nombre, numero, objetivo, entrada, entregables, salida, actividades, sinFase, destino, compacta,
  renombrando, onPedirRenombrar, onRenombrar, onCancelarRenombrar, onEditar, pie, children, className, ...rest }: ColumnaFaseProps): React.ReactElement {
  const n = (actividades || []).length
  const hayEntregables = !!(entregables && entregables.length)
  const faltan = [objetivo, entrada, salida].filter(faltaCriterio).length + (hayEntregables ? 0 : 1)
  return (
    <section {...rest} className={cx('kz-phase', sinFase && 'kz-phase--none', compacta && 'kz-phase--compacta', destino && 'kz-phase--destino', className)} aria-label={sinFase ? 'Actividades sin fase' : 'Fase ' + (numero != null ? numero + ': ' : '') + nombre}>
      <header className="kz-phase__head">
        <div className="kz-phase__title">
          {numero != null && <span className="kz-phase__n">{numero}</span>}
          {renombrando
            ? <NombreEnLinea className="kz-phase__input" valor={nombre} etiqueta="Nombre de la fase" onGuardar={v => { if (onRenombrar) onRenombrar(v) }} onCancelar={() => { if (onCancelarRenombrar) onCancelarRenombrar() }} />
            : onPedirRenombrar && !sinFase
              ? <button type="button" className="kz-phase__nom" onClick={onPedirRenombrar} title="Clic para cambiar el nombre">{nombre}</button>
              : <span>{nombre}</span>}
          <span className="kz-phase__count" title={n === 1 ? '1 actividad' : n + ' actividades'}>{n}<span className="kz-sr">{n === 1 ? ' actividad' : ' actividades'}</span></span>
        </div>
        {!compacta && !faltaCriterio(objetivo) && objetivo !== 'na' && <p className="kz-phase__obj">{objetivo}</p>}
        {sinFase && <p className="kz-phase__obj">Sin número hasta ubicarlas en una fase.</p>}
        {!sinFase && !compacta && (
          <dl className="kz-phase__crit">
            <dt>Entrada</dt><dd>{criterio(entrada)}</dd>
            <dt>Entregables</dt><dd>{hayEntregables && entregables ? entregables.join(', ') : <ValorCampo valor="desconocido" />}</dd>
            <dt>Salida</dt><dd>{criterio(salida)}</dd>
          </dl>
        )}
        {onEditar && !sinFase && (
          <button type="button" className="kz-link kz-phase__edit" onClick={onEditar}>
            {compacta ? 'Objetivo y criterios' : 'Editar criterios'}
            {compacta && <span className="kz-phase__faltan">{faltan ? ' · faltan ' + faltan : ' ✓'}</span>}
          </button>
        )}
      </header>
      <div className="kz-phase__cards" role={n ? 'list' : undefined} aria-label={n ? 'Actividades de ' + nombre : undefined}>
        {children || (actividades || []).map(a => <TarjetaActividad key={a.clave ?? a.id} role="listitem" compacto={compacta} codigo={a.codigo} id={a.id} nombre={a.nombre} responsable={a.responsable} entregable={a.entregable} estado={a.estado} />)}
        {n === 0 && <div className="kz-phase__empty">{pie ? 'Arrastra aquí o escribe abajo' : 'Suelta actividades aquí'}</div>}
      </div>
      {pie}
    </section>
  )
}
