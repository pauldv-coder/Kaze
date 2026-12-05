'use client'

/* La cabecera de VistaProceso (reference/captura/prototipo/src/app.jsx:331-354): migas, estado arriba a
   la derecha, guardado, Deshacer e Historial, selector de versión, el CTA y las pestañas.
   Va fuera del contenido `inert`: mientras el envío a revisión viaja (`ocupado`), lo que no puede hacerse entonces
   (exportar, deshacer, el historial, que vuelve a otra copia) queda apagado con su motivo (revisión de la 7.1, A-M2).
   Volver, las pestañas y la versión siguen vivos: no tocan la copia ni la cola. */
import { useId, type ReactNode } from 'react'
import { BotonIcono, CabeceraPagina, EstadoProceso, IndicadorGuardado, SelectorVersion, type VersionSelector } from '@/components/kaze'
import type { EstadoVersion, VersionId } from '@/lib/captura/tipos'
import type { PropsIndicador, Pestana } from '@/lib/captura/editor'
import { apagadoPorTope, BotonTope, NotaTope, Pestanas } from './ui'

export interface CabeceraProps {
  nombre: string
  objetivo: string
  estado: EstadoVersion
  guardado: PropsIndicador
  onVolver: () => void
  /** null: no hay nada que deshacer (el botón queda deshabilitado). */
  onDeshacer: (() => void) | null
  onHistorial: () => void
  /** El panel abierto, o null. */
  historial: ReactNode
  versiones: VersionSelector[]
  version: VersionId
  onCambiarVersion: (v: VersionId) => void
  onCrearTobe?: () => void
  tab: Pestana
  onCambiarTab: (t: Pestana) => void
  nFases: number
  nActividades: number
  alertaActividades: boolean
  alertaDiagrama: boolean
  /** Abre «Exportar documento» (Task 6.3). */
  onExportar: () => void
  /** El trabajo en curso que no deja exportar, deshacer ni abrir el historial (enviar a revisión), o null. */
  ocupado?: string | null
}

export function Cabecera(p: CabeceraProps) {
  const idOcupado = useId()
  const ocupado = p.ocupado || null
  return (
    <CabeceraPagina
      migas={<><button type="button" className="miga" onClick={p.onVolver}>Captura de procesos</button><span>/</span><b className="miga-act">{p.nombre}</b></>}
      estado={<EstadoProceso estado={p.estado} destacado />}
      titulo={p.nombre} subtitulo={p.objetivo || 'Sin objetivo aún: complétalo en el Resumen.'}
      acciones={<>
        <div className="cab-herr">
          <IndicadorGuardado {...p.guardado} />
          {/* Sin nada que deshacer se apaga con `aria-disabled` (fix round 1): al deshacer lo último, el botón con el foco no
              lo suelta. El clic no hace nada. (No hay «Rehacer» en la cabecera: va por Ctrl+Y.) */}
          <BotonIcono icono="deshacer" etiqueta="Deshacer" atajo="Ctrl+Z" aria-disabled={!p.onDeshacer || !!ocupado || undefined}
            aria-describedby={ocupado ? idOcupado : undefined} onClick={() => { if (!ocupado) p.onDeshacer?.() }} />
          <div className="guardado-wrap"><BotonIcono icono="historial" etiqueta="Historial" aria-expanded={!!p.historial} {...apagadoPorTope(ocupado, idOcupado)}
            onClick={() => { if (!ocupado) p.onHistorial() }} />{p.historial}</div>
          <NotaTope id={idOcupado} motivo={ocupado} />
        </div>
        <SelectorVersion versiones={p.versiones} actual={p.version}
          onCambiar={v => { if (v === 'asis' || v === 'tobe') p.onCambiarVersion(v) }}
          onCrear={p.onCrearTobe} />
        <BotonTope variante="acento" className="cab-cta" tope={ocupado} onClick={p.onExportar}>Exportar documento</BotonTope>
      </>}>
      <Pestanas activa={p.tab} onCambiar={t => p.onCambiarTab(t as Pestana)} items={[
        { id: 'resumen', label: 'Resumen' },
        { id: 'fases', label: 'Fases', n: p.nFases },
        { id: 'actividades', label: 'Actividades', n: p.nActividades, alerta: p.alertaActividades },
        { id: 'diagrama', label: 'Diagrama', alerta: p.alertaDiagrama },
        { id: 'aprobacion', label: 'Aprobación' },
      ]} />
    </CabeceraPagina>
  )
}
