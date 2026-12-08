/* El documento de un proceso (§4.3) leído sin confiar en su forma (Task 4.6c, spec §5.3).

   `procesos.documento` es jsonb y lo puede escribir cualquier miembro sin pasar por la acción
   (authenticated tiene UPDATE y la RLS deja escribir): un bug del cliente, una pestaña vieja tras un
   deploy o un PATCH a mano lo dejan con otra forma, y el editor reventaba al pintarlo («No pudimos
   cargar esta pantalla», sin arreglo desde la interfaz). Así que se lee siempre por aquí:

   · Al CARGAR (`obtenerProceso`, el conflicto de `guardarProceso`): lo que falta se completa con el
     valor vacío, lo que tiene otro tipo o se sale de los topes se descarta, y las claves de actividad
     que el modelo no puede usar se quitan de fases y «Sin fase». Un documento malo ya guardado se abre.
   · Al GUARDAR (`documentoParaGuardar`): todo descarte es `estructura`. Lo que solo FALTA se completa
     y no es un error (datos guardados antes de un campo).

   Lista blanca, como `leerFotografia`: cada objeto se arma de nuevo, campo a campo, con los tipos de
   tipos.ts y los extras que el editor sí usa (`tareaBpmn`), validados contra sus valores posibles. Lo
   que el lector no conoce es un descarte y no sale. Conservarlo dejaba entrar lo que otro código lee
   sin validar (`tareaBpmn: "constructor"` hacía lanzar a generarBPMN), anidamientos que colgaban la
   serialización del RSC y tamaños que ya no cabían en el cuerpo de una acción.

   · Nunca lee más allá de lo que conoce (no recorre lo desconocido: un anidamiento de miles de niveles
     no lo toca) y nunca modifica lo que lee: la versión bloqueada se escribe en crudo (§5.4).
   · `__proto__` nunca es una clave válida, en ningún nivel (el decodificador de React la borra de los
     argumentos de una acción: lo cargado y lo que vuelve nunca coincidirían). Tampoco lo es, como clave
     o id, ningún nombre de Object.prototype.
   · Topes (`TOPES`): textos de hasta 50 000 caracteres, ids de hasta 200 y los números del diagrama
     acotados (finito no basta: uno enorme bloqueaba el event loop del servidor al calcular las rutas).

   Es determinista en las versiones (un id que falta sale de la posición, no del azar): la guardia de
   la versión bloqueada compara lo que llega con la versión guardada leída por aquí, y dos lecturas de
   lo mismo tienen que dar lo mismo. Solo el `verif` de un contacto que no lo tiene sale al azar, como
   en `normalizarProceso`, y está en la ficha, que la guardia no mira. */

import { nuevoModelo, nuevoVerif, TIPOS_EVENTO } from './modelo'
import { DESTINO_FIN } from './secuencia'
import {
  esBooleano, esNumero, esObj, esUna, finito,
  EJECUCIONES, MOMENTOS, PAPELES, TAREAS_ESPECIALES, TIPOS_CICLO, TIPOS_EVENTO_IDS, TIPOS_INICIO, TIPOS_REFERENCIA, type Obj,
} from './leer'
import type {
  Actividad, ArchivoFormato, Ciclo, Contacto, Decision, Diagrama, Evento, Fase, Formato, Pregunta, ProcesoDoc,
  Referencia, Salida, Sesion, Version,
} from './tipos'

export interface LecturaDocumento {
  documento: ProcesoDoc
  /** Rutas de lo que se descartó (otro tipo, fuera de tope, clave desconocida) o faltaba en la
   *  estructura de una versión. Vacío = el documento ya tenía la forma de tipos.ts (como mucho le
   *  faltaban campos, que se completaron). */
  descartes: string[]
}
export interface LecturaVersion { version: Version; descartes: string[] }

/** Los topes del documento. Por qué estos números:
 *  - `texto` 50 000 caracteres por campo (unas 15 páginas): cabe de sobra lo que se escribe en una
 *    entrevista (las notas de una sesión), y un solo campo no puede llevar el documento al límite de
 *    4 MB del cuerpo de una acción (next.config.ts), que lo dejaba sin poder guardarse nunca más.
 *  - `id` 200: los ids que escribe Kaze (`a_xxxxxxx`, `Act_a_xxx`, `Flujo_…`) y bpmn-js
 *    (`TextAnnotation_0abc123`) no pasan de 60; van a ids del XML y a llaves de mapas.
 *  - Diagrama: el lienzo (lienzo.js del prototipo) guarda desplazamientos y tamaños en píxeles respecto a
 *    la posición automática. Un proceso de 200 actividades mide unos 40 000 px de ancho: |dx|, |dy| y los
 *    puntos de ruta y de notas hasta 100 000 px; los cambios de tamaño (dw, dh) y el tamaño de una nota,
 *    hasta 10 000 px. Hasta 10 notas (cada una es una forma más en el SVG de envío: Task 7.4b) y hasta 1000
 *    rutas de 2 a 100 puntos (bpmn-js deja pocas decenas). */
