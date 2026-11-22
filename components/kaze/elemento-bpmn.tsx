import { Fragment } from 'react'
import type * as React from 'react'
import { ICONOS_BPMN } from '@/lib/captura/iconos'
import { NOMBRES_ICONO, primitivas, type NombreIconoBPMN } from './icono-bpmn'

export interface ElementoBPMNProps {
  tipo?: 'tarea' | 'subproceso' | 'inicio' | 'intermedio' | 'fin' | 'exclusiva' | 'inclusiva' | 'paralela' | 'datos' | 'secuencia' | 'mensaje' | 'sugerida' | 'grupo' | 'carril'
  estado?: 'normal' | 'seleccionado' | 'sugerido'
  etiqueta?: string
  /** Encaja el elemento en un cuadro de este lado (uso como icono). */
  tamano?: number
  /** Multiplica las medidas de bpmn-js conservando las proporciones entre elementos. Por defecto 1. */
  escala?: number
  /** Solo tareas: quién la ejecuta. Ícono arriba a la derecha (persona, engranaje o robot). */
  ejecutor?: 'persona' | 'sistema' | 'automatizacion'
  /** Solo tareas: tiene formatos adjuntos. Hoja a la izquierda del ícono del ejecutor. */
  adjunto?: boolean
  /** Solo tareas: marca de ciclo abajo al centro (se repite, por cada a la vez, por cada uno tras otro). */
  ciclo?: 'repite' | 'porCada' | 'porCadaSecuencial'
  /** Solo eventos: el símbolo de adentro (temporizador, mensaje recibido, aviso enviado, condición, error). */
  marcador?: 'tiempo' | 'mensaje' | 'aviso' | 'condicion' | 'error'
}

