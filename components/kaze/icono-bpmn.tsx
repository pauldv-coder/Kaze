import { createElement } from 'react'
import type * as React from 'react'
import { ICONOS_BPMN } from '@/lib/captura/iconos'
import { cx } from './cx'

export type NombreIconoBPMN = 'persona' | 'sistema' | 'automatizacion' | 'hoja' | 'tiempo' | 'mensaje' | 'aviso' | 'condicion' | 'error' | 'decision' | 'repite' | 'porCada' | 'porCadaSecuencial' | 'hito' | 'deshacer' | 'historial' | 'abajo' | 'copiar' | 'descargar'

export const NOMBRES_ICONO: Record<NombreIconoBPMN, string> = { persona: 'Persona', sistema: 'Sistema', automatizacion: 'IA o automatización', hoja: 'Tiene formatos', tiempo: 'Tiempo', mensaje: 'Mensaje', aviso: 'Aviso', condicion: 'Condición', error: 'Error', decision: 'Decisión', repite: 'Se repite', porCada: 'Por cada, a la vez', porCadaSecuencial: 'Por cada, uno tras otro', hito: 'Hito', deshacer: 'Deshacer', historial: 'Historial', abajo: 'Abrir', copiar: 'Copiar', descargar: 'Descargar' }

/** Las primitivas SVG de un ícono (la geometría vive en `@/lib/captura/iconos`). Módulo interno: no se reexporta. */
export function primitivas(nombre: string, color: string, claro: string): React.ReactElement[] {
  return (ICONOS_BPMN[nombre] || []).map((p, i) => createElement(p.t, {
    key: i, ...p.a,
    fill: p.relleno ? color : 'none', stroke: p.claro ? claro : color, strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
  }))
}

export interface IconoBPMNProps {
  nombre: NombreIconoBPMN
  /** Lado en px. Por defecto 16. */
  tamano?: number
  /** Nombre accesible. true usa el nombre en español del ícono; sin título el ícono es decorativo (aria-hidden) y debe ir con texto. */
  titulo?: string | true
  className?: string
}

/* Un ícono suelto (listas, botones, fichas). Hereda el color del texto. */
export function IconoBPMN({ nombre, tamano = 16, titulo, className }: IconoBPMNProps): React.ReactElement | null {
  if (!ICONOS_BPMN[nombre]) return null
  return (
    <svg className={cx('kz-icono', className)} viewBox="0 0 16 16" width={tamano} height={tamano} focusable="false"
      role={titulo ? 'img' : undefined} aria-hidden={titulo ? undefined : 'true'} aria-label={titulo === true ? NOMBRES_ICONO[nombre] : titulo || undefined}>
      {primitivas(nombre, 'currentColor', 'var(--color-blanco)')}
    </svg>
  )
}