// Las rutas: bpmn-js (lienzo.js guarda sus waypoints) traza conectores ortogonales, de pocas decenas de
// puntos; una ruta guardada es ortogonal (cada punto cambia solo la x o solo la y) y de hasta 100 puntos.
// Una diagonal larga obligaba a revisarDiagrama a probar cada tramo contra casi todas las formas.
export const TOPES = {
  texto: 50_000, id: 200, desplazamiento: 1e5, tamano: 1e4, notas: 10, puntosRuta: 100, numContacto: 1_000_000,
  /** Entradas de cada mapa del diagrama (formas, etiquetas, rutas): una por forma, etiqueta o conector que
   *  la persona movió. El diagrama más grande posible dentro de los topes tenía unas 4500 formas; con los de la
   *  Task 7.4b, unas 660. Se deja en 5000: una entrada que no es de una forma del diagrama no dibuja nada. */
  ajustes: 5000,
  /** Rutas guardadas: solo las que la persona retocó a mano (las demás las traza Kaze). */
  rutas: 1000,
  /** Listas dentro de un elemento (entregables de una fase, participantes de una sesión, aceptados de una
   *  decisión): con 1000 elementos de 1000 cada uno, el documento pasaba de decenas de MB. */
  listaInterna: 100,
  /** Cantidades (spec §5.3), puestas por el SVG de envío (§6.5; Task 7.4b; elegidas por el usuario entre los
   *  puntos medidos que caben en su fix round 1): las que suman formas al diagrama (actividades, decisiones y sus salidas, eventos, notas) están
   *  para que el documento con TODO al tope dibuje un SVG de como mucho el 90 % de MAX_SVG con los nombres de
   *  actividad de 70 caracteres (medido: 1,79 MB de 2) y de como mucho MAX_SVG con todos los textos del dibujo
   *  de 70 (1,90 MB); e2e/svg-al-tope.spec.ts. Con los de antes (500 actividades, 500 decisiones de 20
   *  salidas, 2000 eventos, 500 notas) pesaba 22 MB y no se podía enviar. Con la densidad del ejemplo real más
   *  grande (grande.json: 35 actividades, 15 eventos, 4 decisiones) el primero que se alcanza es el de los
   *  eventos de la versión, hacia las 90 actividades; el de decisiones, hacia las 260. Los de una actividad
   *  (10: diez veces el máximo de grande.json) quedan por debajo de los de la versión, así que ese tope muerde
   *  solo. Acotan cuántas formas hay, no cuánto pesan: los textos largos y las rutas guardadas los vigila
   *  MAX_SVG en el cliente. Un documento guardado con topes de antes se abre recortado a estos (los primeros de
   *  cada lista; lo que apuntaba a algo recortado se suelta: `soltarLoRecortado`). Toda lista sin tope propio
   *  (contactos, sesiones, preguntas, referencias, resultados, fases…) lleva el de `lista`. */
  lista: 1000, actividades: 285, decisiones: 30, eventosPorActividad: 10, eventosPorVersion: 40, formatosPorActividad: 50, salidasPorDecision: 4,
} as const

/** Los nombres de Object.prototype (con `__proto__`): ni claves ni ids, en ningún nivel. */
const DE_OBJECT = new Set<string>([...Object.getOwnPropertyNames(Object.prototype), '__proto__'])
const esCadena = (v: unknown): v is string => typeof v === 'string' && v.length <= TOPES.texto
const esTexto = (v: unknown): v is string | null => v === null || esCadena(v)
/** Un id o una llave de mapa: no vacío, corto y que no sea de Object.prototype. */
const esId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v.length <= TOPES.id && !DE_OBJECT.has(v)
/** Una clave de actividad: un id que no sea el destino especial «termina el proceso». */
export const esClaveActividad = (k: unknown): k is string => esId(k) && k !== DESTINO_FIN
/** Lo que apunta a una actividad (destinos, origen, origenClave): null o un id. Que no exista se
 *  tolera: la revisión del diagrama lo marca para corregir. `__fin` vale como destino. */
const esReferencia = (v: unknown): v is string | null => v === null || esId(v)
/** El id de una forma del diagrama, como lo arma generarBPMN (`limpio` de bpmn/generar.ts): para soltar la nota
 *  anclada a una forma que el recorte quitó (`soltarLoRecortado`). */
const forma = (prefijo: string, id: string): string => prefijo + id.replace(/[^A-Za-z0-9_]/g, '_')
/** Los `campo` válidos de una lista tal como viene, sin leerla: los ids de lo que el recorte deja fuera. */
const idsCrudos = (xs: unknown, campo: string): string[] =>
  Array.isArray(xs) ? xs.flatMap(x => { const v = esObj(x) ? x[campo] : undefined; return esId(v) ? [v] : [] }) : []
/** Lo que se anota al soltar una referencia a algo recortado (es consecuencia de un tope). */
const SE_SUELTA = 'fuera de tope (apuntaba a algo recortado: se suelta)'
/** Un predicado de rango numérico lleva la marca `rango`: un número que no lo cumple está «fuera de tope». */
type Rango = ((v: unknown) => v is number) & { rango: true }
const entre = (min: number, max: number): Rango => Object.assign((v: unknown): v is number => finito(v) && v >= min && v <= max, { rango: true as const })
const enteroEntre = (min: number, max: number): Rango =>
  Object.assign((v: unknown): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max, { rango: true as const })
const esVerif = (v: unknown): v is string => typeof v === 'string' && /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/.test(v)

/** Por qué se descarta un valor: si tiene el tipo pero se pasa de un tope (un texto de más de
 *  TOPES.texto caracteres, un número fuera de su rango), lo dice; si no, «otro tipo». */
