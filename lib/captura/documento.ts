/* El documento de un proceso (§4.3) leído sin confiar en su forma (Task 4.6c).

   `procesos.documento` es jsonb y lo puede escribir cualquier miembro sin pasar por la acción
   (authenticated tiene UPDATE y la RLS deja escribir): un bug del cliente, una pestaña vieja tras un
   deploy o un PATCH a mano lo dejan con otra forma, y el editor reventaba al pintarlo («No pudimos
   cargar esta pantalla», sin arreglo desde la interfaz). Así que se lee siempre por aquí:

   · Al CARGAR (`obtenerProceso`, el conflicto de `guardarProceso`): lo que falta se completa con el
     valor vacío, lo que tiene otro tipo se descarta y se reemplaza por el vacío, y las claves de
     actividad que el modelo no puede usar se quitan de fases y «Sin fase». Un documento malo ya
     guardado se abre.
   · Al GUARDAR (`documentoParaGuardar`): todo descarte es `estructura`. Lo que solo FALTA se completa
     y no es un error (datos guardados antes de un campo).

   Como `leerFotografia`, va campo a campo con los tipos de tipos.ts. A diferencia de ella, conserva
   lo que no conoce (p. ej. `tareaBpmn`, que el lienzo escribirá y `generarBPMN` ya lee): la
   fotografía filtra por privacidad, aquí filtrar sería perder datos al guardar. Lo desconocido nadie
   lo lee, así que no puede romper nada.

   Es determinista en las versiones (un id que falta sale de la posición, no del azar): la guardia de
   la versión bloqueada (§5.4) compara lo que llega con la versión guardada leída por aquí, y dos
   lecturas de lo mismo tienen que dar lo mismo. Solo el `verif` de un contacto que no lo tiene sale
   al azar, como en `normalizarProceso`, y está en la ficha, que la guardia no mira. */

import { nuevoModelo, nuevoVerif, TIPOS_EVENTO } from './modelo'
import { DESTINO_FIN } from './secuencia'
import {
  esBooleano, esCadena, esNumero, esObj, esTexto, esUna, finito,
  EJECUCIONES, MOMENTOS, PAPELES, TIPOS_CICLO, TIPOS_EVENTO_IDS, TIPOS_INICIO, TIPOS_REFERENCIA, type Obj,
} from './leer'
import type {
  Actividad, ArchivoFormato, Ciclo, Contacto, Decision, Diagrama, Evento, Fase, Formato, Pregunta, ProcesoDoc,
  Referencia, Salida, Sesion, Version,
} from './tipos'

export interface LecturaDocumento {
  documento: ProcesoDoc
  /** Rutas de lo que se descartó o faltaba en la estructura de una versión. Vacío = el documento ya
   *  tenía la forma de tipos.ts (como mucho le faltaban campos, que se completaron). */
  descartes: string[]
}
export interface LecturaVersion { version: Version; descartes: string[] }

/** Una clave de actividad que puede ser llave de un objeto JS: ni vacía, ni de Object.prototype
 *  (`constructor`, `__proto__`, `toString`… dan TRUE en `m.actividades[k]` sin existir, y el narrador
 *  arma mapas por clave), ni el destino especial «termina el proceso». */
const DE_OBJECT = new Set<string>([...Object.getOwnPropertyNames(Object.prototype), '__proto__'])
export const esClaveActividad = (k: unknown): k is string => typeof k === 'string' && k !== '' && !DE_OBJECT.has(k) && k !== DESTINO_FIN
/** Lo que apunta a una actividad (destinos, origen, origenClave): null, o un texto que no sea de
 *  Object.prototype (generarBPMN y el narrador lo buscan en mapas por clave). Que no exista se tolera:
 *  la revisión del diagrama lo marca para corregir. */
const esReferencia = (v: unknown): v is string | null => v === null || (typeof v === 'string' && !DE_OBJECT.has(v))

