/* La «fotografía» de una versión (§6.4): lo que ve quien aprueba en /aprobar/[token].

   Al enviar a revisión, el servidor congela con `armarFotografia` lo que la página necesita en
   `aprobacion_solicitudes.fotografia` (jsonb). Al pintar la página, `contenidoPublico` calcula el
   relato y el SIPOC con el narrador y devuelve solo datos para pintar (párrafos de fragmentos), no
   HTML. Es lo que pintaba `reference/captura/prototipo/src/fotografia.js`, traducido a datos, con
   el mismo contenido y el mismo orden de secciones. Cambios frente al prototipo, y solo estos:
   · Sin «Tu respuesta», sin personas ni hashes y sin el código de respuesta KZR1: son de la página
     y de la base (§6.3), no de la fotografía.
   · El SVG del diagrama no va aquí: llega saneado en `aprobacion_solicitudes.diagrama_svg`.
   · La meta de la cabecera («enviado por … el …») y el pie («Fotografía de … tomada el …») salen
     de la fila de la solicitud (`remitente_nombre`, `enviada_at`), no de la fotografía.
   · Las remisiones a un anexo apuntan a `ANCLA_FORMATOS`, el id de la sección «Formatos». En el
     prototipo apuntaban a `#kz_anexos`, que la fotografía no tenía (el enlace no llevaba a nada).
   · Nunca viajan contactos, correos, códigos, `verif`, sesiones, preguntas ni notas. Tampoco la
     `evidencia` de las actividades (cita textual de las notas de una sesión) ni el archivo o el
     enlace de los formatos («Los archivos de los formatos no van en esta fotografía»).

   La fotografía se lee de la base y puede ser vieja o parcial: todo pasa por `leerFotografia`, que
   copia campo a campo solo lo conocido (lista blanca) y completa lo ausente con valores vacíos. */

import { formatosDelModelo, tieneValor, TIPOS_EVENTO } from './modelo'
import { narrarProceso } from './narrador'
import type { Parrafo, ProcesoNarrable, Sipoc } from './narrador'
import { anexosDe } from './anexos'
import { etiquetaVersion } from './aprobacion'
import type {
  Actividad, Ciclo, Decision, Evento, Fase, Numero, ProcesoDoc, Referencia, Salida, TipoEvento, Version, VersionId,
} from './tipos'

/* ---------- la fotografía, tal como se guarda ---------- */

/** Formato de una actividad, sin archivo ni enlace. */
export interface FormatoFoto { id: string; nombre: string; codigo: string | null; version: string | null }
/** Actividad sin `evidencia` y con sus formatos sin archivo. */
export type ActividadFoto = Omit<Actividad, 'formatos' | 'evidencia'> & { formatos: FormatoFoto[] }
/** La versión enviada: sin diagrama (el SVG va aparte), estado, aprobación ni historial. */
export interface VersionFoto {
  id: VersionId; numero: number; fases: Fase[]; sinFase: string[]
  actividades: Record<string, ActividadFoto>; decisiones: Decision[]
}
/** Un formato de la versión (de `formatosDelModelo`), con las claves de las actividades que lo usan. */
export interface FormatoFotografia { nombre: string; codigo: string | null; version: string | null; actividades: string[] }
/** Lo que se congela al enviar (§6.4). JSON puro. */
export interface Fotografia {
  nombre: string; codigoDoc: string | null; objetivo: string; alcance: string; exclusiones: string
  inicio: ProcesoDoc['inicio']; disparador: string; resultados: string[]; cliente: string; clienteExterno: boolean
  dueno: string; departamentos: string[]; proveedores: string[]; referencias: Referencia[]
  version: VersionFoto
  formatos: FormatoFotografia[]
}

/* ---------- lectura defensiva (lista blanca) ---------- */

type Obj = Record<string, unknown>
const obj = (v: unknown): Obj => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const esObj = (v: unknown): boolean => v !== null && typeof v === 'object' && !Array.isArray(v)
const arreglo = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const objetos = (v: unknown): Obj[] => arreglo(v).filter(esObj).map(obj)
const cadena = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d)
const texto = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const cadenas = (v: unknown): string[] => arreglo(v).filter((x): x is string => typeof x === 'string')
const booleano = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d)
const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numero = (v: unknown): Numero => (finito(v) ? v : v === 'desconocido' || v === 'na' ? v : null)
function una<T extends string>(v: unknown, opciones: readonly T[], d: T): T {
  return opciones.find(o => o === v) ?? d
}