const motivo = (v: unknown, ok: unknown): string =>
  (typeof v === 'string' && v.length > TOPES.texto) ? 'fuera de tope (más de ' + TOPES.texto + ' caracteres)'
    : (typeof v === 'number' && Number.isFinite(v) && typeof ok === 'function' && 'rango' in ok) ? 'fuera de tope' : 'otro tipo'

/** Anota lo descartado y lee valores con un tipo y un valor por defecto. Nunca modifica lo que lee. */
class Lector {
  readonly descartes: string[] = []
  mal(ruta: string, que = 'otro tipo'): void { this.descartes.push(ruta + ': ' + que) }
  /** Anota cada clave propia de `o` que no está en `conocidas` (lista blanca). */
  soloConocidas(o: Obj, ruta: string, conocidas: readonly string[]): void {
    for (const k of Object.keys(o)) if (!conocidas.includes(k)) this.mal(ruta + '.' + (k.length > 40 ? k.slice(0, 40) + '…' : k), 'clave desconocida')
  }
  /** Ausente → `d`. Con el tipo → tal cual. Otro tipo → `d`, anotado. */
  valor<T>(v: unknown, ruta: string, ok: (x: unknown) => x is T, d: T): T {
    if (v === undefined) return d
    if (ok(v)) return v
    this.mal(ruta, motivo(v, ok))
    return d
  }
  /** Una clave opcional (`?` en tipos.ts): ausente → no está; con otro tipo → no está, anotado. */
  opcional<T>(o: Obj, clave: string, ruta: string, ok: (x: unknown) => x is T, destino: Obj): void {
    const v = o[clave]
    if (v === undefined) return
    if (ok(v)) destino[clave] = v
    else this.mal(ruta + '.' + clave, motivo(v, ok))
  }
  /** Ausente → []. Otra cosa que un array (o más de `max` elementos) → [], anotado. `leer` devuelve
   *  null para descartar un elemento (y lo anota él). */
  lista<T>(v: unknown, ruta: string, leer: (x: unknown, ruta: string, i: number) => T | null, max: number = TOPES.lista): T[] {
    if (v === undefined) return []
    if (!Array.isArray(v)) { this.mal(ruta); return [] }
    // Más de la cuenta: se leen los primeros (al guardar, el descarte ya es estructura).
    const xs = v.length > max ? (this.mal(ruta, 'fuera de tope (más de ' + max + ')'), v.slice(0, max)) : v
    const out: T[] = []
    xs.forEach((x, i) => { const r = leer(x, ruta + '[' + i + ']', i); if (r !== null) out.push(r) })
    return out
  }
  cadenas(v: unknown, ruta: string, max: number = TOPES.lista): string[] {
    return this.lista(v, ruta, (x, r) => { if (esCadena(x)) return x; this.mal(r, motivo(x, null)); return null }, max)
  }
  /** Un objeto del documento con sus claves conocidas: si no lo es, se descarta (null) y se anota. */
  objeto(v: unknown, ruta: string, conocidas: readonly string[]): Obj | null {
    if (!esObj(v)) { this.mal(ruta, v === undefined ? 'falta' : 'no es un objeto'); return null }
    this.soloConocidas(v, ruta, conocidas)
    return v
  }
  /** Un mapa `id → valor`: solo llaves `esId` (nunca `__proto__`), leídas por clave propia, hasta `max`. */
  mapa<T>(v: unknown, ruta: string, leer: (x: unknown, ruta: string) => T | null, max: number = TOPES.ajustes): Record<string, T> | undefined {
    if (v === undefined) return undefined
    if (!esObj(v)) { this.mal(ruta, 'no es un objeto'); return undefined }
    const out: Record<string, T> = {}
    const llaves = Object.keys(v)
    if (llaves.length > max) { this.mal(ruta, 'fuera de tope (más de ' + max + ')'); llaves.length = max }
    for (const k of llaves) {
      const r = ruta + '.' + (k.length > 40 ? k.slice(0, 40) + '…' : k)
      if (!esId(k)) { this.mal(r, 'clave reservada o inválida'); continue }
      const x = leer(v[k], r)
      if (x !== null) out[k] = x
    }
    return out
  }
}

/* ---------- versión ---------- */

const CAMPOS_EVENTO = ['id', 'tipo', 'momento', 'texto', 'n', 'unidad', 'quien', 'externo', 'destino', 'interrumpe'] as const
function leerEvento(L: Lector, x: unknown, ruta: string, i: number): Evento | null {
  const o = L.objeto(x, ruta, CAMPOS_EVENTO)
  if (!o) return null
  const tipo = TIPOS_EVENTO_IDS.find(t => t === o.tipo)
  if (!tipo) { L.mal(ruta + '.tipo', 'tipo de evento desconocido'); return null }
  return {
    id: L.valor(o.id, ruta + '.id', esId, 'e_sin_id_' + i), tipo,
    momento: L.valor(o.momento, ruta + '.momento', esUna(MOMENTOS), TIPOS_EVENTO[tipo].momentos[0]),
    texto: L.valor(o.texto, ruta + '.texto', esTexto, null),
    n: L.valor(o.n, ruta + '.n', (v): v is number | null => v === null || finito(v), null),
    unidad: L.valor(o.unidad, ruta + '.unidad', esCadena, tipo === 'limite' ? 'días' : 'h'),
    quien: L.valor(o.quien, ruta + '.quien', esTexto, null),
    externo: L.valor(o.externo, ruta + '.externo', esBooleano, false),
    destino: L.valor(o.destino, ruta + '.destino', esReferencia, null),
    interrumpe: L.valor(o.interrumpe, ruta + '.interrumpe', esBooleano, true),
  }
}