/** Anota lo descartado y lee valores con un tipo y un valor por defecto. */
class Lector {
  readonly descartes: string[] = []
  mal(ruta: string, que = 'otro tipo'): void { this.descartes.push(ruta + ': ' + que) }
  /** Ausente → `d`. Con el tipo → tal cual. Otro tipo → `d`, anotado. */
  valor<T>(v: unknown, ruta: string, ok: (x: unknown) => x is T, d: T): T {
    if (v === undefined) return d
    if (ok(v)) return v
    this.mal(ruta)
    return d
  }
  /** Ausente → []. Otra cosa que un array → [], anotado. `leer` devuelve null para descartar un
   *  elemento (y lo anota él). */
  lista<T>(v: unknown, ruta: string, leer: (x: unknown, ruta: string, i: number) => T | null): T[] {
    if (v === undefined) return []
    if (!Array.isArray(v)) { this.mal(ruta); return [] }
    const out: T[] = []
    v.forEach((x, i) => { const r = leer(x, ruta + '[' + i + ']', i); if (r !== null) out.push(r) })
    return out
  }
  cadenas(v: unknown, ruta: string): string[] {
    return this.lista(v, ruta, (x, r) => { if (esCadena(x)) return x; this.mal(r); return null })
  }
  /** Un objeto del documento: si no lo es, se descarta (null) y se anota. */
  objeto(v: unknown, ruta: string): Obj | null {
    if (esObj(v)) return v
    this.mal(ruta, v === undefined ? 'falta' : 'no es un objeto')
    return null
  }
  /** Quita una clave opcional (`?` en tipos.ts) que tiene otro tipo. */
  opcional(o: Obj, clave: string, ruta: string, ok: (x: unknown) => boolean): void {
    if (o[clave] !== undefined && !ok(o[clave])) { this.mal(ruta + '.' + clave); delete o[clave] }
  }
}

/* ---------- versión ---------- */

function leerEvento(L: Lector, x: unknown, ruta: string, i: number): Evento | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  const tipo = TIPOS_EVENTO_IDS.find(t => t === o.tipo)
  if (!tipo) { L.mal(ruta + '.tipo', 'tipo de evento desconocido'); return null }
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, 'e_sin_id_' + i), tipo,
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

function leerArchivo(L: Lector, v: unknown, ruta: string): ArchivoFormato | null {
  if (v === undefined || v === null) return null
  const o = L.objeto(v, ruta)
  if (!o) return null
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, ''), path: L.valor(o.path, ruta + '.path', esCadena, ''),
    nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''), tipo: L.valor(o.tipo, ruta + '.tipo', esCadena, ''),
    tamano: L.valor(o.tamano, ruta + '.tamano', finito, 0),
  }
}

function leerFormato(L: Lector, x: unknown, ruta: string, i: number): Formato | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, 'fm_sin_id_' + i), nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''),
    codigo: L.valor(o.codigo, ruta + '.codigo', esTexto, null), version: L.valor(o.version, ruta + '.version', esTexto, null),
    archivo: leerArchivo(L, o.archivo, ruta + '.archivo'), enlace: L.valor(o.enlace, ruta + '.enlace', esTexto, null),
  }
}

function leerCiclo(L: Lector, v: unknown, ruta: string): Ciclo | null {
  if (v === undefined || v === null) return null
  const o = L.objeto(v, ruta)
  if (!o) return null
  const c: Ciclo & Obj = { ...o, tipo: L.valor(o.tipo, ruta + '.tipo', esUna(TIPOS_CICLO), ''), condicion: L.valor(o.condicion, ruta + '.condicion', esTexto, null) }
  L.opcional(c, 'paralelo', ruta, esBooleano)
  return c
}

function leerActividad(L: Lector, clave: string, o: Obj, ruta: string): Actividad {
  const t = (c: string) => L.valor(o[c], ruta + '.' + c, esTexto, null)
  return { ...o,
    clave: L.valor(o.clave, ruta + '.clave', esCadena, clave), nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''),
    descripcion: t('descripcion'), responsable: t('responsable'), departamento: t('departamento'), apoyo: t('apoyo'),
    ejecucion: L.valor(o.ejecucion, ruta + '.ejecucion', esUna(EJECUCIONES), 'persona'),
    entradas: t('entradas'), entregable: t('entregable'), receptor: t('receptor'),
    receptorExterno: L.valor(o.receptorExterno, ruta + '.receptorExterno', esBooleano, false), criterio: t('criterio'),
    tProceso: L.valor(o.tProceso, ruta + '.tProceso', esNumero, null), tEspera: L.valor(o.tEspera, ruta + '.tEspera', esNumero, null),
    unidad: L.valor(o.unidad, ruta + '.unidad', esCadena, 'h'), frecuencia: t('frecuencia'), herramientas: t('herramientas'),
    documentos: t('documentos'), reglas: t('reglas'), problemas: t('problemas'),
    formatos: L.lista(o.formatos, ruta + '.formatos', (x, r, i) => leerFormato(L, x, r, i)),
    eventos: L.lista(o.eventos, ruta + '.eventos', (x, r, i) => leerEvento(L, x, r, i)),
    ciclo: leerCiclo(L, o.ciclo, ruta + '.ciclo'), relato: t('relato'), fuente: t('fuente'), evidencia: t('evidencia'),
    estado: L.valor(o.estado, ruta + '.estado', esCadena, 'confirmado'),
    origenClave: L.valor(o.origenClave, ruta + '.origenClave', esReferencia, null),
  }
}

