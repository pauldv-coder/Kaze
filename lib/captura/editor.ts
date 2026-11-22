/* Lógica pura del editor de procesos (app/(app)/procesos/[id]/editor.tsx): lo que se puede probar sin
   navegador. Nada de Next, del DOM ni de `server-only`. */
import type { EstadoCola, MotivoError } from '@/lib/captura/guardado'
import type { EstadoVersion, ProcesoDoc, ProcesoVista, VersionId } from '@/lib/captura/tipos'
import { bloqueada, conInfoDeVersiones, relativo, sinInfoDeVersiones } from '@/lib/captura/modelo'
import { mismoJson } from '@/lib/captura/json'

/* ---------- red ---------- */

/** El `TypeError` con que `fetch` rechaza un corte de red, según el motor: Chromium, Firefox, WebKit,
 *  Node (undici) y React Native. Acotado al mensaje a propósito: un `TypeError` de un bug del cliente
 *  («Cannot read properties of undefined…») no es un corte, y la cola lo reintentaría para siempre
 *  pintando «Sin conexión». */
const MENSAJES_DE_RED = [/^Failed to fetch\b/, /^NetworkError when attempting to fetch resource\b/, /^Load failed$/, /^fetch failed$/, /^Network request failed$/]

/** `esReintentable` de la cola: solo el corte de red. La navegación de Next (sesión caducada →
 *  `redirect('/login')`) y cualquier otra cosa NO se reintentan. */
export function esCorteDeRed(e: unknown): boolean {
  return e instanceof TypeError && MENSAJES_DE_RED.some(r => r.test(e.message))
}

/* ---------- indicador de guardado ---------- */

/** Lo que va tras «No se pudo guardar · ». Ninguno se reintenta solo (lib/captura/guardado.ts), así que
 *  ninguno dice «reintentando»: cada uno dice qué pasó. El prototipo no tiene copy para estos casos
 *  (su único texto era «No se pudo guardar · reintentando», que aquí sería falso). */
export const TEXTO_MOTIVO: Record<MotivoError, string> = {
  bloqueada: 'la versión ya no admite cambios',
  estructura: 'el documento no es válido',
  caracteres: 'hay caracteres que no se pueden guardar',
  no_existe: 'el proceso ya no existe',
  respuesta: 'el servidor respondió con un error',
  excepcion: 'recarga la página',
}

export interface PropsIndicador { estado: EstadoCola['estado']; hace?: string; pendientes: number; motivo?: string }

/** `EstadoCola` → props de `IndicadorGuardado` («Guardado · hace N», «Guardando…», «Sin conexión · N
 *  cambios en cola», «No se pudo guardar · <motivo>»). */
export function propsIndicador(e: EstadoCola, ahora = new Date()): PropsIndicador {
  if (e.estado === 'error') return { estado: 'error', pendientes: e.pendientes, motivo: TEXTO_MOTIVO[e.motivo] }
  if (e.estado === 'guardado') {
    const hace = e.en ? relativo(e.en, ahora) : ''
    return hace ? { estado: 'guardado', hace, pendientes: e.pendientes } : { estado: 'guardado', pendientes: e.pendientes }
  }
  return { estado: e.estado, pendientes: e.pendientes }
}

/** `beforeunload`: avisar si queda algo que no se sabe guardado. Salvo la copia que rechazó un bloqueo:
 *  la cola la conserva (no tiene `descartar()`), pero el editor ya la reemplazó por la del servidor y el
 *  servidor no la va a aceptar nunca, así que avisar por ella sería avisar por algo que no está en pantalla. */
export function avisarAlSalir(e: EstadoCola, hayPendientes: boolean): boolean {
  return hayPendientes && !(e.estado === 'error' && e.motivo === 'bloqueada')
}

/** La cola emite el mismo estado varias veces: el editor recarga solo al ENTRAR en el bloqueo. */
export function entraEnBloqueo(antes: EstadoCola | null, ahora: EstadoCola): boolean {
  const es = (e: EstadoCola | null) => e !== null && e.estado === 'error' && e.motivo === 'bloqueada'
  return es(ahora) && !es(antes)
}