const CAMPOS_ARCHIVO = ['id', 'path', 'nombre', 'tipo', 'tamano'] as const
function leerArchivo(L: Lector, v: unknown, ruta: string): ArchivoFormato | null {
  if (v === undefined || v === null) return null
  const o = L.objeto(v, ruta, CAMPOS_ARCHIVO)
  if (!o) return null
  return {
    id: L.valor(o.id, ruta + '.id', esCadena, ''), path: L.valor(o.path, ruta + '.path', esCadena, ''),
    nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''), tipo: L.valor(o.tipo, ruta + '.tipo', esCadena, ''),
    tamano: L.valor(o.tamano, ruta + '.tamano', entre(0, Number.MAX_SAFE_INTEGER), 0),
  }
}

const CAMPOS_FORMATO = ['id', 'nombre', 'codigo', 'version', 'archivo', 'enlace'] as const
function leerFormato(L: Lector, x: unknown, ruta: string, i: number): Formato | null {
  const o = L.objeto(x, ruta, CAMPOS_FORMATO)
  if (!o) return null
  return {
    id: L.valor(o.id, ruta + '.id', esId, 'fm_sin_id_' + i), nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''),
    codigo: L.valor(o.codigo, ruta + '.codigo', esTexto, null), version: L.valor(o.version, ruta + '.version', esTexto, null),
    archivo: leerArchivo(L, o.archivo, ruta + '.archivo'), enlace: L.valor(o.enlace, ruta + '.enlace', esTexto, null),
  }
}

function leerCiclo(L: Lector, v: unknown, ruta: string): Ciclo | null {
  if (v === undefined || v === null) return null
  const o = L.objeto(v, ruta, ['tipo', 'condicion', 'paralelo'])
  if (!o) return null
  const c: Ciclo = { tipo: L.valor(o.tipo, ruta + '.tipo', esUna(TIPOS_CICLO), ''), condicion: L.valor(o.condicion, ruta + '.condicion', esTexto, null) }
  L.opcional(o, 'paralelo', ruta, esBooleano, c as unknown as Obj)
  return c
}

/** tipos.ts + `tareaBpmn` (el tipo de tarea especial que elige el lienzo; generarBPMN lo lee). */
const CAMPOS_ACTIVIDAD = ['clave', 'nombre', 'descripcion', 'responsable', 'departamento', 'apoyo', 'ejecucion', 'entradas',
  'entregable', 'receptor', 'receptorExterno', 'criterio', 'tProceso', 'tEspera', 'unidad', 'frecuencia', 'herramientas',
  'documentos', 'reglas', 'problemas', 'formatos', 'eventos', 'ciclo', 'relato', 'fuente', 'evidencia', 'estado', 'origenClave', 'tareaBpmn'] as const
const esTareaBpmn = (v: unknown): v is string | null => v === null || TAREAS_ESPECIALES.some(t => t === v)

function leerActividad(L: Lector, clave: string, o: Obj, ruta: string): Actividad {
  L.soloConocidas(o, ruta, CAMPOS_ACTIVIDAD)
  const t = (c: string) => L.valor(o[c], ruta + '.' + c, esTexto, null)
  // La clave es la del mapa: es por la que la buscan fases, decisiones y el diagrama.
  if (o.clave !== undefined && o.clave !== clave) L.mal(ruta + '.clave', 'no es la clave del mapa')
  const a: Actividad = {
    clave, nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''),
    descripcion: t('descripcion'), responsable: t('responsable'), departamento: t('departamento'), apoyo: t('apoyo'),
    ejecucion: L.valor(o.ejecucion, ruta + '.ejecucion', esUna(EJECUCIONES), 'persona'),
    entradas: t('entradas'), entregable: t('entregable'), receptor: t('receptor'),
    receptorExterno: L.valor(o.receptorExterno, ruta + '.receptorExterno', esBooleano, false), criterio: t('criterio'),
    tProceso: L.valor(o.tProceso, ruta + '.tProceso', esNumero, null), tEspera: L.valor(o.tEspera, ruta + '.tEspera', esNumero, null),
    unidad: L.valor(o.unidad, ruta + '.unidad', esCadena, 'h'), frecuencia: t('frecuencia'), herramientas: t('herramientas'),
    documentos: t('documentos'), reglas: t('reglas'), problemas: t('problemas'),
    formatos: L.lista(o.formatos, ruta + '.formatos', (x, r, i) => leerFormato(L, x, r, i), TOPES.formatosPorActividad),
    eventos: L.lista(o.eventos, ruta + '.eventos', (x, r, i) => leerEvento(L, x, r, i), TOPES.eventosPorActividad),
    ciclo: leerCiclo(L, o.ciclo, ruta + '.ciclo'), relato: t('relato'), fuente: t('fuente'), evidencia: t('evidencia'),
    estado: L.valor(o.estado, ruta + '.estado', esCadena, 'confirmado'),
    origenClave: L.valor(o.origenClave, ruta + '.origenClave', esReferencia, null),
  }
  L.opcional(o, 'tareaBpmn', ruta, esTareaBpmn, a as unknown as Obj)
  return a
}