function leerSalida(L: Lector, x: unknown, ruta: string): Salida | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  return { ...o,
    condicion: L.valor(o.condicion, ruta + '.condicion', esCadena, ''), destino: L.valor(o.destino, ruta + '.destino', esReferencia, null),
    porDefecto: L.valor(o.porDefecto, ruta + '.porDefecto', esBooleano, false), clase: L.valor(o.clase, ruta + '.clase', esTexto, null),
  }
}

function leerDecision(L: Lector, x: unknown, ruta: string, i: number): Decision | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  const ctx = o.contexto === undefined ? {} : (L.objeto(o.contexto, ruta + '.contexto') ?? {})
  return { ...o,
    clave: L.valor(o.clave, ruta + '.clave', esCadena, 'd_sin_clave_' + i), pregunta: L.valor(o.pregunta, ruta + '.pregunta', esCadena, ''),
    origen: L.valor(o.origen, ruta + '.origen', esReferencia, null), decide: L.valor(o.decide, ruta + '.decide', esTexto, null),
    // tipos.ts admite cualquier texto, pero generarBPMN solo sabe dibujar estas tres (con otra, lanza).
    tipo: L.valor(o.tipo, ruta + '.tipo', esUna(TIPOS_DECISION), 'exclusiva'),
    salidas: L.lista(o.salidas, ruta + '.salidas', (s, r) => leerSalida(L, s, r)),
    estado: L.valor(o.estado, ruta + '.estado', esCadena, 'confirmado'),
    contexto: { ...ctx, faseOrigen: L.valor(ctx.faseOrigen, ruta + '.contexto.faseOrigen', esTexto, null) },
    aceptados: L.cadenas(o.aceptados, ruta + '.aceptados'),
  }
}

/** Una punta de ruta guardada: `[x, y]` con números. */
const esPunto = (p: unknown): boolean => Array.isArray(p) && p.length >= 2 && finito(p[0]) && finito(p[1])
const NUMEROS_FORMA = ['dx', 'dy', 'dw', 'dh']
const NUMEROS_NOTA = ['rx', 'ry', 'x', 'y', 'w', 'h']

/** Los ajustes del lienzo (AjustesDiagrama de bpmn/generar.ts). Lo que `generarBPMN` no puede leer se
 *  quita: ese ajuste vuelve a su posición automática. */
function leerDiagrama(L: Lector, v: unknown, ruta: string): Diagrama {
  if (v === undefined) return {}
  const o = L.objeto(v, ruta)
  if (!o) return {}
  const d: Obj = { ...o }
  L.opcional(d, 'v', ruta, finito)
  const grupo = (clave: string, leer: (x: Obj, r: string) => boolean) => {
    if (d[clave] === undefined) return
    const g = L.objeto(d[clave], ruta + '.' + clave)
    if (!g) { delete d[clave]; return }
    const out: Obj = {}
    for (const [k, x] of Object.entries(g)) {
      const r = ruta + '.' + clave + '.' + k
      const e = L.objeto(x, r)
      if (e && leer(e, r)) out[k] = e
    }
    d[clave] = out
  }
  const numeros = (campos: string[]) => (e: Obj, r: string) => { for (const c of campos) L.opcional(e, c, r, finito); return true }
  grupo('formas', numeros(NUMEROS_FORMA))
  grupo('etiquetas', numeros(NUMEROS_FORMA))
  grupo('rutas', (e, r) => {
    if (esCadena(e.firma) && Array.isArray(e.puntos) && e.puntos.every(esPunto)) return true
    L.mal(r, 'ruta ilegible')
    return false
  })
  if (d.notas !== undefined) {
    d.notas = L.lista(d.notas, ruta + '.notas', (x, r) => {
      const n = L.objeto(x, r)
      if (!n) return null
      if (!esCadena(n.id)) { L.mal(r + '.id', 'nota sin id'); return null }
      const nota: Obj = { ...n }
      L.opcional(nota, 'texto', r, esCadena)
      L.opcional(nota, 'ancla', r, esTexto)
      for (const c of NUMEROS_NOTA) L.opcional(nota, c, r, finito)
      return nota
    })
  }
  return d
}