const TIPOS_INICIO = ['ninguno', 'mensaje', 'tiempo', 'condicion'] as const
const TIPOS_REFERENCIA = ['interna', 'externa', 'ley', 'otra'] as const
const EJECUCIONES = ['persona', 'sistema', 'automatizacion'] as const
const MOMENTOS = ['antes', 'durante', 'despues'] as const
const TIPOS_CICLO = ['', 'repite', 'porCada'] as const
const TIPOS_EVENTO_IDS = Object.keys(TIPOS_EVENTO) as TipoEvento[]

const leerReferencia = (o: Obj): Referencia => ({
  id: cadena(o.id), codigo: texto(o.codigo), nombre: cadena(o.nombre), tipo: una(o.tipo, TIPOS_REFERENCIA, 'otra'), enlace: texto(o.enlace),
})

const leerFormato = (o: Obj): FormatoFoto => ({ id: cadena(o.id), nombre: cadena(o.nombre), codigo: texto(o.codigo), version: texto(o.version) })

function leerEvento(o: Obj): Evento | null {
  const tipo = TIPOS_EVENTO_IDS.find(t => t === o.tipo)
  if (!tipo) return null
  return {
    id: cadena(o.id), tipo, momento: una(o.momento, MOMENTOS, TIPOS_EVENTO[tipo].momentos[0]), texto: texto(o.texto),
    n: finito(o.n) ? o.n : null, unidad: cadena(o.unidad, tipo === 'limite' ? 'días' : 'h'), quien: texto(o.quien),
    externo: booleano(o.externo, false), destino: texto(o.destino), interrumpe: booleano(o.interrumpe, true),
  }
}

function leerCiclo(v: unknown): Ciclo | null {
  if (!esObj(v)) return null
  const o = obj(v)
  const c: Ciclo = { tipo: una(o.tipo, TIPOS_CICLO, ''), condicion: texto(o.condicion) }
  if (typeof o.paralelo === 'boolean') c.paralelo = o.paralelo
  return c
}

const leerActividad = (clave: string, a: Obj): ActividadFoto => ({
  clave: cadena(a.clave, clave), nombre: cadena(a.nombre), descripcion: texto(a.descripcion), responsable: texto(a.responsable),
  departamento: texto(a.departamento), apoyo: texto(a.apoyo), ejecucion: una(a.ejecucion, EJECUCIONES, 'persona'),
  entradas: texto(a.entradas), entregable: texto(a.entregable), receptor: texto(a.receptor),
  receptorExterno: booleano(a.receptorExterno, false), criterio: texto(a.criterio), tProceso: numero(a.tProceso),
  tEspera: numero(a.tEspera), unidad: cadena(a.unidad, 'h'), frecuencia: texto(a.frecuencia), herramientas: texto(a.herramientas),
  documentos: texto(a.documentos), reglas: texto(a.reglas), problemas: texto(a.problemas),
  formatos: objetos(a.formatos).map(leerFormato),
  eventos: objetos(a.eventos).map(leerEvento).filter((e): e is Evento => e !== null),
  ciclo: leerCiclo(a.ciclo), relato: texto(a.relato), fuente: texto(a.fuente), estado: cadena(a.estado, 'confirmado'),
  origenClave: texto(a.origenClave),
})

const leerSalida = (o: Obj): Salida => ({
  condicion: cadena(o.condicion), destino: texto(o.destino), porDefecto: booleano(o.porDefecto, false), clase: texto(o.clase),
})

const leerDecision = (o: Obj): Decision => ({
  clave: cadena(o.clave), pregunta: cadena(o.pregunta), origen: texto(o.origen), decide: texto(o.decide),
  tipo: cadena(o.tipo, 'exclusiva'), salidas: objetos(o.salidas).map(leerSalida), estado: cadena(o.estado, 'confirmado'),
  contexto: { faseOrigen: texto(obj(o.contexto).faseOrigen) }, aceptados: cadenas(o.aceptados),
})

