'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type * as React from 'react'
import { codigoActividad, numerarActividades, secuenciaActividades, type ActividadSecuenciada } from '@/lib/captura/secuencia'
import type { ActividadTablero, FaseTablero } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { limpiarLinea } from '@/lib/captura/listar'
import { ColumnaFase } from './columna-fase'
import { cx } from './cx'
import { TarjetaActividad } from './tarjeta-actividad'

/* Fase y actividad del tablero: las de `@/lib/captura/modelo` (lo que devuelve `fasesTablero`),
   que extienden `FaseEnTablero`/`ActividadEnFase` de `lib/captura/secuencia`. Son más anchas que las
   del `.d.ts` del DS (objetivo: string | null, estado: string) para aceptar el modelo tal cual. */
export type { ActividadTablero, FaseTablero }

/** Nombre del `.d.ts` del sistema de diseño para la fila de la secuencia: es la de `lib/captura`. */
export type PasoSecuencia = ActividadSecuenciada

export interface TableroFasesProps {
  /** Fases con sus actividades en orden. Si cambia desde fuera, el tablero lo adopta (tras soltar si hay un arrastre). */
  fases: FaseTablero[]
  /** Prefijo del número visible. Por defecto «ACT-». */
  prefijo?: string
  seleccionada?: string
  /** Clic fuera del nombre, Enter o «Ficha»: abre el detalle. */
  onSeleccionar?: (clave: string) => void
  /** Tras cada movimiento: tablero nuevo y secuencia numerada. */
  onCambio?: (fases: FaseTablero[], secuencia: PasoSecuencia[]) => void
  /** Paso «listar y agrupar»: tarjetas y columnas compactas. */
  compacto?: boolean
  /** Sin arrastre ni edición (versión en revisión o aprobada). */
  soloLectura?: boolean
  /** «+ Agregar actividad» al pie de cada columna; varias líneas pegadas = varias actividades. */
  onAgregar?: (faseId: string, nombres: string[]) => void
  /** Clic en el nombre o F2. */
  onRenombrar?: (clave: string, nombre: string) => void
  /** Suprimir sobre una tarjeta con foco. */
  onEliminar?: (clave: string) => void
  /** Columna «+ Nueva fase» antes de «Sin fase». */
  onNuevaFase?: (nombre: string) => void
  onRenombrarFase?: (id: string, nombre: string) => void
  /** Enlace «Objetivo y criterios» de cada fase. */
  onEditarFase?: (id: string) => void
  /** Topes del documento (spec §5.3, Task 4.9): con texto, «+ Agregar actividad» (`llenoActividades`) o
   *  «+ Nueva fase» (`llenoFases`) dejan de agregar y lo dicen en su `title`. Un campo que puede tener el foco no
   *  se apaga con `disabled` (al llenar el tope el foco caería al body): queda `readOnly` y `aria-disabled`. */
  llenoActividades?: string | null
  llenoFases?: string | null
}

/* Alta rápida al pie de una columna: Enter agrega y deja el cursor listo para la
   siguiente; pegar varias líneas crea una actividad por línea. */
function AltaEnColumna({ fase, onAgregar, lleno }: { fase: FaseTablero; onAgregar: (faseId: string, nombres: string[]) => void; lleno?: string | null }): React.ReactElement {
  const [t, setT] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  const idTope = useId()
  const agregar = (nombres: string[]) => {
    if (!nombres.length) return
    onAgregar(fase.id, nombres)
    setT('')
    setTimeout(() => { if (ref.current) ref.current.scrollIntoView({ block: 'nearest' }) }, 40)
  }
  return (
    <>
    <input ref={ref} className="kz-alta" value={t} placeholder="+ Agregar actividad" maxLength={TOPES.texto}
      readOnly={!!lleno} aria-disabled={lleno ? true : undefined} title={lleno || undefined} aria-describedby={lleno ? idTope : undefined}
      aria-label={'Agregar actividad en ' + fase.nombre} onChange={e => setT(e.target.value)}
      onKeyDown={e => {
        if (e.key === 'Enter') { e.preventDefault(); const v = limpiarLinea(t); if (v && !lleno) agregar([v]) }
        else if (e.key === 'Escape') { setT(''); e.currentTarget.blur() }
      }}
      onPaste={e => {
        const x = e.clipboardData.getData('text')
        if (lleno) { e.preventDefault(); return }
        if (/\r?\n/.test(x.trim())) { e.preventDefault(); agregar(x.split(/\r?\n/).map(limpiarLinea).filter(Boolean)) }
      }} />
    {lleno && <span id={idTope} className="kz-sr">{lleno}</span>}
    </>
  )
}