const ESTRUCTURA = ['fases', 'sinFase', 'actividades', 'decisiones'] as const
const TIPOS_DECISION = ['exclusiva', 'inclusiva', 'paralela'] as const

function leerVersionCon(L: Lector, v: unknown, ruta: string): Version {
  const o = L.objeto(v, ruta)
  if (!o) return nuevoModelo()
  // Sin estas cuatro no hay versión que pintar: faltar no es «un campo nuevo», es otra cosa.
  for (const k of ESTRUCTURA) if (o[k] === undefined) L.mal(ruta + '.' + k, 'falta')

  const actividades: Record<string, Actividad> = {}
  if (o.actividades !== undefined) {
    const acts = L.objeto(o.actividades, ruta + '.actividades')
    if (acts) {
      for (const [k, a] of Object.entries(acts)) {
        const r = ruta + '.actividades.' + k
        if (!esClaveActividad(k)) { L.mal(r, 'clave reservada'); continue }
        const ao = L.objeto(a, r)
        if (ao) actividades[k] = leerActividad(L, k, ao, r)
      }
    }
  }
  // Cada actividad, una sola vez y solo si existe: generarBPMN y el narrador leen
  // `m.actividades[k]` de cada clave de una fase, y una repetida también los rompe.
  const ubicadas = new Set<string>()
  const claves = (xs: unknown, r: string) => L.lista(xs, r, (k, rk) => {
    if (!esCadena(k)) { L.mal(rk); return null }
    if (!Object.prototype.hasOwnProperty.call(actividades, k)) { L.mal(rk, 'actividad que no existe'); return null }
    if (ubicadas.has(k)) { L.mal(rk, 'actividad repetida'); return null }
    ubicadas.add(k)
    return k
  })
  const fases = L.lista(o.fases, ruta + '.fases', (x, r, i): Fase | null => {
    const f = L.objeto(x, r)
    if (!f) return null
    return { ...f,
      id: L.valor(f.id, r + '.id', esCadena, 'f_sin_id_' + i), nombre: L.valor(f.nombre, r + '.nombre', esCadena, ''),
      objetivo: L.valor(f.objetivo, r + '.objetivo', esTexto, null), entrada: L.valor(f.entrada, r + '.entrada', esTexto, null),
      entregables: L.cadenas(f.entregables, r + '.entregables'), salida: L.valor(f.salida, r + '.salida', esTexto, null),
      actividades: claves(f.actividades, r + '.actividades'),
    }
  })
  return { ...o,
    fases, sinFase: claves(o.sinFase, ruta + '.sinFase'), actividades,
    decisiones: L.lista(o.decisiones, ruta + '.decisiones', (x, r, i) => leerDecision(L, x, r, i)),
    diagrama: leerDiagrama(L, o.diagrama, ruta + '.diagrama'),
  }
}

/** Una versión guardada (o la que llega), con la misma lectura que `leerDocumento`. */
export function leerVersion(v: unknown, ruta = 'version'): LecturaVersion {
  const L = new Lector()
  const version = leerVersionCon(L, v, ruta)
  return { version, descartes: L.descartes }
}

/* ---------- ficha ---------- */

function leerContacto(L: Lector, x: unknown, ruta: string, i: number): Contacto | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  const s = (c: string) => L.valor(o[c], ruta + '.' + c, esCadena, '')
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, 'u_sin_id_' + i), num: L.valor(o.num, ruta + '.num', finito, 0),
    nombre: s('nombre'), rol: s('rol'), departamento: s('departamento'), correo: s('correo'),
    papel: L.valor(o.papel, ruta + '.papel', esUna(PAPELES), ''),
    // Va en su código de aprobación: si falta, uno nuevo (como normalizarProceso), y queda al guardar.
    verif: o.verif === undefined ? nuevoVerif() : L.valor(o.verif, ruta + '.verif', esCadena, nuevoVerif()),
  }
}