function leerSalida(L: Lector, x: unknown, ruta: string): Salida | null {
  const o = L.objeto(x, ruta, ['condicion', 'destino', 'porDefecto', 'clase'])
  if (!o) return null
  return {
    condicion: L.valor(o.condicion, ruta + '.condicion', esCadena, ''), destino: L.valor(o.destino, ruta + '.destino', esReferencia, null),
    porDefecto: L.valor(o.porDefecto, ruta + '.porDefecto', esBooleano, false), clase: L.valor(o.clase, ruta + '.clase', esTexto, null),
  }
}

/** tipos.ts admite cualquier texto, pero generarBPMN solo sabe dibujar estas tres. */
const TIPOS_DECISION = ['exclusiva', 'inclusiva', 'paralela'] as const
const CAMPOS_DECISION = ['clave', 'pregunta', 'origen', 'decide', 'tipo', 'salidas', 'estado', 'contexto', 'aceptados'] as const
function leerDecision(L: Lector, x: unknown, ruta: string, i: number): Decision | null {
  const o = L.objeto(x, ruta, CAMPOS_DECISION)
  if (!o) return null
  const ctx = o.contexto === undefined ? {} : (L.objeto(o.contexto, ruta + '.contexto', ['faseOrigen']) ?? {})
  return {
    clave: L.valor(o.clave, ruta + '.clave', esId, 'd_sin_clave_' + i), pregunta: L.valor(o.pregunta, ruta + '.pregunta', esCadena, ''),
    origen: L.valor(o.origen, ruta + '.origen', esReferencia, null), decide: L.valor(o.decide, ruta + '.decide', esTexto, null),
    tipo: L.valor(o.tipo, ruta + '.tipo', esUna(TIPOS_DECISION), 'exclusiva'),
    salidas: L.lista(o.salidas, ruta + '.salidas', (s, r) => leerSalida(L, s, r), TOPES.salidasPorDecision),
    estado: L.valor(o.estado, ruta + '.estado', esCadena, 'confirmado'),
    contexto: { faseOrigen: L.valor(ctx.faseOrigen, ruta + '.contexto.faseOrigen', esReferencia, null) },
    aceptados: L.cadenas(o.aceptados, ruta + '.aceptados', TOPES.listaInterna),
  }
}

/* Los ajustes del lienzo (AjustesDiagrama de bpmn/generar.ts), acotados (TOPES). */
const esDesplazamiento = entre(-TOPES.desplazamiento, TOPES.desplazamiento)
const esCambioTamano = entre(-TOPES.tamano, TOPES.tamano)
const esTamano = entre(0, TOPES.tamano)
const esPunto = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && esDesplazamiento(p[0]) && esDesplazamiento(p[1])
/** Cada tramo, horizontal o vertical (los puntos ya son esPunto). */
const ortogonal = (ps: [number, number][]): boolean => ps.every((q, i) => i === 0 || q[0] === ps[i - 1][0] || q[1] === ps[i - 1][1])

function leerAjuste(L: Lector, x: unknown, ruta: string, conTamano: boolean): Obj | null {
  const o = L.objeto(x, ruta, conTamano ? ['dx', 'dy', 'dw', 'dh'] : ['dx', 'dy'])
  if (!o) return null
  const a: Obj = {}
  L.opcional(o, 'dx', ruta, esDesplazamiento, a)
  L.opcional(o, 'dy', ruta, esDesplazamiento, a)
  if (conTamano) { L.opcional(o, 'dw', ruta, esCambioTamano, a); L.opcional(o, 'dh', ruta, esCambioTamano, a) }
  return a
}

function leerDiagrama(L: Lector, v: unknown, ruta: string): Diagrama {
  if (v === undefined) return {}
  const o = L.objeto(v, ruta, ['v', 'formas', 'etiquetas', 'rutas', 'notas'])
  if (!o) return {}
  const d: Obj = {}
  L.opcional(o, 'v', ruta, enteroEntre(0, 100), d)
  const formas = L.mapa(o.formas, ruta + '.formas', (x, r) => leerAjuste(L, x, r, true))
  if (formas) d.formas = formas
  const etiquetas = L.mapa(o.etiquetas, ruta + '.etiquetas', (x, r) => leerAjuste(L, x, r, false))
  if (etiquetas) d.etiquetas = etiquetas
  const rutasG = L.mapa(o.rutas, ruta + '.rutas', (x, r) => {
    const e = L.objeto(x, r, ['firma', 'puntos'])
    if (!e) return null
    const p = e.puntos
    if (typeof e.firma === 'string' && e.firma.length <= 2 * TOPES.id && Array.isArray(p) && p.length >= 2 && p.length <= TOPES.puntosRuta && p.every(esPunto) && ortogonal(p)) {
      return { firma: e.firma, puntos: p.map(q => [q[0], q[1]]) }
    }
    L.mal(r, 'ruta ilegible o fuera de tope')
    return null
  }, TOPES.rutas)
  if (rutasG) d.rutas = rutasG
  if (o.notas !== undefined) {
    d.notas = L.lista(o.notas, ruta + '.notas', (x, r) => {
      const n = L.objeto(x, r, ['id', 'texto', 'ancla', 'rx', 'ry', 'x', 'y', 'w', 'h'])
      if (!n) return null
      // Va al XML del .bpmn como id: tiene que ser un id XML (bpmn-js los escribe así).
      if (!esId(n.id) || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(n.id)) { L.mal(r + '.id', 'nota sin id válido'); return null }
      const nota: Obj = { id: n.id }
      L.opcional(n, 'texto', r, esCadena, nota)
      L.opcional(n, 'ancla', r, esReferencia, nota)
      for (const c of ['rx', 'ry', 'x', 'y']) L.opcional(n, c, r, esDesplazamiento, nota)
      for (const c of ['w', 'h']) L.opcional(n, c, r, esTamano, nota)
      return nota
    }, TOPES.notas)
  }
  return d
}

