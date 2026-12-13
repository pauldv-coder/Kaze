/* Lógica pura del editor de procesos (app/(app)/procesos/[id]/editor.tsx): lo que se puede probar sin
   navegador. Nada de Next, del DOM ni de `server-only`. */
import type { EstadoCola, MotivoError, ResultadoExclusivo } from '@/lib/captura/guardado'
import type { EntradaMapa } from '@/lib/captura/bpmn/generar'
import type { EstadoVersion, ProcesoDoc, ProcesoVista, Version, VersionId, VersionVista } from '@/lib/captura/tipos'
import type { ErrorVersion } from '@/lib/data/aprobaciones'
import { bloqueada, clonar, conInfoDeVersiones, leerNumero, leerTexto, mostrarTexto, relativo, sinInfoDeVersiones, tieneValor } from '@/lib/captura/modelo'
import { mismoJson } from '@/lib/captura/json'
import { leerDocumento, TOPES } from '@/lib/captura/documento'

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

/** La navegación de Next que llega como excepción: `redirect()` (la sesión caducada lleva a /login) y `notFound()`,
 *  por su `digest` (`NEXT_REDIRECT;…`, `NEXT_HTTP_ERROR_FALLBACK;…`). Se relanza para que Next navegue. Lo demás que no
 *  es un corte de red (un 5xx, una acción que el servidor ya no reconoce tras un despliegue) no se relanza: se dice
 *  (fix round 1 de la 7.2–7.4, A-M2). */