/* En el tope (`lleno`) el botón se apaga: con `aria-disabled` y no `disabled` (Task 4.13), así se puede enfocar, no abre
   el campo y dice por qué también al lector de pantalla (`aria-describedby`), no solo en el `title`. Si el campo estaba abierto (la fase que llenó el tope), sigue montado,
   con el foco y `readOnly`, y se cierra al salir como siempre. Desmontarlo dejaba el foco en el body y `abierta`
   en true: tras deshacer, el campo volvía a montarse con autoFocus y robaba el foco. */
function NuevaFase({ onCrear, lleno }: { onCrear: (nombre: string) => void; lleno?: string | null }): React.ReactElement {
  const [abierta, setAbierta] = useState(false)
  const [t, setT] = useState('')
  const idTope = useId()
  const nota = lleno ? <span id={idTope} className="kz-sr">{lleno}</span> : null
  if (!abierta) return <><button type="button" className="kz-phase-nueva" aria-disabled={lleno ? true : undefined} title={lleno || undefined} aria-describedby={lleno ? idTope : undefined} onClick={() => { if (!lleno) setAbierta(true) }}>+ Nueva fase</button>{nota}</>
  return (
    <div className="kz-phase-nueva kz-phase-nueva--abierta">
      <input className="kz-input" autoFocus value={t} placeholder="Nombre de la fase" aria-label="Nombre de la nueva fase" maxLength={TOPES.texto}
        readOnly={!!lleno} aria-disabled={lleno ? true : undefined} title={lleno || undefined} aria-describedby={lleno ? idTope : undefined}
        onChange={e => setT(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') { e.preventDefault(); const v = t.trim(); if (v && !lleno) { onCrear(v); setT('') } }
          else if (e.key === 'Escape') { setT(''); setAbierta(false) }
        }}
        onBlur={() => { if (!t.trim()) setAbierta(false) }} />
      <p className="kz-phase-nueva__ayuda">Enter la crea y deja lista la siguiente · Esc cierra</p>
      {nota}
    </div>
  )
}

const normalizarFases = (fs: FaseTablero[] | null | undefined): FaseTablero[] => (fs || []).map(f => ({ ...f, id: String(f.id), actividades: (f.actividades || []).slice() }))

/** ¿El objetivo del evento está dentro de algo que casa con `sel`? */
const dentroDe = (t: EventTarget | null, sel: string) => t instanceof Element && t.closest(sel) !== null

interface Destino { fase: string; indice: number }
interface Arrastre { clave: string; x: number; y: number; ancho: number; destino: Destino | null }
interface Pendiente { clave: string; x0: number; y0: number; dx: number; dy: number; ancho: number; activo: boolean; tipo: string; enNombre: boolean }
interface Logica { move: (e: PointerEvent) => void; up: (e: PointerEvent) => void; cancel: () => void }
interface Oyentes extends Logica { key: (e: KeyboardEvent) => void }

/* Quita los oyentes globales del arrastre. Se llama al soltar, al cancelar y al desmontar. */
function soltarOyentes(pendiente: React.RefObject<Pendiente | null>, o: Oyentes): void {
  pendiente.current = null
  window.removeEventListener('pointermove', o.move)
  window.removeEventListener('pointerup', o.up)
  window.removeEventListener('pointercancel', o.cancel)
  window.removeEventListener('keydown', o.key)
}