const ESTRUCTURA = ['fases', 'sinFase', 'actividades', 'decisiones'] as const
/** El id de una fase: no puede ser `__sin`, el de la columna «Sin fase» del tablero (modelo.ts). */
const esIdFase = (v: unknown): v is string => esId(v) && v !== '__sin'
const CAMPOS_FASE = ['id', 'nombre', 'objetivo', 'entrada', 'entregables', 'salida', 'actividades'] as const

/** `fuera` recoge las claves de las actividades que el tope recorta (leerDocumento suelta con ellas el origen del
 *  To-Be). */
function leerVersionCon(L: Lector, v: unknown, ruta: string, fuera: Set<string> = new Set()): Version {
  const o = L.objeto(v, ruta, [...ESTRUCTURA, 'diagrama'])
  if (!o) return nuevoModelo()
  // Sin estas cuatro no hay versión que pintar: faltar no es «un campo nuevo», es otra cosa.
  for (const k of ESTRUCTURA) if (o[k] === undefined) L.mal(ruta + '.' + k, 'falta')

  // Las formas del diagrama que el recorte de los topes quita (para soltar las notas ancladas a ellas).
  const quitadas = new Set<string>()
  const actividades: Record<string, Actividad> = {}
  if (o.actividades !== undefined) {
    if (!esObj(o.actividades)) L.mal(ruta + '.actividades', 'no es un objeto')
    else {
      const acts = o.actividades
      let n = 0, eventos = 0
      for (const k of Object.keys(acts)) {
        const r = ruta + '.actividades.' + (k.length > 40 ? k.slice(0, 40) + '…' : k)
        if (!esClaveActividad(k)) { L.mal(r, 'clave reservada'); continue }
        const a = acts[k]
        if (n >= TOPES.actividades) {
          L.mal(r, 'fuera de tope (más de ' + TOPES.actividades + ' actividades)')
          fuera.add(k)
          quitadas.add(forma('Act_', k)).add(forma('Entregable_', k))
          for (const e of idsCrudos(esObj(a) ? a.eventos : undefined, 'id')) quitadas.add(forma('Ev_', e))
          continue
        }
        if (!esObj(a)) { L.mal(r, 'no es un objeto'); continue }
        const leida = leerActividad(L, k, a, r)
        if (Array.isArray(a.eventos)) for (const e of idsCrudos(a.eventos.slice(TOPES.eventosPorActividad), 'id')) quitadas.add(forma('Ev_', e))
        // También los eventos de toda la versión (cada uno es una forma más del diagrama).
        if (eventos + leida.eventos.length > TOPES.eventosPorVersion) {
          L.mal(r + '.eventos', 'fuera de tope (más de ' + TOPES.eventosPorVersion + ' eventos en la versión)')
          const cupo = Math.max(0, TOPES.eventosPorVersion - eventos)
          for (const e of leida.eventos.slice(cupo)) quitadas.add(forma('Ev_', e.id))
          leida.eventos = leida.eventos.slice(0, cupo)
        }
        eventos += leida.eventos.length
        actividades[k] = leida
        n++
      }
    }
  }
  if (Array.isArray(o.decisiones)) for (const c of idsCrudos(o.decisiones.slice(TOPES.decisiones), 'clave')) quitadas.add(forma('Dec_', c)).add(forma('Union_', c))
  // Cada actividad, una sola vez y solo si existe: generarBPMN y el narrador leen
  // `m.actividades[k]` de cada clave de una fase, y una repetida también los rompe.
  const ubicadas = new Set<string>()
  const claves = (xs: unknown, r: string) => L.lista(xs, r, (k, rk) => {
    if (typeof k !== 'string') { L.mal(rk); return null }
    if (!Object.hasOwn(actividades, k)) { L.mal(rk, 'actividad que no existe'); return null }
    if (ubicadas.has(k)) { L.mal(rk, 'actividad repetida'); return null }
    ubicadas.add(k)
    return k
  })
  const fases = L.lista(o.fases, ruta + '.fases', (x, r, i): Fase | null => {
    const f = L.objeto(x, r, CAMPOS_FASE)
    if (!f) return null
    return {
      id: L.valor(f.id, r + '.id', esIdFase, 'f_sin_id_' + i), nombre: L.valor(f.nombre, r + '.nombre', esCadena, ''),
      objetivo: L.valor(f.objetivo, r + '.objetivo', esTexto, null), entrada: L.valor(f.entrada, r + '.entrada', esTexto, null),
      entregables: L.cadenas(f.entregables, r + '.entregables', TOPES.listaInterna), salida: L.valor(f.salida, r + '.salida', esTexto, null),
      actividades: claves(f.actividades, r + '.actividades'),
    }
  })
  const version: Version = {
    fases, sinFase: claves(o.sinFase, ruta + '.sinFase'), actividades,
    decisiones: L.lista(o.decisiones, ruta + '.decisiones', (x, r, i) => leerDecision(L, x, r, i), TOPES.decisiones),
    diagrama: leerDiagrama(L, o.diagrama, ruta + '.diagrama'),
  }
  soltarLoRecortado(L, ruta, version, fuera, quitadas)
  return version
}

