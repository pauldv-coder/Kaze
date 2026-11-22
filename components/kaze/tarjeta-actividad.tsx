'use client'

import { Fragment } from 'react'
import type * as React from 'react'
import { cx } from './cx'
import { EstadoConfirmacion } from './estado'
import { NombreEnLinea } from './nombre-en-linea'
import { ValorCampo } from './valor-campo'

export interface TarjetaActividadProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Número visible («ACT-04»); null = «—» (sin número). */
  codigo?: string | null
  /** Obsoleto: se muestra si no hay codigo. */
  id?: string
  /** Clave interna estable; la tarjeta no la usa (se acepta para poder pasar la actividad entera). */
  clave?: string
  nombre: string
  responsable?: string | null
  entregable?: string | null
  /** 'confirmado' | 'sugerencia' | 'pregunta'; acepta el string del modelo (otro valor se pinta como confirmado). */
  estado?: string
  /** Muestra el asa y el cursor de arrastre (lo pone TableroFases). */
  arrastrable?: boolean
  /** Copia flotante que sigue al puntero. */
  arrastrando?: boolean
  /** Tarjeta atenuada en su sitio mientras se arrastra. */
  origen?: boolean
  /** Su número acaba de cambiar: parpadea el anillo. */
  renumerada?: boolean
  seleccionada?: boolean
  /** Solo número, nombre y estado (paso «listar y agrupar»). */
  compacto?: boolean
  /** Botón «Ficha»: abre el detalle de la actividad. */
  onAbrir?: () => void
  /** El nombre se corrige con un clic (lo pone TableroFases). */
  renombrable?: boolean
  /** Muestra el campo de nombre en su sitio: Enter guarda, Esc cancela. */
  renombrando?: boolean
  onRenombrar?: (nombre: string) => void
  onCancelarRenombrar?: () => void
}

export function TarjetaActividad({ codigo, id, clave: _clave, nombre, responsable, entregable, estado = 'confirmado',
  arrastrando, origen, renumerada, arrastrable, seleccionada, compacto, renombrable, renombrando, onRenombrar, onCancelarRenombrar, onAbrir,
  className, ...rest }: TarjetaActividadProps): React.ReactElement {
  void _clave
  const cod = codigo !== undefined ? codigo : id
  return (
    <div {...rest} className={cx('kz-card', compacto && 'kz-card--compacto', estado === 'sugerencia' && 'kz-card--ia', estado === 'pregunta' && 'kz-card--q',
      arrastrando && 'kz-card--drag', origen && 'kz-card--origen', arrastrable && 'kz-card--arrastrable',
      seleccionada && 'kz-card--sel', className)}>
      <div className="kz-card__top">
        {arrastrable && <span className="kz-grip" aria-hidden="true" title="Arrastrar" />}
        <span className={cx('kz-card__id', renumerada && 'kz-card__id--nuevo', cod == null && 'kz-card__id--sin')} title={cod == null ? 'Sin número: ubícala en una fase' : undefined}>
          {cod == null ? <Fragment><span aria-hidden="true">—</span><span className="kz-sr">Sin número</span></Fragment> : cod}
        </span>
        {onAbrir && <button type="button" className="kz-card__abrir" onClick={onAbrir} aria-label={'Abrir la ficha de «' + nombre + '»'}>Ficha</button>}
        {!(compacto && estado === 'confirmado') && <EstadoConfirmacion estado={estado} compacto />}
      </div>
      {renombrando
        ? <NombreEnLinea className="kz-card__input" valor={nombre} etiqueta="Nombre de la actividad" onGuardar={v => { if (onRenombrar) onRenombrar(v) }} onCancelar={() => { if (onCancelarRenombrar) onCancelarRenombrar() }} />
        : <div className={cx('kz-card__name', renombrable && 'kz-card__name--editable')} data-kz-nombre={renombrable ? '' : undefined} title={renombrable ? 'Clic para corregir el nombre' : undefined}>{nombre}</div>}
      {!compacto && <div className="kz-card__meta">{responsable ? responsable : <ValorCampo valor="desconocido" />}</div>}
      {!compacto && entregable && <div className="kz-card__out">↳ {entregable}</div>}
    </div>
  )
}