export function TableroFases({ fases: fasesProp, prefijo = 'ACT-', seleccionada, onSeleccionar, onCambio,
  compacto, soloLectura, onAgregar, onRenombrar, onEliminar, onNuevaFase, onRenombrarFase, onEditarFase, llenoActividades, llenoFases }: TableroFasesProps): React.ReactElement {
  const [fases, setFases] = useState(() => normalizarFases(fasesProp))
  const [drag, setDrag] = useState<Arrastre | null>(null)
  const [cambiadas, setCambiadas] = useState<Record<string, boolean>>({})
  const [aviso, setAviso] = useState('')
  const [editando, setEditando] = useState<string | null>(null)
  const [editandoFase, setEditandoFase] = useState<string | null>(null)
  // Última `fases` del consumidor que el tablero ya tuvo en cuenta.
  const [fuente, setFuente] = useState(fasesProp)
  const raiz = useRef<HTMLDivElement>(null)
  // Copia de `fases` para los manejadores (los globales del arrastre y los de teclado): se
  // escribe a la vez que se llama a setFases y, por si acaso, se sincroniza tras cada commit.
  const fasesRef = useRef(fases)
  const pendiente = useRef<Pendiente | null>(null)
  const enfocar = useRef<string | null>(null)
  const tipoPuntero = useRef('mouse')
  const idAyuda = 'kz-tablero-ayuda-' + useId()
  const renombra = !!onRenombrar && !soloLectura

  // Controlado: si el consumidor manda fases nuevas (alta, renombre, deshacer), se adoptan
  // antes de pintar, para que no parpadee el estado anterior. Con un arrastre en curso se
  // espera a soltar (lo resuelve `up`). Es el patrón de «ajustar el estado cuando cambia una
  // prop» durante el render, en lugar del useLayoutEffect del prototipo.
  if (fasesProp !== fuente && !drag) {
    setFuente(fasesProp)
    const prev = fases
    const sig = normalizarFases(fasesProp)
    const antes = numerarActividades(prev), despues = numerarActividades(sig)
    const habia: Record<string, boolean> = {}
    prev.forEach(f => f.actividades.forEach(a => { habia[a.clave] = true }))
    const ch: Record<string, boolean> = {}
    const nuevas: Array<{ a: ActividadTablero; f: FaseTablero }> = []
    sig.forEach(f => f.actividades.forEach(a => {
      if (!habia[a.clave]) nuevas.push({ a, f })
      if (antes[a.clave] !== despues[a.clave]) ch[a.clave] = true
    }))
    setFases(sig)
    if (Object.keys(ch).length) setCambiadas(ch)
    if (nuevas.length === 1) {
      const { a, f } = nuevas[0]
      const cod = codigoActividad(despues[a.clave], prefijo)
      setAviso('Agregada «' + a.nombre + '» en ' + f.nombre + (cod ? ': es ' + cod + '.' : '.'))
    } else if (nuevas.length > 1) setAviso('Agregadas ' + nuevas.length + ' actividades.')
  }

  useLayoutEffect(() => { fasesRef.current = fases }, [fases])

  const buscar = (clave: string, fs: FaseTablero[]) => {
    for (const f of fs) {
      const i = f.actividades.findIndex(a => a.clave === clave)
      if (i >= 0) return { fase: f.id, indice: i, act: f.actividades[i] }
    }
    return null
  }

  // indice: posición en la columna destino SIN contar la tarjeta que se mueve.
  // Devuelve si movió algo. No mueve si la tarjeta o la fase destino ya no existen (pudo
  // borrarlas el consumidor durante el arrastre): así nunca se pierde la tarjeta.
  const aplicar = (clave: string, faseDestino: string, indice: number): boolean => {
    const prev = fasesRef.current
    const o = buscar(clave, prev)
    if (!o) return false
    if (o.fase === faseDestino && o.indice === indice) return false
    if (!prev.some(f => f.id === faseDestino)) return false
    const sinElla = prev.map(f => f.id === o.fase ? { ...f, actividades: f.actividades.filter(a => a.clave !== clave) } : f)
    const sig = sinElla.map(f => {
      if (f.id !== faseDestino) return f
      const arr = f.actividades.slice()
      arr.splice(Math.max(0, Math.min(indice, arr.length)), 0, o.act)
      return { ...f, actividades: arr }
    })
    const antes = numerarActividades(prev), despues = numerarActividades(sig)
    const ch: Record<string, boolean> = {}
    Object.keys(Object.assign({}, antes, despues)).forEach(k => { if (antes[k] !== despues[k]) ch[k] = true })
    fasesRef.current = sig
    setFases(sig)
    setCambiadas(ch)
    const fd = sig.find(f => f.id === faseDestino)
    if (!fd) return true
    const pos = fd.actividades.findIndex(a => a.clave === clave) + 1
    const cod = codigoActividad(despues[clave], prefijo)
    setAviso('«' + o.act.nombre + '» movida a ' + fd.nombre + ', posición ' + pos + ' de ' + fd.actividades.length + '. ' +
      (cod ? 'Ahora es ' + cod + '.' : 'Queda sin número.'))
    enfocar.current = clave
    if (onCambio) onCambio(sig, secuenciaActividades(sig, prefijo))
    return true
  }

  const destinoEn = (x: number, y: number, clave: string): Destino | null => {
    if (!raiz.current) return null
    const cols = Array.from(raiz.current.querySelectorAll<HTMLElement>('[data-fase]'))
    let mejor: HTMLElement | null = null, dist = Infinity
    for (const c of cols) {
      const r = c.getBoundingClientRect()
      const d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0
      if (d < dist) { dist = d; mejor = c }
    }
    if (!mejor) return null
    let indice = 0
    for (const el of Array.from(mejor.querySelectorAll<HTMLElement>('[data-clave]'))) {
      if (el.getAttribute('data-clave') === clave) continue
      const r = el.getBoundingClientRect()
      if (y > r.top + r.height / 2) indice += 1
    }
    return { fase: mejor.getAttribute('data-fase') ?? '', indice }
  }

  // Clic sin arrastre: sobre el nombre lo corrige; en el resto de la tarjeta abre su ficha.
  const tocar = (clave: string, enNombre: boolean) => {
    if (enNombre && onRenombrar && !soloLectura) setEditando(clave)
    else if (onSeleccionar) onSeleccionar(clave)
  }

  // Los oyentes globales son estables (los mismos al añadir y al quitar) y delegan en la
  // lógica del último render, que se publica en `logica` tras cada commit.
  const logica = useRef<Logica | null>(null)
  const [oyentes] = useState<Oyentes>(() => ({
    move: e => { if (logica.current) logica.current.move(e) },
    up: e => { if (logica.current) logica.current.up(e) },
    cancel: () => { if (logica.current) logica.current.cancel() },
    key: e => { if (e.key === 'Escape' && logica.current) logica.current.cancel() },
  }))
  const move = (e: PointerEvent) => {
    const p = pendiente.current
    if (!p) return
    if (!p.activo) {
      if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 4) return
      p.activo = true
    }
    e.preventDefault()
    const b = raiz.current
    if (b) {
      const r = b.getBoundingClientRect()
      if (e.clientX > r.right - 48) b.scrollLeft += 16
      else if (e.clientX < r.left + 48) b.scrollLeft -= 16
    }
    setDrag({ clave: p.clave, x: e.clientX - p.dx, y: e.clientY - p.dy, ancho: p.ancho, destino: destinoEn(e.clientX, e.clientY, p.clave) })
  }
  const up = (e: PointerEvent) => {
    const p = pendiente.current
    soltarOyentes(pendiente, oyentes)
    if (!p) return
    setDrag(null)
    if (p.activo) {
      // Lo que el consumidor mandó durante el arrastre se adopta ANTES de aplicar el movimiento,
      // que parte de ahí (en el prototipo partía del estado de antes del arrastre: soltar en otra
      // columna pisaba el cambio externo con onCambio, y soltar en el mismo sitio dejaba el
      // tablero desfasado). Si no hay movimiento, se pintan las fases del consumidor.
      const externo = fasesProp !== fuente
      setFuente(fasesProp)
      if (externo) fasesRef.current = normalizarFases(fasesProp)
      const d = destinoEn(e.clientX, e.clientY, p.clave)
      const movio = d ? aplicar(p.clave, d.fase, d.indice) : false
      if (!movio && (externo || !d)) { const sig = externo ? fasesRef.current : normalizarFases(fasesProp); fasesRef.current = sig; setFases(sig) }
    } else if (p.tipo !== 'touch') {
      tocar(p.clave, p.enNombre)
    }
  }
  const cancel = () => { soltarOyentes(pendiente, oyentes); setDrag(null) }
  useLayoutEffect(() => { logica.current = { move, up, cancel } })
  // Un arrastre a medias no deja oyentes vivos si el tablero se desmonta.
  useEffect(() => () => soltarOyentes(pendiente, oyentes), [oyentes])

  const alPresionar = (e: React.PointerEvent<HTMLDivElement>, clave: string) => {
    tipoPuntero.current = e.pointerType || 'mouse'
    if (soloLectura) return
    if (e.button != null && e.button !== 0) return
    if (dentroDe(e.target, 'input, textarea, select, button, a')) return
    if (e.pointerType === 'touch' && !dentroDe(e.target, '.kz-grip')) return
    const r = e.currentTarget.getBoundingClientRect()
    pendiente.current = { clave, x0: e.clientX, y0: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, ancho: r.width, activo: false,
      tipo: e.pointerType, enNombre: dentroDe(e.target, '[data-kz-nombre]') }
    window.addEventListener('pointermove', oyentes.move)
    window.addEventListener('pointerup', oyentes.up)
    window.addEventListener('pointercancel', oyentes.cancel)
    window.addEventListener('keydown', oyentes.key)
  }
  // En pantallas táctiles el toque (sin arrastrar desde el asa) llega como clic.
  const alClic = (e: React.MouseEvent<HTMLDivElement>, clave: string) => {
    if (tipoPuntero.current !== 'touch' && !soloLectura) return
    if (dentroDe(e.target, 'input, textarea, select, button, a, .kz-grip')) return
    tocar(clave, dentroDe(e.target, '[data-kz-nombre]'))
  }

  const vecina = (clave: string) => {
    const o = buscar(clave, fasesRef.current)
    if (!o) return null
    const fase = fasesRef.current.find(f => f.id === o.fase)
    if (!fase) return null
    const lista = fase.actividades
    const v = lista[o.indice + 1] || lista[o.indice - 1]
    return v ? v.clave : null
  }

  const alTeclado = (e: React.KeyboardEvent<HTMLDivElement>, clave: string) => {
    if (e.target !== e.currentTarget) return
    if (!e.altKey || soloLectura) {
      if ((e.key === 'Enter' || e.key === ' ') && onSeleccionar) { e.preventDefault(); onSeleccionar(clave) }
      else if (soloLectura) return
      else if (e.key === 'F2' && renombra) { e.preventDefault(); setEditando(clave) }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && onEliminar) { e.preventDefault(); enfocar.current = vecina(clave); onEliminar(clave) }
      return
    }
    const fs = fasesRef.current
    const o = buscar(clave, fs)
    if (!o) return
    const fi = fs.findIndex(f => f.id === o.fase)
    let d: [string, number] | null = null
    if (e.key === 'ArrowUp' && o.indice > 0) d = [o.fase, o.indice - 1]
    else if (e.key === 'ArrowDown' && o.indice < fs[fi].actividades.length - 1) d = [o.fase, o.indice + 1]
    else if (e.key === 'ArrowLeft' && fi > 0) d = [fs[fi - 1].id, Math.min(o.indice, fs[fi - 1].actividades.length)]
    else if (e.key === 'ArrowRight' && fi < fs.length - 1) d = [fs[fi + 1].id, Math.min(o.indice, fs[fi + 1].actividades.length)]
    if (d) { e.preventDefault(); aplicar(clave, d[0], d[1]) }
  }

  useEffect(() => {
    if (!Object.keys(cambiadas).length) return undefined
    const t = setTimeout(() => setCambiadas({}), 1400)
    return () => clearTimeout(t)
  }, [cambiadas])

  useEffect(() => {
    if (!enfocar.current || !raiz.current) return
    const k = enfocar.current
    const el = Array.from(raiz.current.querySelectorAll<HTMLElement>('[data-clave]')).find(n => n.getAttribute('data-clave') === k)
    if (el) { enfocar.current = null; el.focus({ preventScroll: false }) }
  })

  const numeros = numerarActividades(fases)
  let nFase = 0
  const arrastrada = drag ? buscar(drag.clave, fases) : null
  const iSinFase = fases.findIndex(f => f.sinFase)
  const botonFase = onNuevaFase && !soloLectura ? <NuevaFase key="__kz-nueva-fase" onCrear={onNuevaFase} lleno={llenoFases} /> : null
  const columnas: React.ReactElement[] = []

  fases.forEach((f, fi) => {
    if (fi === iSinFase && botonFase) columnas.push(botonFase)
    if (!f.sinFase) nFase += 1
    const destino = drag && drag.destino && drag.destino.fase === f.id ? drag.destino : null
    const esDestino = !!destino
    const hijos: React.ReactElement[] = []
    let i = 0
    f.actividades.forEach(a => {
      const esOrigen = !!(drag && drag.clave === a.clave)
      if (destino && !esOrigen && destino.indice === i) hijos.push(<div key="__kz-drop" className="kz-drop" aria-hidden="true" />)
      const cod = f.sinFase ? null : codigoActividad(numeros[a.clave], prefijo)
      hijos.push(
        <TarjetaActividad key={a.clave} nombre={a.nombre} responsable={a.responsable} entregable={a.entregable} estado={a.estado}
          codigo={cod} compacto={compacto}
          data-clave={a.clave} tabIndex={0} role="listitem"
          aria-roledescription={soloLectura ? undefined : 'actividad arrastrable'} aria-describedby={idAyuda}
          aria-label={(cod || 'Sin número') + ': ' + a.nombre + ', ' + (f.sinFase ? 'sin fase' : 'fase ' + f.nombre)}
          aria-current={a.clave === seleccionada ? 'true' : undefined}
          arrastrable={!soloLectura} origen={esOrigen} renumerada={!!cambiadas[a.clave]} seleccionada={a.clave === seleccionada}
          renombrable={renombra} renombrando={renombra && editando === a.clave}
          onRenombrar={v => { setEditando(null); enfocar.current = a.clave; if (onRenombrar) onRenombrar(a.clave, v) }}
          onCancelarRenombrar={() => { setEditando(null); enfocar.current = a.clave }}
          onAbrir={compacto && onSeleccionar ? () => onSeleccionar(a.clave) : undefined}
          onPointerDown={e => alPresionar(e, a.clave)} onClick={e => alClic(e, a.clave)} onKeyDown={e => alTeclado(e, a.clave)} />
      )
      if (!esOrigen) i += 1
    })
    if (destino && destino.indice >= i) hijos.push(<div key="__kz-drop" className="kz-drop" aria-hidden="true" />)
    columnas.push(
      <ColumnaFase key={f.id} data-fase={f.id} nombre={f.nombre} numero={f.sinFase ? undefined : nFase}
        objetivo={f.objetivo} entrada={f.entrada} entregables={f.entregables} salida={f.salida}
        sinFase={f.sinFase} destino={esDestino} actividades={f.actividades} compacta={compacto}
        renombrando={!soloLectura && editandoFase === f.id}
        onPedirRenombrar={onRenombrarFase && !soloLectura ? () => setEditandoFase(f.id) : undefined}
        onRenombrar={v => { setEditandoFase(null); if (onRenombrarFase) onRenombrarFase(f.id, v) }}
        onCancelarRenombrar={() => setEditandoFase(null)}
        onEditar={onEditarFase ? () => onEditarFase(f.id) : undefined}
        pie={onAgregar && !soloLectura ? <AltaEnColumna fase={f} onAgregar={onAgregar} lleno={llenoActividades} /> : null}>
        {hijos.length ? hijos : null}
      </ColumnaFase>
    )
  })
  if (iSinFase < 0 && botonFase) columnas.push(botonFase)

  return (
    <div className={cx('kz-board', compacto && 'kz-board--compacto', soloLectura && 'kz-board--lectura', drag && 'kz-board--drag')} ref={raiz}>
      {columnas}
      {drag && arrastrada && (
        <div className="kz-ghost" style={{ left: drag.x, top: drag.y, width: drag.ancho }} aria-hidden="true">
          <TarjetaActividad nombre={arrastrada.act.nombre} responsable={arrastrada.act.responsable} entregable={arrastrada.act.entregable} estado={arrastrada.act.estado} arrastrable arrastrando
            compacto={compacto} codigo={codigoActividad(numeros[drag.clave], prefijo)} />
        </div>
      )}
      <p id={idAyuda} className="kz-sr">{soloLectura ? 'Solo lectura. Enter abre la ficha.' : 'Alt y flechas arriba o abajo cambian el orden dentro de la fase; Alt y flechas izquierda o derecha la pasan a la fase vecina. Enter abre la ficha' + (renombra ? '; F2 corrige el nombre' : '') + (onEliminar ? '; Suprimir la elimina' : '') + '.'}</p>
      <div className="kz-sr" role="status" aria-live="polite">{aviso}</div>
    </div>
  )
}