function leerReferencia(L: Lector, x: unknown, ruta: string, i: number): Referencia | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, 'r_sin_id_' + i), codigo: L.valor(o.codigo, ruta + '.codigo', esTexto, null),
    nombre: L.valor(o.nombre, ruta + '.nombre', esCadena, ''), tipo: L.valor(o.tipo, ruta + '.tipo', esUna(TIPOS_REFERENCIA), 'otra'),
    enlace: L.valor(o.enlace, ruta + '.enlace', esTexto, null),
  }
}

function leerSesion(L: Lector, x: unknown, ruta: string, i: number): Sesion | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, 's_sin_id_' + i), fecha: L.valor(o.fecha, ruta + '.fecha', esCadena, ''),
    participantes: L.cadenas(o.participantes, ruta + '.participantes'), notas: L.valor(o.notas, ruta + '.notas', esCadena, ''),
  }
}

function leerPregunta(L: Lector, x: unknown, ruta: string, i: number): Pregunta | null {
  const o = L.objeto(x, ruta)
  if (!o) return null
  return { ...o,
    id: L.valor(o.id, ruta + '.id', esCadena, 'q_sin_id_' + i), texto: L.valor(o.texto, ruta + '.texto', esCadena, ''),
    origen: L.valor(o.origen, ruta + '.origen', esCadena, ''), resuelta: L.valor(o.resuelta, ruta + '.resuelta', esBooleano, false),
    fecha: L.valor(o.fecha, ruta + '.fecha', esCadena, ''),
  }
}

/** Lee un documento (de la base o de la red) y lo devuelve con la forma de tipos.ts.
 *  `conTobe`: lo que dicen las columnas (`numero_tobe !== null`). Con él, el To-Be existe aunque el
 *  documento lo traiga roto o null (vacío, así el editor puede guardar: `guardarProceso` exige un To-Be
 *  con `numero_tobe`), y no existe aunque el documento traiga uno. Sin él, manda el documento. */
export function leerDocumento(x: unknown, conTobe?: boolean): LecturaDocumento {
  const L = new Lector()
  const o = L.objeto(x, 'documento') ?? {}
  const s = (c: string) => L.valor(o[c], c, esCadena, '')
  const inicio = o.inicio === undefined ? {} : (L.objeto(o.inicio, 'inicio') ?? {})
  const participantes = L.lista(o.participantes, 'participantes', (c, r, i) => leerContacto(L, c, r, i))
  const versiones = L.objeto(o.versiones, 'versiones') ?? {}
  const asis = leerVersionCon(L, versiones.asis, 'versiones.asis')
  const t = versiones.tobe
  let tobe: Version | null = null
  if (conTobe === undefined) { if (t !== undefined && t !== null) tobe = leerVersionCon(L, t, 'versiones.tobe') }
  else if (conTobe) tobe = leerVersionCon(L, t, 'versiones.tobe')
  else if (t !== undefined && t !== null) L.mal('versiones.tobe', 'sin To-Be en las columnas')
  const documento: ProcesoDoc = { ...o,
    nombre: s('nombre'), objetivo: s('objetivo'), alcance: s('alcance'), exclusiones: s('exclusiones'), disparador: s('disparador'),
    inicio: { ...inicio, tipo: L.valor(inicio.tipo, 'inicio.tipo', esUna(TIPOS_INICIO), 'ninguno'), detalle: L.valor(inicio.detalle, 'inicio.detalle', esTexto, null) },
    codigoDoc: L.valor(o.codigoDoc, 'codigoDoc', esTexto, null),
    referencias: L.lista(o.referencias, 'referencias', (r, ruta, i) => leerReferencia(L, r, ruta, i)),
    resultados: L.cadenas(o.resultados, 'resultados'), cliente: s('cliente'),
    clienteExterno: L.valor(o.clienteExterno, 'clienteExterno', esBooleano, true), dueno: s('dueno'),
    departamentos: L.cadenas(o.departamentos, 'departamentos'), proveedores: L.cadenas(o.proveedores, 'proveedores'),
    participantes,
    // Solo crece (§4.3): si falta, el siguiente al mayor que ya salió.
    numSiguiente: L.valor(o.numSiguiente, 'numSiguiente', finito, participantes.reduce((mx, c) => Math.max(mx, c.num), 0) + 1),
    sesiones: L.lista(o.sesiones, 'sesiones', (x2, r, i) => leerSesion(L, x2, r, i)),
    preguntas: L.lista(o.preguntas, 'preguntas', (x2, r, i) => leerPregunta(L, x2, r, i)),
    versiones: { ...versiones, asis, tobe },
  }
  return { documento, descartes: L.descartes }
}
