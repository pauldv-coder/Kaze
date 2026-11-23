/* Lectores de JSON sin tipar: lo que se lee de la base (jsonb) puede ser viejo, parcial o de otro
   tipo. Los comparten `leerFotografia` (fotografia.ts, lista blanca) y `leerDocumento`
   (documento.ts, conserva lo desconocido). Ninguno lanza. */

import { TIPOS_EVENTO } from './modelo'
import type { Ciclo, Contacto, Evento, Numero, ProcesoDoc, Referencia, TipoEvento } from './tipos'

export type Obj = Record<string, unknown>

/** Un objeto JSON (no null, no array). */
export const esObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v)
/** El objeto, o uno vacío si `v` no lo es. */
export const obj = (v: unknown): Obj => (esObj(v) ? v : {})
export const arreglo = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
/** Solo los elementos que son objetos. */
export const objetos = (v: unknown): Obj[] => arreglo(v).filter(esObj)
export const esCadena = (v: unknown): v is string => typeof v === 'string'
/** `Texto` de tipos.ts: cadena o null. */
export const esTexto = (v: unknown): v is string | null => v === null || typeof v === 'string'
export const esBooleano = (v: unknown): v is boolean => typeof v === 'boolean'
/** JSON no trae NaN ni Infinity, pero un valor armado en el código sí podría. */
export const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
/** `Numero` de tipos.ts: 0 es una respuesta; «?» y N/A van como texto. */
export const esNumero = (v: unknown): v is Numero => v === null || finito(v) || v === 'desconocido' || v === 'na'
export const cadena = (v: unknown, d = ''): string => (esCadena(v) ? v : d)
export const texto = (v: unknown): string | null => (esCadena(v) ? v : null)
export const cadenas = (v: unknown): string[] => arreglo(v).filter(esCadena)
export const booleano = (v: unknown, d: boolean): boolean => (esBooleano(v) ? v : d)
export const numero = (v: unknown): Numero => (esNumero(v) ? v : null)
/** ¿`v` es una de `opciones`? */
export const esUna = <T extends string>(opciones: readonly T[]) => (v: unknown): v is T => opciones.some(o => o === v)
export function una<T extends string>(v: unknown, opciones: readonly T[], d: T): T {
  return opciones.find(o => o === v) ?? d
}

/* Los valores cerrados de tipos.ts. */
export const TIPOS_INICIO: readonly ProcesoDoc['inicio']['tipo'][] = ['ninguno', 'mensaje', 'tiempo', 'condicion']
export const TIPOS_REFERENCIA: readonly Referencia['tipo'][] = ['interna', 'externa', 'ley', 'otra']
export const PAPELES: readonly Contacto['papel'][] = ['', 'elabora', 'vobo', 'aprueba', 'informado']
export const EJECUCIONES = ['persona', 'sistema', 'automatizacion'] as const
export const MOMENTOS: readonly Evento['momento'][] = ['antes', 'durante', 'despues']
export const TIPOS_CICLO: readonly Ciclo['tipo'][] = ['', 'repite', 'porCada']
export const TIPOS_EVENTO_IDS = Object.keys(TIPOS_EVENTO) as TipoEvento[]
/** Los tipos de tarea especiales que el lienzo puede fijar en una actividad (`tareaBpmn`); son las
 *  claves de ESPECIALES en bpmn/generar.ts (un test lo comprueba). */
export const TAREAS_ESPECIALES = ['bpmn:ManualTask', 'bpmn:SendTask', 'bpmn:ReceiveTask', 'bpmn:BusinessRuleTask'] as const