/** Lo que apuntaba a algo que el recorte de los topes quitó se suelta (spec §5.3), para que no quede colgando: el origen
 *  de una decisión y el destino de una salida o de un evento que iban a una actividad recortada quedan en null (la
 *  decisión sigue, «sin actividad de origen», como al borrar una actividad: `eliminarActividad`), y la nota anclada a una
 *  forma que ya no se dibuja (la tarea, el entregable o un evento de una actividad recortada, un evento o una decisión de
 *  más, la decisión que se quedó sin origen) pierde el ancla y queda en su posición guardada. Solo lo que quitó un tope:
 *  una referencia que ya colgaba se tolera, como siempre (`esReferencia`). Cada cosa soltada se anota. */
function soltarLoRecortado(L: Lector, ruta: string, m: Version, fuera: ReadonlySet<string>, quitadas: Set<string>): void {
  if (!fuera.size && !quitadas.size) return
  m.decisiones.forEach((d, i) => {
    const r = ruta + '.decisiones[' + i + ']'
    if (d.origen !== null && fuera.has(d.origen)) {
      L.mal(r + '.origen', SE_SUELTA); d.origen = null
      quitadas.add(forma('Dec_', d.clave)).add(forma('Union_', d.clave))
    }
    d.salidas.forEach((s, j) => { if (s.destino !== null && fuera.has(s.destino)) { L.mal(r + '.salidas[' + j + '].destino', SE_SUELTA); s.destino = null } })
  })
  for (const [k, a] of Object.entries(m.actividades)) a.eventos.forEach((e, j) => {
    if (e.destino !== null && fuera.has(e.destino)) { L.mal(ruta + '.actividades.' + (k.length > 40 ? k.slice(0, 40) + '…' : k) + '.eventos[' + j + '].destino', SE_SUELTA); e.destino = null }
  })
  const notas = (m.diagrama.notas ?? []) as Obj[]
  if (!notas.length || !quitadas.size) return
  // Lo que sigue dibujándose con el mismo id (dos claves que `forma` deja iguales) conserva sus notas.
  const quedan = new Set<string>()
  for (const [k, a] of Object.entries(m.actividades)) {
    quedan.add(forma('Act_', k)).add(forma('Entregable_', k))
    a.eventos.forEach(e => quedan.add(forma('Ev_', e.id)))
  }
  m.decisiones.forEach(d => { if (d.origen !== null) quedan.add(forma('Dec_', d.clave)).add(forma('Union_', d.clave)) })
  notas.forEach((n, i) => {
    if (typeof n.ancla === 'string' && quitadas.has(n.ancla) && !quedan.has(n.ancla)) { L.mal(ruta + '.diagrama.notas[' + i + '].ancla', SE_SUELTA); delete n.ancla }
  })
}

/** Una versión guardada (o la que llega), con la misma lectura que `leerDocumento`. No la modifica. */
export function leerVersion(v: unknown, ruta = 'version'): LecturaVersion {
  const L = new Lector()
  const version = leerVersionCon(L, v, ruta)
  return { version, descartes: L.descartes }
}

/* ---------- ficha ---------- */

const CAMPOS_CONTACTO = ['id', 'num', 'nombre', 'rol', 'departamento', 'correo', 'papel', 'verif'] as const
function leerContacto(L: Lector, x: unknown, ruta: string, i: number): Contacto | null {
  const o = L.objeto(x, ruta, CAMPOS_CONTACTO)
  if (!o) return null
  const s = (c: string) => L.valor(o[c], ruta + '.' + c, esCadena, '')
  return {
    // `num` va en el código de aprobación y aprobacion_enviar lo convierte a int: entero, ≥ 0 y razonable.
    id: L.valor(o.id, ruta + '.id', esId, 'u_sin_id_' + i), num: L.valor(o.num, ruta + '.num', enteroEntre(0, TOPES.numContacto), 0),
    nombre: s('nombre'), rol: s('rol'), departamento: s('departamento'), correo: s('correo'),
    papel: L.valor(o.papel, ruta + '.papel', esUna(PAPELES), ''),
    // Va en su código de aprobación (PREFIJO-NN-VERIF): si falta (o está vacío), uno nuevo, como
    // normalizarProceso, y queda al guardar. Con otra forma, descarte y uno nuevo.
    verif: o.verif === undefined || o.verif === '' ? nuevoVerif() : L.valor(o.verif, ruta + '.verif', esVerif, nuevoVerif()),
  }
}

function leerReferencia(L: Lector, x: unknown, ruta: string, i: number): Referencia | null {
  const o = L.objeto(x, ruta, ['id', 'codigo', 'nombre', 'tipo', 'enlace'])
  if (!o) return null
  return {
    id: L.valor(o.id, ruta + '.id', esId, 'r_sin_id_' + i), codigo: L.valor(o.codigo, ruta + '.codigo', esTexto, null),
    nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''), tipo: L.valor(o.tipo, ruta + '.tipo', esUna(TIPOS_REFERENCIA), 'otra'),
    enlace: L.valor(o.enlace, ruta + '.enlace', esTexto, null),
  }
}