/** Copy del prototipo (app.jsx:101) para una versión bloqueada. */
export function avisoBloqueada(estado: EstadoVersion): string {
  return 'Esta versión está ' + (estado === 'aprobado' ? 'aprobada' : 'en revisión') + ': crea una versión nueva para editarla.'
}

export const AVISO_CONFLICTO = 'Alguien más actualizó este proceso: ves la versión más reciente.'

/* ---------- deshacer y rehacer (app.jsx:78-130) ---------- */

export interface Paso<T> { etiqueta: string; estado: T; en: string }
/** `local` es la copia de trabajo; `pila`, lo que deshace; `rehacer`, lo que rehace. Va en UN estado
 *  porque el prototipo encadenaba `setRehacer`/`setLocal`/`programar` DENTRO del updater de `setPila`:
 *  con StrictMode React corre los updaters dos veces, y eso apilaba dos veces y guardaba dos veces. */
export interface Historia<T> { local: T; pila: Paso<T>[]; rehacer: Paso<T>[] }
export const MAX_PILA = 60

export const historiaInicial = <T>(local: T): Historia<T> => ({ local, pila: [], rehacer: [] })

/** Un cambio: lo de antes a la pila (las últimas 60), rehacer se vacía. */
export function conCambio<T>(h: Historia<T>, etiqueta: string, nuevo: T, en: string): Historia<T> {
  return { local: nuevo, pila: h.pila.concat([{ etiqueta, estado: h.local, en }]).slice(-MAX_PILA), rehacer: [] }
}

export function deshacerUno<T>(h: Historia<T>, en: string): { historia: Historia<T>; etiqueta: string } | null {
  const ult = h.pila[h.pila.length - 1]
  if (!ult) return null
  return { etiqueta: ult.etiqueta, historia: {
    local: ult.estado, pila: h.pila.slice(0, -1), rehacer: h.rehacer.concat([{ etiqueta: ult.etiqueta, estado: h.local, en }]),
  } }
}

export function rehacerUno<T>(h: Historia<T>, en: string): { historia: Historia<T>; etiqueta: string } | null {
  const ult = h.rehacer[h.rehacer.length - 1]
  if (!ult) return null
  return { etiqueta: ult.etiqueta, historia: {
    local: ult.estado, pila: h.pila.concat([{ etiqueta: ult.etiqueta, estado: h.local, en }]), rehacer: h.rehacer.slice(0, -1),
  } }
}

/** «Volver a antes» del paso `i` del historial: se vuelve al estado previo a ese cambio, y el regreso
 *  queda apilado (también se deshace). */
export function volverA<T>(h: Historia<T>, i: number, en: string): Historia<T> | null {
  const e = h.pila[i]
  if (!e) return null
  return { local: e.estado, pila: h.pila.slice(0, i).concat([{ etiqueta: 'Volvió a antes de «' + e.etiqueta + '»', estado: h.local, en }]), rehacer: [] }
}

/* ---------- número y estado de cada versión ---------- */

export type InfoVersiones = { asis: { numero: number; estado: EstadoVersion }; tobe: { numero: number; estado: EstadoVersion } | null }

export function infoDe(v: ProcesoVista): InfoVersiones {
  const { asis, tobe } = v.versiones
  return { asis: { numero: asis.numero, estado: asis.estado }, tobe: tobe ? { numero: tobe.numero, estado: tobe.estado } : null }
}

/** De lo que devuelve `obtenerProceso` (lib/data/procesos.ts). */
export function infoDeCargado(p: { numeros: { asis: number; tobe: number | null }; estados: { asis: EstadoVersion; tobe: EstadoVersion | null } }): InfoVersiones {
  return { asis: { numero: p.numeros.asis, estado: p.estados.asis },
    tobe: p.numeros.tobe !== null && p.estados.tobe !== null ? { numero: p.numeros.tobe, estado: p.estados.tobe } : null }
}

/** El conflicto trae documento y rev, pero no número ni estado. Se reinyecta lo conocido, y un To-Be
 *  que llegó con el conflicto (otra persona lo creó) entra como v1 · Borrador, que es como nace
 *  (`crear_version_siguiente`): sin esto `conInfoDeVersiones` lo descartaba y el guardado siguiente
 *  mandaba `tobe: null` contra un `numero_tobe` que ya no lo es. El editor lo corrige después con la
 *  recarga. */