function leerVersion(v: unknown): VersionFoto {
  const o = obj(v)
  const actividades: Record<string, ActividadFoto> = {}
  Object.entries(obj(o.actividades)).forEach(([k, a]) => { if (esObj(a)) actividades[k] = leerActividad(k, obj(a)) })
  // Solo claves que existen: el narrador lee `m.actividades[k]` de cada clave de una fase.
  const existentes = (xs: unknown) => cadenas(xs).filter(k => Object.prototype.hasOwnProperty.call(actividades, k))
  const fases: Fase[] = objetos(o.fases).map(f => ({
    id: cadena(f.id), nombre: cadena(f.nombre), objetivo: texto(f.objetivo), entrada: texto(f.entrada),
    entregables: cadenas(f.entregables), salida: texto(f.salida), actividades: existentes(f.actividades),
  }))
  return {
    id: una(o.id, ['asis', 'tobe'] as const, 'asis'), numero: finito(o.numero) ? o.numero : 0, fases,
    sinFase: existentes(o.sinFase), actividades, decisiones: objetos(o.decisiones).map(leerDecision),
  }
}

/** Lee una fotografía guardada (vieja, parcial o de otro tipo) y devuelve una completa, sin campos
 *  desconocidos. Con una fotografía completa devuelve una copia igual. */
export function leerFotografia(x: unknown): Fotografia {
  const o = obj(x)
  const inicio = obj(o.inicio)
  return {
    nombre: cadena(o.nombre), codigoDoc: texto(o.codigoDoc), objetivo: cadena(o.objetivo), alcance: cadena(o.alcance),
    exclusiones: cadena(o.exclusiones), inicio: { tipo: una(inicio.tipo, TIPOS_INICIO, 'ninguno'), detalle: texto(inicio.detalle) },
    disparador: cadena(o.disparador), resultados: cadenas(o.resultados), cliente: cadena(o.cliente),
    clienteExterno: booleano(o.clienteExterno, false), dueno: cadena(o.dueno), departamentos: cadenas(o.departamentos),
    proveedores: cadenas(o.proveedores), referencias: objetos(o.referencias).map(leerReferencia),
    version: leerVersion(o.version),
    formatos: objetos(o.formatos).map(f => ({ nombre: cadena(f.nombre), codigo: texto(f.codigo), version: texto(f.version), actividades: cadenas(f.actividades) })),
  }
}

/* ---------- armar (al enviar a revisión) ---------- */

/** La fotografía de la versión `version` (número `numero`) del documento. Lanza si esa versión no existe. */
export function armarFotografia(doc: ProcesoDoc, version: VersionId, numero: number): Fotografia {
  const m = doc.versiones[version]
  if (!m) throw new Error('El proceso no tiene ' + etiquetaVersion(version, numero))
  return leerFotografia({
    nombre: doc.nombre, codigoDoc: doc.codigoDoc, objetivo: doc.objetivo, alcance: doc.alcance, exclusiones: doc.exclusiones,
    inicio: doc.inicio, disparador: doc.disparador, resultados: doc.resultados, cliente: doc.cliente,
    clienteExterno: doc.clienteExterno, dueno: doc.dueno, departamentos: doc.departamentos, proveedores: doc.proveedores,
    referencias: doc.referencias,
    version: { id: version, numero, fases: m.fases, sinFase: m.sinFase, actividades: m.actividades, decisiones: m.decisiones },
    formatos: formatosDelModelo(m).map(f => ({ nombre: f.nombre, codigo: f.codigo, version: f.version, actividades: f.actividades })),
  })
}

/* ---------- lo que se pinta (al abrir /aprobar/[token]) ---------- */

/** Id de la sección «Formatos»: el índice y las remisiones «(anexo n)» del relato apuntan aquí. */
export const ANCLA_FORMATOS = 'formatos'
/** Última frase de «Cómo leerlo» en la fotografía (fotografia.js; en el Word remite a los anexos). */
const TEXTO_FICHA = 'Cada paso lleva el número que tiene en el diagrama.'