export function ElementoBPMN({ tipo = 'tarea', estado = 'normal', etiqueta, tamano, escala = 1, ejecutor, adjunto, ciclo, marcador }: ElementoBPMNProps): React.ReactElement {
  const sel = estado === 'seleccionado', sug = estado === 'sugerido'
  const stroke = sel ? 'var(--color-bpmn-seleccion)' : sug ? 'var(--color-bpmn-sugerido)' : 'var(--color-bpmn-trazo)'
  const dash = sug ? '6 4' : undefined
  const fill = 'var(--color-bpmn-relleno)'
  const sw = 2
  let w = 100, h = 80
  let body: React.ReactNode
  if (tipo === 'tarea' || tipo === 'subproceso') {
    body = (
      <Fragment>
        <rect x="1" y="1" width="98" height="78" rx="10" fill={fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} />
        {etiqueta && <text x="50" y={tipo === 'subproceso' ? 38 : 44} textAnchor="middle" className="kz-bpmn__txt">{etiqueta}</text>}
        {tipo === 'subproceso' && <Fragment><rect x="43" y="62" width="14" height="14" fill={fill} stroke={stroke} strokeWidth="1.5" /><path d="M50 65v8M46 69h8" stroke={stroke} strokeWidth="1.5" /></Fragment>}
        {tipo === 'tarea' && ejecutor && ICONOS_BPMN[ejecutor] && <g transform="translate(79 6) scale(0.875)">{primitivas(ejecutor, stroke, fill)}</g>}
        {tipo === 'tarea' && adjunto && <g transform={'translate(' + (ejecutor ? 63 : 79) + ' 6) scale(0.875)'}>{primitivas('hoja', stroke, fill)}</g>}
        {tipo === 'tarea' && ciclo && ICONOS_BPMN[ciclo] && <g transform="translate(43 62) scale(0.875)">{primitivas(ciclo, stroke, fill)}</g>}
      </Fragment>
    )
  } else if (tipo === 'inicio' || tipo === 'fin' || tipo === 'intermedio') {
    w = h = 36
    body = (
      <Fragment>
        <circle cx="18" cy="18" r={tipo === 'fin' ? 15.5 : 16.5} fill={fill} stroke={stroke} strokeWidth={tipo === 'fin' ? 4 : sw} strokeDasharray={dash} />
        {tipo === 'intermedio' && <circle cx="18" cy="18" r="12.5" fill="none" stroke={stroke} strokeWidth="1.5" />}
        {marcador && ICONOS_BPMN[marcador] && <g transform="translate(9 9) scale(1.125)">{primitivas(marcador, stroke, fill)}</g>}
      </Fragment>
    )
  } else if (tipo === 'exclusiva' || tipo === 'inclusiva' || tipo === 'paralela') {
    w = h = 50
    const mark = tipo === 'exclusiva'
      ? <path d="M18 18l14 14M32 18L18 32" stroke={stroke} strokeWidth="4" strokeLinecap="round" />
      : tipo === 'paralela'
        ? <path d="M25 14v22M14 25h22" stroke={stroke} strokeWidth="4" strokeLinecap="round" />
        : <circle cx="25" cy="25" r="9" fill="none" stroke={stroke} strokeWidth="3" />
    body = <Fragment><path d="M25 1L49 25L25 49L1 25Z" fill={fill} stroke={stroke} strokeWidth={sw} strokeDasharray={dash} strokeLinejoin="round" />{mark}</Fragment>
  } else if (tipo === 'datos') {
    w = 36; h = 50
    body = <Fragment><path d="M1 1H25L35 11V49H1Z" fill={fill} stroke="var(--color-bpmn-mensaje)" strokeWidth={sw} strokeLinejoin="round" /><path d="M25 1V11H35" fill="none" stroke="var(--color-bpmn-mensaje)" strokeWidth={sw} /></Fragment>
  } else if (tipo === 'secuencia' || tipo === 'mensaje' || tipo === 'sugerida') {
    w = 100; h = 20
    const c = tipo === 'mensaje' ? 'var(--color-bpmn-mensaje)' : tipo === 'sugerida' ? 'var(--color-bpmn-sugerido)' : stroke
    body = (
      <Fragment>
        {tipo === 'mensaje' && <circle cx="6" cy="10" r="4" fill={fill} stroke={c} strokeWidth="1.5" />}
        <path d={tipo === 'mensaje' ? 'M10 10H88' : 'M2 10H88'} stroke={c} strokeWidth={sw} strokeDasharray={tipo === 'mensaje' ? '8 5' : tipo === 'sugerida' ? '6 4' : undefined} />
        <path d="M86 4L98 10L86 16Z" fill={tipo === 'mensaje' ? fill : c} stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
      </Fragment>
    )
  } else if (tipo === 'grupo') {
    w = 100; h = 60
    body = <rect x="1.5" y="1.5" width="97" height="57" rx="8" fill="none" stroke="var(--color-bpmn-grupo)" strokeWidth="1.5" strokeDasharray="10 4 2 4" />
  } else if (tipo === 'carril') {
    w = 140; h = 60
    body = <Fragment><rect x="1" y="1" width="138" height="58" fill={fill} stroke={stroke} strokeWidth="1.5" /><rect x="1" y="1" width="24" height="58" fill="var(--color-bpmn-carril)" stroke={stroke} strokeWidth="1.5" /></Fragment>
  }
  const scale = tamano ? tamano / Math.max(w, h) : escala
  return (
    <svg className="kz-bpmn" viewBox={'0 0 ' + w + ' ' + h} width={w * scale} height={h * scale} role="img"
      aria-label={tipo + (ejecutor ? ', ' + NOMBRES_ICONO[ejecutor as NombreIconoBPMN] : '') + (adjunto ? ', con formatos' : '') + (marcador ? ', ' + NOMBRES_ICONO[marcador as NombreIconoBPMN] : '') + (sug ? ' (sugerido)' : sel ? ' (seleccionado)' : '')}>
      {body}
    </svg>
  )
}