export function esNavegacionDeNext(e: unknown): boolean {
  if (typeof e !== 'object' || e === null || !('digest' in e)) return false
  const d = e.digest
  return typeof d === 'string' && (d.startsWith('NEXT_REDIRECT;') || d.startsWith('NEXT_HTTP_ERROR_FALLBACK;'))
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
 *  la cola la conserva hasta que el editor aplica la recarga del bloqueo (y la suelta con `descartar()`), y el
 *  servidor no la va a aceptar nunca: avisar por ella sería avisar por algo que no está (o pronto no estará) en pantalla. */
export function avisarAlSalir(e: EstadoCola, hayPendientes: boolean, hayBorrador = false): boolean {
  // `hayBorrador`: un campo con el foco tiene texto que aún no pasó por `cambiar` (Task 4.7b, ESCENARIOS N5).
  // No está en ninguna copia, tampoco en la de un bloqueo: Ctrl+W lo perdía sin avisar.
  return hayBorrador || (hayPendientes && !(e.estado === 'error' && e.motivo === 'bloqueada'))
}

/** Lo que mira `Entrada` en cada render para decidir si su borrador pasa al valor (spec §5.2). `ajeno` sube
 *  cada vez que el editor reemplaza el documento por el del servidor (conflicto, bloqueo, conciliación). */
export interface VistoEntrada { texto: string; foco: boolean; ajeno: number }

/** Sin foco, el borrador sigue al valor guardado. Con el foco, el valor cambia por el propio commit (Enter) y
 *  el borrador es del usuario; pero si cambió porque llegó un documento ajeno, el borrador pasa al valor
 *  nuevo: si no, al salir del campo haría commit de lo viejo y pisaría sin aviso el cambio de la otra persona.
 *  Lo que se compara es el valor del campo en la copia LOCAL de antes (con los cambios propios aún sin
 *  guardar, que el conflicto descarta, spec §5.3) contra el de la copia que llega; no contra lo que la otra
 *  persona escribió. Si ese valor no cambió, lo que se está escribiendo se conserva: su commit es un cambio
 *  sobre la copia vigente, no pisa nada. Si cambió (porque lo cambió la otra persona, o porque se descartó un
 *  cambio propio a ese campo), el borrador pasa al valor de la copia que llega (Task 4.7b). */
export function borradorSigueAlValor(antes: VistoEntrada, ahora: VistoEntrada): boolean {
  if (!ahora.foco) return antes.texto !== ahora.texto || antes.foco !== ahora.foco
  return antes.ajeno !== ahora.ajeno && antes.texto !== ahora.texto
}

/** Cómo lee `Entrada` lo escrito (ui.tsx): 'texto' (vacío = null), 'especial' («?» y «n/a» se entienden,
 *  sin espacios alrededor), 'numero'. */
export type ModoEntrada = 'texto' | 'especial' | 'numero'

/** Lo que `Entrada` muestra de un valor guardado. Un número en modo 'numero' va con coma decimal y SIN
 *  separador de miles: `mostrarTexto` (el del documento y el diagrama, para leer) da «1.234» en es-CO, y
 *  `leerNumero('1.234')` es 1,234: pasar por el campo reescribía 1234 como 1,234 sin escribir nada. Bug del
 *  prototipo (ui.jsx:12, mismo `mostrarTexto`); se corrige porque corrompe datos, no es un requisito del port. */
export function textoDeEntrada(modo: ModoEntrada, valor: unknown): string {
  if (modo === 'texto') return valor == null ? '' : String(valor)
  if (modo === 'numero' && typeof valor === 'number') return String(valor).replace('.', ',')
  return mostrarTexto(valor)
}

/** Lo que `Entrada` guarda de lo escrito. */
export function leerEntrada(modo: ModoEntrada, t: string): unknown {
  return modo === 'numero' ? leerNumero(t) : modo === 'especial' ? leerTexto(t) : String(t).trim() === '' ? null : String(t)
}

/** ¿El borrador dice algo distinto de lo guardado? Las DOS partes pasan por la misma lectura: comparar lo
 *  leído con el valor crudo daba «cambiado» con solo pasar por un campo vaciado (guardado como '', leído null)
 *  o por un «especial» guardado con espacios alrededor; cada salida del campo guardaba un cambio vacío (con su
 *  «Editó…» en la historia) y `beforeunload` avisaba sin que se hubiera escrito nada (revisión de la 4.7b). */
export function borradorCambiado(modo: ModoEntrada, draft: string, valor: unknown): boolean {
  return !mismoJson(leerEntrada(modo, draft), leerEntrada(modo, textoDeEntrada(modo, valor)))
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

/* ---------- un cambio del editor (`cambiar`), en lógica pura (fix round 1 de F5) ---------- */

export interface OpcionesPreparar {
  /** La ficha cambia aunque la versión esté bloqueada (app.jsx:101). */
  ficha?: boolean
  /** Tras aplicar el cambio, por qué no vale (un tope del documento), o null (Task 5.2: el lienzo). */
  rechazar?: (antes: VersionVista, despues: VersionVista) => string | null
  /** La copia sobre la que se pensó el cambio. Si la de trabajo ya es otra (se adoptó una del servidor en ese
   *  instante), no se aplica: el lienzo lee su mapa contra la copia de la que salió su diagrama. */
  esperado?: ProcesoVista
}
export type CambioPreparado = { ok: true; proceso: ProcesoVista } | { ok: false; aviso: string | null }

/** Copia `actual`, le aplica `fn` en la versión `v` y dice si el cambio entra (y el aviso si no). No toca `actual`. */
export function prepararCambio(actual: ProcesoVista, v: VersionId, fn: (p: ProcesoVista, m: VersionVista) => void, op: OpcionesPreparar): CambioPreparado {
  if (op.esperado && op.esperado !== actual) return { ok: false, aviso: null }
  const m0 = actual.versiones[v]
  if (!m0) return { ok: false, aviso: null }
  if (!op.ficha && bloqueada(m0.estado)) return { ok: false, aviso: avisoBloqueada(m0.estado) }
  const p = clonar(actual)
  const m = p.versiones[v]
  if (!m) return { ok: false, aviso: null }
  fn(p, m)
  const motivo = op.rechazar ? op.rechazar(m0, m) : null
  if (motivo) return { ok: false, aviso: /[.!?]$/.test(motivo) ? motivo : motivo + '.' }
  return { ok: true, proceso: p }
}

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

/* ---------- deshacer con versiones bloqueadas (Task 4.12) ---------- */

/** El estado de la primera versión bloqueada de `p` (As-Is antes que To-Be), o null. */
function estadoBloqueado(p: ProcesoVista): EstadoVersion | null {
  if (bloqueada(p.versiones.asis.estado)) return p.versiones.asis.estado
  const t = p.versiones.tobe
  return t && bloqueada(t.estado) ? t.estado : null
}

/** El estado de la versión bloqueada en `actual` que `destino` cambiaba (la que el paso saltado tocaba), o el de
 *  `estadoBloqueado`. Con el As-Is aprobado y el To-Be en revisión, un paso del To-Be avisa «en revisión». */
function estadoTocado(destino: ProcesoVista, actual: ProcesoVista): EstadoVersion | null {
  const d = sinInfoDeVersiones(destino).versiones, a = sinInfoDeVersiones(actual).versiones
  const { asis, tobe } = actual.versiones
  if (bloqueada(asis.estado) && !mismoJson(d.asis, a.asis)) return asis.estado
  if (tobe && bloqueada(tobe.estado) && !mismoJson(d.tobe, a.tobe)) return tobe.estado
  return estadoBloqueado(actual)
}

/** El destino de deshacer, rehacer o «Volver a antes» visto con lo vigente (`actual`). Número y estado de
 *  cada versión, y si existe el To-Be, los decide el servidor: salen de `actual`, nunca de la copia a la
 *  que se vuelve. Y una versión bloqueada en `actual` se queda exactamente como está. Sin esto, tras un
 *  bloqueo que no reinició la historia (enviar a revisión va por `exclusivo`), Ctrl+Z devolvía el As-Is
 *  anterior y con él su «Borrador»: la pantalla lo dejaba editar y el servidor respondía `bloqueada`. */
export function respetarBloqueo(destino: ProcesoVista, actual: ProcesoVista): ProcesoVista {
  const de = (a: VersionVista, d: VersionVista | null): VersionVista =>
    bloqueada(a.estado) || !d ? a : { ...d, numero: a.numero, estado: a.estado }
  const t = actual.versiones.tobe
  return { ...destino, versiones: { asis: de(actual.versiones.asis, destino.versiones.asis), tobe: t ? de(t, destino.versiones.tobe) : null } }
}

/** ¿`a` y `b` dicen lo mismo en lo que deshacer puede cambiar con `actual` a la vista? (Sin número ni
 *  estado, y sin las versiones bloqueadas en `actual`, que `respetarBloqueo` ya igualó.) */
function mismoEditable(a: ProcesoVista, b: ProcesoVista, actual: ProcesoVista): boolean {
  const libre = (p: ProcesoVista) => {
    const d = sinInfoDeVersiones(p)
    const t = actual.versiones.tobe
    return { ...d, versiones: { asis: bloqueada(actual.versiones.asis.estado) ? null : d.versiones.asis, tobe: t && bloqueada(t.estado) ? null : d.versiones.tobe } }
  }
  return mismoJson(libre(a), libre(b))
}

/** Lo que hace deshacer, rehacer o «Volver a antes» en el editor. `etiqueta`: se aplicó un paso. `bloqueo`:
 *  los pasos que quedaban solo tocaban una versión que ya no se edita (con ese estado), así que no se
 *  aplica nada; esos pasos salen de la historia (no se pueden deshacer, y quedarse impediría deshacer lo
 *  de debajo). null: no había nada. */
export type PasoEditor =
  | { historia: Historia<ProcesoVista>; etiqueta: string }
  | { historia: Historia<ProcesoVista>; bloqueo: EstadoVersion }
  | null

/** `deshacerUno` o `rehacerUno` con `respetarBloqueo`: los pasos que solo tocaban una versión bloqueada se
 *  saltan (y se quitan) hasta dar con uno que cambie algo. */
function pasoRespetando(h: Historia<ProcesoVista>, en: string, lado: 'pila' | 'rehacer'): PasoEditor {
  const bloqueo = estadoBloqueado(h.local)
  let tocado: EstadoVersion | null = null   // el de la versión que tocaba el primer paso saltado
  let actual = h
  for (;;) {
    const r = lado === 'pila' ? deshacerUno(actual, en) : rehacerUno(actual, en)
    if (!r) return bloqueo && actual !== h ? { historia: actual, bloqueo: tocado ?? bloqueo } : null
    const local = respetarBloqueo(r.historia.local, h.local)
    if (!bloqueo || !mismoEditable(local, h.local, h.local)) return { historia: { ...r.historia, local }, etiqueta: r.etiqueta }
    tocado ??= estadoTocado(r.historia.local, h.local)
    actual = { ...actual, [lado]: actual[lado].slice(0, -1) }
  }
}

/** Deshacer del editor (Ctrl+Z): nunca cruza lo que decide el servidor (`respetarBloqueo`). */
export const deshacerEnEditor = (h: Historia<ProcesoVista>, en: string): PasoEditor => pasoRespetando(h, en, 'pila')
/** Rehacer del editor (Ctrl+Y): igual que `deshacerEnEditor`. */
export const rehacerEnEditor = (h: Historia<ProcesoVista>, en: string): PasoEditor => pasoRespetando(h, en, 'rehacer')

/** «Volver a antes» del paso `i` del historial, con `respetarBloqueo`. Si con eso no cambia nada, no se
 *  apila un regreso vacío: es un `bloqueo`. */
export function volverAEnEditor(h: Historia<ProcesoVista>, i: number, en: string): PasoEditor {
  const r = volverA(h, i, en)
  if (!r) return null
  const local = respetarBloqueo(r.local, h.local)
  const bloqueo = estadoBloqueado(h.local)
  if (bloqueo && mismoEditable(local, h.local, h.local)) return { historia: h, bloqueo: estadoTocado(r.local, h.local) ?? bloqueo }
  return { historia: { ...r, local }, etiqueta: h.pila[i].etiqueta }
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

/** Un guardado rechazado con `estructura` porque el To-Be existe en el servidor y no en la copia local, o al
 *  revés (se creó y su recarga falló; revisión de la 4.12): lo que el servidor tiene manda sobre la
 *  existencia del To-Be, y el As-Is y la ficha locales se quedan (como tras un bloqueo, `fusionarTrasBloqueo`;
 *  también una versión bloqueada sale del servidor). Nunca se arma un To-Be local: `crearTobe` saca ids
 *  nuevos del As-Is GUARDADO. null si no hay desacuerdo sobre el To-Be (el `estructura` es por otra cosa). */
export function curarTobe(local: ProcesoVista, servidor: ProcesoDoc, info: InfoVersiones): { proceso: ProcesoVista; difiere: boolean } | null {
  if ((local.versiones.tobe === null) === (servidor.versiones.tobe === null)) return null
  return fusionarTrasBloqueo(local, servidor, info)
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

/** El enlace leído en el cliente, de `useSearchParams` (Task 4.7b): al volver con Atrás, Next restaura la
 *  página de su caché con el `searchParams` de la primera carga, pero la URL (y `useSearchParams`, que Next
 *  sigue al día con el `replaceState` nativo) tiene la pestaña y la versión de cuando se salió. Un parámetro
 *  repetido llega como lista, igual que al servidor, y no vale. */
export function enlaceDeBusqueda(sp: Pick<URLSearchParams, 'getAll'>, hayTobe: boolean): Enlace {
  // Solo las tres claves que importan: copiar todas a un objeto dejaría entrar `__proto__`.
  const de = (k: string): string | string[] | undefined => { const t = sp.getAll(k); return t.length === 0 ? undefined : t.length === 1 ? t[0] : t }
  return leerEnlace({ v: de('v'), tab: de('tab'), sub: de('sub') }, hayTobe)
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

/* ---------- Resumen (Task 4.7a) ---------- */

/** Qué se ve cuando un guardado da `estructura` por un campo que pasa de un tope (spec §5.3): el rótulo
 *  de la interfaz y el tope. `campo` va en el indicador («No se pudo guardar · «Alcance» pasa del tope»);
 *  `detalle`, en el aviso. */
export interface FueraDeTope { campo: string; detalle: string }

const ROTULOS_FICHA: Record<string, string> = {
  nombre: 'Nombre', dueno: 'Dueño del proceso', objetivo: 'Objetivo', disparador: 'Evento que lo inicia', inicio: 'Cómo inicia',
  alcance: 'Alcance', exclusiones: 'Exclusiones', resultados: 'Resultados posibles', cliente: 'Cliente o receptor del resultado',
  proveedores: 'Proveedores', departamentos: 'Departamentos', codigoDoc: 'Código del documento', referencias: 'Referencias',
  participantes: 'Contactos y RACI', numSiguiente: 'Contactos y RACI', sesiones: 'Sesiones de entrevista',
  preguntas: 'Preguntas para la próxima sesión',
}
/** Los `aria-label` de las tablas de tabs.jsx (contactos, referencias) y de la sesión. */
const ROTULOS_ELEMENTO: Record<string, [string, Record<string, string>]> = {
  participantes: ['del contacto', { nombre: 'Nombre', rol: 'Cargo', departamento: 'Área', correo: 'Correo' }],
  referencias: ['de la referencia', { codigo: 'Código', nombre: 'Referencia', enlace: 'Enlace' }],
  sesiones: ['de la sesión', { notas: 'Notas de la sesión', fecha: 'Fecha de la sesión', participantes: 'Participantes de la sesión' }],
}

function rotuloDe(ruta: string): string {
  const v = /^versiones\.(asis|tobe)\b/.exec(ruta)
  if (v) return 'un campo del ' + (v[1] === 'asis' ? 'As-Is' : 'To-Be')
  const el = /^(\w+)\[(\d+)\]\.(\w+)/.exec(ruta)
  if (el) {
    const n = Number(el[2]) + 1
    if (el[1] === 'preguntas') return 'la pregunta ' + n
    const def = Object.hasOwn(ROTULOS_ELEMENTO, el[1]) ? ROTULOS_ELEMENTO[el[1]] : undefined
    if (def && Object.hasOwn(def[1], el[3])) return '«' + def[1][el[3]] + '» ' + def[0] + ' ' + n
  }
  const raiz = /^(\w+)/.exec(ruta)?.[1] ?? ''
  return Object.hasOwn(ROTULOS_FICHA, raiz) ? '«' + ROTULOS_FICHA[raiz] + '»' : 'un campo del documento'
}

const MARCA_TOPE = ': fuera de tope'

/** El primer campo que pasa de un tope (`TOPES` de documento.ts), leído como lo lee el servidor al guardar
 *  (`documentoParaGuardar` → `leerDocumento`). null si nada pasa de un tope: un descarte de otro tipo no es
 *  cosa de la interfaz y se queda con el texto genérico. */
export function campoFueraDeTope(doc: ProcesoDoc): FueraDeTope | null {
  let crudo: unknown
  try { crudo = JSON.parse(JSON.stringify(doc)) } catch { return null }
  for (const d of leerDocumento(crudo).descartes) {
    const i = d.indexOf(MARCA_TOPE)
    if (i < 0) continue
    const campo = rotuloDe(d.slice(0, i))
    const m = /más de (\d+)( caracteres)?/.exec(d.slice(i))
    const tope = m ? ' (' + new Intl.NumberFormat('es-CO').format(Number(m[1])) + (m[2] ?? '') + ')' : ''
    return { campo, detalle: campo + ' pasa del tope' + tope }
  }
  return null
}

/** Pegar en un campo con `maxLength` (Task 4.13): ¿el navegador va a recortar lo pegado? Lo seleccionado se
 *  reemplaza; sin selección conocida (`null`, un input numérico) cuenta como el cursor al final. En un campo de una
 *  línea (`unaLinea`) el navegador quita los saltos de lo pegado: no cuentan (fix round 1). */
export function pegadoSeRecorta(a: { largo: number; desde: number | null; hasta: number | null; pegado: string; unaLinea: boolean; tope: number }): boolean {
  const seleccion = a.desde !== null && a.hasta !== null ? Math.max(0, a.hasta - a.desde) : 0
  const pegado = a.unaLinea ? a.pegado.replace(/[\r\n]/g, '') : a.pegado
  return a.largo - seleccion + pegado.length > a.tope
}

/** El aviso de un pegado recortado, con el nombre del campo (el rótulo o el `aria-label`). */
export function avisoPegadoRecortado(campo: string, tope: number): string {
  return (campo ? '«' + campo + '»' : 'Este campo') + ' admite hasta ' + new Intl.NumberFormat('es-CO').format(tope) + ' caracteres: se pegó solo el principio.'
}

/** Qué «agregar» de Resumen está al tope (spec §5.3: lo que el lector no admite, la interfaz no lo deja
 *  crear). El contacto, además, por su número: el nuevo toma `numSiguiente` y lo sube, y los dos tienen
 *  que seguir dentro de `TOPES.numContacto`. */
export function topesResumen(p: ProcesoDoc): { contacto: boolean; referencia: boolean; sesion: boolean; pregunta: boolean } {
  return {
    contacto: p.participantes.length >= TOPES.lista || p.numSiguiente >= TOPES.numContacto,
    referencia: p.referencias.length >= TOPES.lista,
    sesion: p.sesiones.length >= TOPES.lista,
    pregunta: p.preguntas.length >= TOPES.lista,
  }
}

/** `setLista` de tabs.jsx:26 (por línea o coma, recortado, sin vacíos), con el tope de cantidad: lo que
 *  pasa de `TOPES.lista` no entra, y `recortada` lo dice para avisar. */
export function listaDeTexto(v: unknown): { items: string[]; recortada: boolean } {
  const items = String(v || '').split(/\r?\n|,/).map(s => s.trim()).filter(Boolean)
  return items.length > TOPES.lista ? { items: items.slice(0, TOPES.lista), recortada: true } : { items, recortada: false }
}

/** Como `cambiarPrefijo` de lib/data/procesos.ts: recortado y en mayúsculas, de 2 a 4 letras o números.
 *  null si no vale (no se llama a la acción). */
export function normalizarPrefijo(t: string): string | null {
  const p = t.trim().toUpperCase()
  return /^[A-Z0-9]{2,4}$/.test(p) ? p : null
}
export const ERROR_PREFIJO = 'El prefijo lleva de 2 a 4 letras o números.'

/** La respuesta de `cambiarPrefijoAction` (ResultadoPrefijo | ErrorAccion), sin importar lib/data. */
export type RespuestaPrefijo = { ok: true; rev: number } | { ok: false; motivo: 'conflicto'; rev: number } | { ok: false; error: string }
/** `recargar`: traer lo del servidor (rev, documento, prefijo, solicitudes), porque el servidor pudo
 *  cambiar sin que la cola lo sepa. */
export type CambioPrefijo = { ok: true } | { ok: false; error: string; recargar: boolean }

/** Lo que ve el usuario tras `cola.exclusivo(rev => cambiarPrefijoAction(…, rev))` (spec §5.2, §5.6).
 *  `cola` es lo que devolvió `exclusivo`, o 'sin_red' si rechazó por un corte (en el vaciado o en la
 *  acción); `accion`, la respuesta de la acción si llegó a correr. */
export function leerCambioPrefijo(cola: ResultadoExclusivo | 'sin_red', accion: RespuestaPrefijo | undefined): CambioPrefijo {
  const SIN_RED = { ok: false, recargar: true, error: 'Sin conexión: el prefijo no se cambió. Vuelve a intentarlo cuando vuelva la conexión.' } as const
  if (cola === 'sin_red') return SIN_RED
  if (!cola.ok) {
    if (cola.motivo === 'sin_conexion') return SIN_RED
    // La cola ya trató el conflicto (alConflicto: lo vigente a la vista y su aviso).
    if (cola.motivo === 'conflicto') return { ok: false, recargar: false,
      error: 'El prefijo no se cambió: alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.' }
    return { ok: false, recargar: false, error: 'El prefijo no se cambió: tus cambios pendientes no se pudieron guardar (' + TEXTO_MOTIVO[cola.motivo] + ').' }
  }
  if (!accion) return { ok: false, recargar: true, error: 'El prefijo no se cambió: ' + TEXTO_MOTIVO.respuesta + '.' }
  if (accion.ok) return { ok: true }
  if ('motivo' in accion) return { ok: false, recargar: true, error: 'Alguien más actualizó este proceso: el prefijo no se cambió. Vuelve a intentarlo.' }
  return { ok: false, recargar: true, error: /[.!?]$/.test(accion.error) ? accion.error : accion.error + '.' }
}

/* ---------- To-Be y versión siguiente (Task 4.12) ---------- */

/** La respuesta de `crearTobeAction` / `crearVersionSiguienteAction`: el `ResultadoVersion` de
 *  lib/data/aprobaciones.ts (su `error` es un código) o el `ErrorAccion` de la acción (un mensaje). */
export type RespuestaVersion = { ok: true; numero: number; rev: number } | { ok: false; error: string }
/** `recargar`: traer lo del servidor, que pudo cambiar sin que la cola lo sepa. */
export type CambioVersion = { ok: true } | { ok: false; error: string; recargar: boolean }

/** 55P03: otra escritura del mismo proceso retuvo el bloqueo más de 2 s. Reintentable, sin recargar: no cambió nada. */
export const TEXTO_OCUPADO = 'Otra persona está actualizando este proceso en este momento. Vuelve a intentarlo en unos segundos.'

/** Cada código de las funciones (20260924000002 y `crearTobe`). Un Record: si la capa de datos suma uno,
 *  esto no compila hasta darle su texto. `que`: «el To-Be», «el As-Is v2»… */
const ERROR_VERSION: Record<ErrorVersion, (que: string) => { error: string; recargar: boolean }> = {
  ocupado: () => ({ error: TEXTO_OCUPADO, recargar: false }),
  rev: que => ({ error: 'Alguien más actualizó este proceso: no se creó ' + que + '. Vuelve a intentarlo.', recargar: true }),
  estado: que => ({ error: 'No se creó ' + que + ': la versión ya no está en revisión ni aprobada. Ves su estado actual.', recargar: true }),
  ya_existe: () => ({ error: 'El To-Be ya existe: ves el más reciente.', recargar: true }),
  no_existe: que => ({ error: 'No se creó ' + que + ': ' + TEXTO_MOTIVO.no_existe + '.', recargar: false }),
  documento: que => ({ error: 'No se creó ' + que + ': ' + TEXTO_MOTIVO.estructura + '.', recargar: false }),
  invalido: que => ({ error: 'No se creó ' + que + ': ' + TEXTO_MOTIVO.respuesta + '.', recargar: false }),
}
const esErrorVersion = (e: string): e is ErrorVersion => Object.hasOwn(ERROR_VERSION, e)

/** Lo que ve el usuario tras `cola.exclusivo(rev => crear…Action(…, rev))`, como `leerCambioPrefijo`.
 *  `cola`: lo que devolvió `exclusivo`, o 'sin_red' si rechazó por un corte (en el vaciado o en la
 *  acción, que pudo llegar a correr: por eso recarga); `accion`, la respuesta si la acción corrió. */
export function leerCambioVersion(cola: ResultadoExclusivo | 'sin_red', accion: RespuestaVersion | undefined, que: string): CambioVersion {
  const sinRed = { ok: false, recargar: true, error: 'Sin conexión: no se creó ' + que + '. Vuelve a intentarlo cuando vuelva la conexión.' } as const
  if (cola === 'sin_red') return sinRed
  if (!cola.ok) {
    if (cola.motivo === 'sin_conexion') return sinRed
    // La cola ya trató el conflicto (alConflicto: lo vigente a la vista y su aviso).
    if (cola.motivo === 'conflicto') return { ok: false, recargar: false,
      error: 'No se creó ' + que + ': alguien más actualizó este proceso mientras se guardaban tus cambios. Vuelve a intentarlo.' }
    return { ok: false, recargar: false, error: 'No se creó ' + que + ': tus cambios pendientes no se pudieron guardar (' + TEXTO_MOTIVO[cola.motivo] + ').' }
  }
  if (!accion) return { ok: false, recargar: true, error: 'No se creó ' + que + ': ' + TEXTO_MOTIVO.respuesta + '.' }
  if (accion.ok) return { ok: true }
  if (esErrorVersion(accion.error)) return { ok: false, ...ERROR_VERSION[accion.error](que) }
  return { ok: false, recargar: true, error: /[.!?]$/.test(accion.error) ? accion.error : accion.error + '.' }
}

/* ---------- renombrar en el diagrama (tabs.jsx:177-195) ---------- */

/** Renombrar en el diagrama cambia la captura: el diagrama nunca dice algo distinto de la ficha. Devuelve
 *  qué se renombró (para la etiqueta del deshacer) o null. La usa la pestaña Diagrama (5.2). Cambios
 *  frente al prototipo: el mapa se lee solo por clave propia (spec §5.3: un id «constructor» no es una
 *  entrada) y el texto se acota a `TOPES.texto` (un rótulo enorme dejaba el documento sin poder guardarse). */
export function aplicarNombre(p: Pick<ProcesoDoc, 'disparador' | 'nombre'>, m: Version, mapa: Record<string, EntradaMapa>,
  cambio: { id: string; texto?: unknown }, op: { numeros?: boolean }): string | null {
  const ref = Object.hasOwn(mapa, cambio.id) ? mapa[cambio.id] : undefined
  if (!ref) return null
  const t = String(cambio.texto || '').trim().slice(0, TOPES.texto)
  if (ref.tipo === 'actividad') { const a = m.actividades[ref.clave]; if (a && t) { a.nombre = op.numeros ? t.replace(/^\d+\.\s*/, '') : t; return 'la actividad' } }
  if (ref.tipo === 'decision') { const d = m.decisiones.find(x => x.clave === ref.clave); if (d && t) { d.pregunta = t; return 'la decisión' } }
  if (ref.tipo === 'salida') { const d = m.decisiones.find(x => x.clave === ref.decision); if (d && d.salidas[ref.indice]) { d.salidas[ref.indice].condicion = t; return 'la salida' } }
  if (ref.tipo === 'evento') { const a = m.actividades[ref.actividad]; const e = a && (a.eventos || []).find(x => x.id === ref.evento); if (e) { e.texto = t || null; return 'el evento' } }
  if (ref.tipo === 'inicio') { p.disparador = t; return 'el inicio' }
  if (ref.tipo === 'fase') { const f = m.fases.find(x => x.id === ref.id); if (f && t) { f.nombre = t; return 'la fase' } }
  if (ref.tipo === 'entregable') { const a = m.actividades[ref.clave]; if (a) { a.entregable = t || null; return 'el entregable' } }
  if (ref.tipo === 'proceso' && t) { p.nombre = t; return 'el proceso' }
  if (ref.tipo === 'carril' && t) {
    Object.values(m.actividades).forEach(a => { const r = tieneValor(a.responsable) ? String(a.responsable) : 'Sin responsable'; if (r === ref.rol) a.responsable = t })
    return 'el carril'
  }
  return null
}