export function infoParaConflicto(doc: ProcesoDoc, conocida: InfoVersiones): InfoVersiones {
  return { asis: conocida.asis, tobe: doc.versiones.tobe ? (conocida.tobe ?? { numero: 1, estado: 'borrador' }) : null }
}

/* ---------- conciliar con el servidor ---------- */

/** Al montar (spec §5.2): con Atrás/Adelante Next restaura la página de su caché, con el `inicial` y el rev
 *  de entonces; sin esto el primer cambio daría un conflicto contra la propia escritura. Se adopta lo del
 *  servidor solo si su rev es mayor y no hay nada propio en juego (ni historia ni pendientes): si el
 *  usuario ya editó, su guardado traerá un conflicto normal. También vale tras un conflicto cuya recarga
 *  encuentra un rev más nuevo todavía. */
export function debeConciliar(a: { revServidor: number; revCola: number; hayHistoria: boolean; hayPendientes: boolean }): boolean {
  return a.revServidor > a.revCola && !a.hayHistoria && !a.hayPendientes
}

/** Tras un rechazo por bloqueo (spec §5.4): cada versión bloqueada en el servidor se toma del servidor;
 *  la ficha del proceso y la versión libre se quedan como estaban en la copia local (se pueden editar con
 *  la versión bloqueada). La existencia del To-Be la decide el servidor. `difiere`: la copia resultante no
 *  es la del servidor, así que hay que volver a guardarla. */
export function fusionarTrasBloqueo(local: ProcesoVista, servidor: ProcesoDoc, info: InfoVersiones): { proceso: ProcesoVista; difiere: boolean } {
  const loc = sinInfoDeVersiones(local)
  const asis = bloqueada(info.asis.estado) ? servidor.versiones.asis : loc.versiones.asis
  const st = servidor.versiones.tobe
  const tobe = st === null ? null : (!loc.versiones.tobe || (info.tobe !== null && bloqueada(info.tobe.estado)) ? st : loc.versiones.tobe)
  const doc: ProcesoDoc = { ...loc, versiones: { asis, tobe } }
  return { proceso: conInfoDeVersiones(doc, info), difiere: !mismoJson(doc, servidor) }
}

/* ---------- enlace: pestaña, subvista y versión en la URL ---------- */

export const PESTANAS = ['resumen', 'fases', 'actividades', 'diagrama', 'aprobacion'] as const
export type Pestana = typeof PESTANAS[number]
/** Las de Actividades (actividades.jsx:82). */
export const SUBVISTAS = ['listar', 'caracterizar', 'tabla'] as const
export type Subvista = typeof SUBVISTAS[number]
export interface Enlace { v: VersionId; tab: Pestana; sub: Subvista | null }

const uno = (x: string | string[] | undefined): string | undefined => (typeof x === 'string' ? x : undefined)
const de = <T extends string>(lista: readonly T[], x: string | undefined): T | null =>
  x !== undefined && (lista as readonly string[]).includes(x) ? (x as T) : null

/** `searchParams` de la página → enlace válido. Sin To-Be, `v=tobe` abre el As-Is. */
export function leerEnlace(sp: Record<string, string | string[] | undefined>, hayTobe: boolean): Enlace {
  return { v: hayTobe && uno(sp.v) === 'tobe' ? 'tobe' : 'asis', tab: de(PESTANAS, uno(sp.tab)) ?? 'resumen', sub: de(SUBVISTAS, uno(sp.sub)) }
}

/** El `?…` del enlace, sin lo que es por defecto: abrir el editor sin parámetros no reescribe la URL. */
export function buscarDeEnlace(e: Enlace): string {
  const q = new URLSearchParams()
  if (e.v !== 'asis') q.set('v', e.v)
  if (e.tab !== 'resumen') q.set('tab', e.tab)
  if (e.sub) q.set('sub', e.sub)
  const s = q.toString()
  return s ? '?' + s : ''
}