function leerSesion(L: Lector, x: unknown, ruta: string, i: number): Sesion | null {
  const o = L.objeto(x, ruta, ['id', 'fecha', 'participantes', 'notas'])
  if (!o) return null
  return {
    id: L.valor(o.id, ruta + '.id', esId, 's_sin_id_' + i), fecha: L.valor(o.fecha, ruta + '.fecha', esCadena, ''),
    participantes: L.cadenas(o.participantes, ruta + '.participantes', TOPES.listaInterna), notas: L.valor(o.notas, ruta + '.notas', esCadena, ''),
  }
}

function leerPregunta(L: Lector, x: unknown, ruta: string, i: number): Pregunta | null {
  const o = L.objeto(x, ruta, ['id', 'texto', 'origen', 'resuelta', 'fecha'])
  if (!o) return null
  return {
    id: L.valor(o.id, ruta + '.id', esId, 'q_sin_id_' + i), texto: L.valor(o.texto, ruta + '.texto', esCadena, ''),
    origen: L.valor(o.origen, ruta + '.origen', esCadena, ''), resuelta: L.valor(o.resuelta, ruta + '.resuelta', esBooleano, false),
    fecha: L.valor(o.fecha, ruta + '.fecha', esCadena, ''),
  }
}

const CAMPOS_PROCESO = ['nombre', 'objetivo', 'alcance', 'exclusiones', 'disparador', 'inicio', 'codigoDoc', 'referencias', 'resultados',
  'cliente', 'clienteExterno', 'dueno', 'departamentos', 'proveedores', 'participantes', 'numSiguiente', 'sesiones', 'preguntas', 'versiones'] as const

/** Lee un documento (de la base o de la red) y lo devuelve con la forma de tipos.ts. No lo modifica.
 *  `conTobe`: lo que dicen las columnas (`numero_tobe !== null`). Con él, el To-Be existe aunque el
 *  documento lo traiga roto o null (vacío, así el editor puede guardar: `guardarProceso` exige un To-Be
 *  con `numero_tobe`), y no existe aunque el documento traiga uno. Sin él, manda el documento. */
export function leerDocumento(x: unknown, conTobe?: boolean): LecturaDocumento {
  const L = new Lector()
  const o = L.objeto(x, 'documento', CAMPOS_PROCESO) ?? {}
  const s = (c: string) => L.valor(o[c], c, esCadena, '')
  const inicio = o.inicio === undefined ? {} : (L.objeto(o.inicio, 'inicio', ['tipo', 'detalle']) ?? {})
  const participantes = L.lista(o.participantes, 'participantes', (c, r, i) => leerContacto(L, c, r, i))
  const versiones = L.objeto(o.versiones, 'versiones', ['asis', 'tobe']) ?? {}
  const fueraAsis = new Set<string>()
  const asis = leerVersionCon(L, versiones.asis, 'versiones.asis', fueraAsis)
  const t = versiones.tobe
  let tobe: Version | null = null
  if (conTobe === undefined) { if (t !== undefined && t !== null) tobe = leerVersionCon(L, t, 'versiones.tobe') }
  else if (conTobe) tobe = leerVersionCon(L, t, 'versiones.tobe')
  else if (t !== undefined && t !== null) L.mal('versiones.tobe', 'sin To-Be en las columnas')
  // La actividad del To-Be que venía de una del As-Is recortada se suelta de ella (soltarLoRecortado): queda «nueva».
  if (tobe && fueraAsis.size) for (const [k, a] of Object.entries(tobe.actividades)) {
    if (a.origenClave !== null && fueraAsis.has(a.origenClave)) { L.mal('versiones.tobe.actividades.' + (k.length > 40 ? k.slice(0, 40) + '…' : k) + '.origenClave', SE_SUELTA); a.origenClave = null }
  }
  const mayor = participantes.reduce((mx, c) => Math.max(mx, c.num), 0)
  const documento: ProcesoDoc = {
    nombre: s('nombre'), objetivo: s('objetivo'), alcance: s('alcance'), exclusiones: s('exclusiones'), disparador: s('disparador'),
    inicio: { tipo: L.valor(inicio.tipo, 'inicio.tipo', esUna(TIPOS_INICIO), 'ninguno'), detalle: L.valor(inicio.detalle, 'inicio.detalle', esTexto, null) },
    codigoDoc: L.valor(o.codigoDoc, 'codigoDoc', esTexto, null),
    referencias: L.lista(o.referencias, 'referencias', (r, ruta, i) => leerReferencia(L, r, ruta, i)),
    resultados: L.cadenas(o.resultados, 'resultados'), cliente: s('cliente'),
    clienteExterno: L.valor(o.clienteExterno, 'clienteExterno', esBooleano, true), dueno: s('dueno'),
    departamentos: L.cadenas(o.departamentos, 'departamentos'), proveedores: L.cadenas(o.proveedores, 'proveedores'),
    participantes,
    // Solo crece (§4.3): si falta, el siguiente al mayor que ya salió. Entero y razonable, como `num`.
    numSiguiente: L.valor(o.numSiguiente, 'numSiguiente', enteroEntre(0, TOPES.numContacto), mayor + 1),
    sesiones: L.lista(o.sesiones, 'sesiones', (x2, r, i) => leerSesion(L, x2, r, i)),
    preguntas: L.lista(o.preguntas, 'preguntas', (x2, r, i) => leerPregunta(L, x2, r, i)),
    versiones: { asis, tobe },
  }
  return { documento, descartes: L.descartes }
}
