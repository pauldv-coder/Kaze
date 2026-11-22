/* Sistema de diseño de Kaze (módulo de captura de procesos).
   Este barrel NO lleva 'use client': solo reexporta. Los componentes con estado
   (PanelAprobacion, SelectorVersion, TableroFases, y ColumnaFase/TarjetaActividad, que pintan el
   nombre editable) declaran su propia frontera cliente; el resto son marcado puro o
   solo reciben callbacks, y funcionan en cualquiera de los dos lados.
   La hoja de estilos se importa aquí, una sola vez. */
import './kaze.css'

export { Boton, type BotonProps } from './boton'
export { BotonIcono, type BotonIconoProps } from './boton-icono'
export { CabeceraPagina, type CabeceraPaginaProps } from './cabecera-pagina'
export { CampoTexto, type CampoTextoProps } from './campo-texto'
export { ColumnaFase, type ColumnaFaseProps } from './columna-fase'
export { ElementoBPMN, type ElementoBPMNProps } from './elemento-bpmn'
export { EstadoConfirmacion, EstadoProceso, type EstadoConfirmacionProps, type EstadoProcesoProps } from './estado'
export { EtiquetaVersion, type EtiquetaVersionProps } from './etiqueta-version'
export { IconoBPMN, type IconoBPMNProps, type NombreIconoBPMN } from './icono-bpmn'
export { IndicadorGuardado, type IndicadorGuardadoProps } from './indicador-guardado'
export { PanelAprobacion, type PanelAprobacionProps, type PersonaAprobacion, type EtapaAprobacion } from './panel-aprobacion'
export { PanelDetalle, type PanelDetalleProps } from './panel-detalle'
export { SelectorVersion, type SelectorVersionProps, type VersionSelector } from './selector-version'
export { TablaActividades, type TablaActividadesProps, type Actividad } from './tabla-actividades'
export { TableroFases, type TableroFasesProps, type FaseTablero, type ActividadTablero, type PasoSecuencia } from './tablero-fases'
export { TarjetaActividad, type TarjetaActividadProps } from './tarjeta-actividad'
export { TarjetaDecision, type TarjetaDecisionProps, type Decision, type SalidaDecision } from './tarjeta-decision'
export { ValorCampo, type ValorCampoProps } from './valor-campo'