/** Cabecera: `codigoDoc · etiqueta · enviado por … el …` (la última parte, de la solicitud), el
 *  nombre como título y el objetivo debajo si lo hay. Vacío ('') = no se muestra. */
export interface CabeceraPublica { nombre: string; codigoDoc: string; etiqueta: string; objetivo: string }
/** Un paso: `<article id={ancla}>` con «numero. nombre codigo» y sus párrafos. Los párrafos `rama`
 *  seguidos van juntos en una lista; `importante` lleva «Importante:», `atencion` «Atención:» y
 *  `falta` va como nota. */
export interface PasoPublico { numero: number; codigo: string; nombre: string; ancla: string; parrafos: Parrafo[] }
/** Una fase: «Fase indice: nombre», su introducción y sus pasos. */
export interface FasePublica { indice: number; nombre: string; intro: Parrafo[]; pasos: PasoPublico[] }
/** Un anexo: «Anexo n · codigo · nombre (vversion) · se usa en ACT-01, ACT-02». */
export interface FormatoPublico { n: number; codigo: string | null; nombre: string; version: string | null; usos: string[] }

/** El contenido de la fotografía, sección por sección y en el orden de fotografia.js:
 *  cabecera → (índice) → «En pocas palabras» (`resumen`) y «Alcance» (`alcance`, si hay) → «SIPOC»
 *  → («Diagrama»: el SVG de la solicitud) → «El proceso paso a paso» (`comoLeer` y `fases`) →
 *  «Formatos» (si hay). El índice no lleva datos: son los títulos de las secciones, con
 *  «Formatos» solo si `formatos` no está vacío. */
export interface ContenidoPublico {
  cabecera: CabeceraPublica
  resumen: Parrafo[]
  alcance: Parrafo[]
  sipoc: Sipoc
  comoLeer: Parrafo[]
  fases: FasePublica[]
  formatos: FormatoPublico[]
}

/** Calcula, en el servidor, lo que la página pinta de una fotografía guardada. Solo datos: ni HTML,
 *  ni el flujo del narrador, ni claves internas. No lanza con una fotografía vieja o parcial. */
export function contenidoPublico(foto: Fotografia): ContenidoPublico {
  const f = leerFotografia(foto)
  const v = f.version
  const proc: ProcesoNarrable = {
    nombre: f.nombre, disparador: f.disparador, inicio: f.inicio, resultados: f.resultados, alcance: f.alcance,
    exclusiones: f.exclusiones, departamentos: f.departamentos, cliente: f.cliente, clienteExterno: f.clienteExterno,
    proveedores: f.proveedores,
  }
  const actividades: Record<string, Actividad> = {}
  Object.entries(v.actividades).forEach(([k, a]) => {
    actividades[k] = { ...a, evidencia: null, formatos: a.formatos.map(x => ({ ...x, archivo: null, enlace: null })) }
  })
  const m: Version = { fases: v.fases, sinFase: v.sinFase, actividades, decisiones: v.decisiones, diagrama: {} }
  const anexos = anexosDe(m)
  const relato = narrarProceso(proc, m, { anexos, anclaAnexos: ANCLA_FORMATOS, textoFicha: TEXTO_FICHA })
  return {
    cabecera: {
      nombre: f.nombre || 'Proceso', codigoDoc: tieneValor(f.codigoDoc) ? String(f.codigoDoc) : '',
      etiqueta: etiquetaVersion(v.id, v.numero), objetivo: tieneValor(f.objetivo) ? f.objetivo : '',
    },
    resumen: relato.resumen,
    alcance: relato.alcance,
    sipoc: relato.sipoc,
    comoLeer: relato.comoLeer,
    fases: relato.fases.map(x => ({
      indice: x.indice, nombre: x.nombre, intro: x.intro,
      pasos: x.pasos.map(p => ({ numero: p.numero, codigo: p.codigo, nombre: p.nombre, ancla: p.ancla, parrafos: p.parrafos })),
    })),
    formatos: anexos.map(x => ({ n: x.n, codigo: x.codigo, nombre: x.nombre, version: x.version, usos: x.usos })),
  }
}
