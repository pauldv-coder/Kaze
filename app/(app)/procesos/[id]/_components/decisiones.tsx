'use client'

/* Decisiones: viven al final de la ficha de su actividad de origen. Las que perdieron su origen (se borró la
   actividad o nunca se dijo) se ubican desde «Decisiones por ubicar». Port de
   reference/captura/prototipo/src/decisiones.jsx completo, sin cambiar textos, orden ni comportamiento. Cambios:
   - Topes del documento (spec §5.3): con `TOPES.decisiones` en la versión, «+ Agregar decisión» se apaga; con
     `TOPES.salidasPorDecision` salidas, «+ Salida». Se apagan con `aria-disabled` y no con `disabled` (el que
     llena el tope conserva el foco, como en la 4.9) y su `title` nombra la lista. Los textos llevan `maxLength`
     (Entrada y Campo lo ponen).
   - El foco: el editor abre con el foco en «¿Qué se decide?» (o donde lo pida `foco`, como en el prototipo), y
     al cerrarlo vuelve a «Editar» (el de la decisión recién guardada, si era nueva) o, si se canceló una nueva, a
     «+ Agregar decisión». En el prototipo caía al `body`. Igual al eliminar o descartar una decisión (Task 4.13): el
     foco va al «Editar» de la que queda en su lugar o a «+ Agregar decisión»; cancelar la confirmación lo devuelve a
     «Eliminar decisión» (también en «Decisión por ubicar»).
   - «Mantener así» deja en `aceptados` solo lo que la revisión aún reporta, sin repetir (`aceptadosAlMantener`):
     el prototipo concatenaba, y los ids viejos de cada renumeración se acumulaban hasta pasar del tope.
   - «Propuesta por la IA» sin «, a partir de: …»: `Decision` no tiene `evidencia` (tipos.ts; el lector del documento
     la descarta), así que esa rama del prototipo no puede darse. La IA no está en esta fase. */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Boton, TarjetaDecision } from '@/components/kaze'
import { clonar, faseDe, nuevaDecision, secuencia } from '@/lib/captura/modelo'
import { aceptadosAlMantener, topeDecisiones, topeSalidas } from '@/lib/captura/ficha'
import type { ActividadSecuenciada } from '@/lib/captura/secuencia'
import type { Decision, VersionVista } from '@/lib/captura/tipos'
import type { Cambiar } from '../editor'
import { Aviso, BotonTope, Campo, Confirmar, Entrada } from './ui'

const TIPOS: [string, string][] = [['exclusiva', 'Solo uno de los caminos'], ['inclusiva', 'Uno o varios, según el caso'], ['paralela', 'Todos a la vez']]
const CLASES: [string, string][] = [['', 'Normal'], ['retrabajo', 'Retrabajo'], ['rechazo', 'Rechazo'], ['cancelacion', 'Cancelación'], ['excepcion', 'Excepción']]

const texto = (v: unknown): string => (typeof v === 'string' ? v : '')

interface EditorDecisionProps {
  inicial: Decision; seq: ActividadSecuenciada[]; onGuardar: (d: Decision) => void; onCancelar: () => void
  foco?: string; idp?: string
}

export function EditorDecision({ inicial, seq, onGuardar, onCancelar, foco, idp = 'ed' }: EditorDecisionProps) {
  const [d, setD] = useState<Decision>(() => clonar(inicial))
  const [error, setError] = useState('')
  const upd = (fn: (x: Decision) => void) => setD(x => { const y = clonar(x); fn(y); return y })
  const opcionesAct = seq.map(s => <option key={s.clave} value={s.clave}>{(s.codigo || 'Sin fase') + ' · ' + s.nombre}</option>)
  const id = (x: string) => idp + '-' + x
  const raiz = useRef<HTMLFormElement>(null)
  // Tras «Quitar» una salida (fix round 1): el «Quitar» de la que ocupa su lugar, o «+ Salida» si no queda ninguna después.
  const trasQuitar = useRef<number | null>(null)
  useLayoutEffect(() => {
    const i = trasQuitar.current
    const caja = raiz.current
    if (i === null || !caja) return
    trasQuitar.current = null
    const quitar = Array.from(caja.querySelectorAll<HTMLButtonElement>('table.salidas tbody button')).filter(b => b.textContent === 'Quitar')
    const destino = quitar[i] ?? Array.from(caja.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === '+ Salida')
    destino?.focus()
  })
  // Sin `foco` (abrir para agregar o «Editar»), a la pregunta; con él, lo enfoca el `autoFocus` de su campo.
  useEffect(() => {
    if (!foco) raiz.current?.querySelector<HTMLElement>('[id="' + id('preg') + '"]')?.focus()
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const tope = topeSalidas(d)
  const guardar = (e: FormEvent) => {
    e.preventDefault()
    if (!String(d.pregunta || '').trim()) { setError('Escribe la pregunta que se decide.'); return }
    if (!d.salidas.length) { setError('Agrega al menos una salida.'); return }
    onGuardar(d)
  }
  return (
    <form ref={raiz} className="editor-dec" onSubmit={guardar} aria-label="Editar decisión">
      <Campo id={id('preg')} etiqueta="¿Qué se decide?" modo="texto" tri={false} valor={d.pregunta || null} onCommit={v => upd(x => { x.pregunta = texto(v) })} ayuda="En palabras del entrevistado: «¿La solicitud está completa?»" />
      <div className="rejilla-2">
        <div className="campo"><label className="campo__rot" htmlFor={id('orig')}>¿Después de qué actividad?</label>
          <select id={id('orig')} className="kz-input" autoFocus={foco === 'origen'} value={d.origen || ''} onChange={e => upd(x => { x.origen = e.target.value || null })}><option value="">Aún no se sabe</option>{opcionesAct}</select></div>
        <Campo id={id('dec')} etiqueta="¿Quién o qué sistema decide?" valor={d.decide} onCommit={v => upd(x => { x.decide = typeof v === 'string' ? v : null })} />
      </div>
      <fieldset className="campo tipo-dec"><legend className="campo__rot">¿Qué puede pasar?</legend>
        {TIPOS.map(t => <label key={t[0]} className="check"><input type="radio" name={id('tipo')} checked={d.tipo === t[0]} onChange={() => upd(x => { x.tipo = t[0] })} /> {t[1]}</label>)}
      </fieldset>
      <div className="campo">
        <span className="campo__rot">Salidas</span>
        <div className="tabla-scroll"><table className="lista-simple salidas">
          <thead><tr><th>Si…</th><th>entonces sigue</th><th>Tipo</th>{d.tipo !== 'paralela' && <th>Por defecto</th>}<th><span className="kz-sr">Quitar</span></th></tr></thead>
          <tbody>{d.salidas.map((s, i) => (
            <tr key={i}>
              <td><Entrada id={id('c' + i)} aria-label="Condición" className="kz-input" valor={s.condicion || null} autoFocus={foco === 'salida' + i} onCommit={v => upd(x => { x.salidas[i].condicion = texto(v) })} placeholder="Está completa" /></td>
              <td><select id={id('d' + i)} aria-label="Siguiente actividad" className="kz-input" value={s.destino || ''} onChange={e => upd(x => { x.salidas[i].destino = e.target.value || null })}>
                <option value="">Aún no se sabe</option>{opcionesAct}<option value="__fin">Termina el proceso</option></select></td>
              <td><select id={id('k' + i)} aria-label="Tipo de salida" className="kz-input" value={s.clase || ''} onChange={e => upd(x => { x.salidas[i].clase = e.target.value || null })}>{CLASES.map(c => <option key={c[0]} value={c[0]}>{c[1]}</option>)}</select></td>
              {d.tipo !== 'paralela' && <td className="centro"><input type="radio" name={id('def')} aria-label="Salida por defecto" checked={!!s.porDefecto} onChange={() => upd(x => { x.salidas.forEach((y, j) => { y.porDefecto = j === i }) })} /></td>}
              <td><button type="button" className="kz-link" onClick={() => { trasQuitar.current = i; upd(x => { x.salidas.splice(i, 1) }) }}>Quitar</button></td>
            </tr>
          ))}</tbody>
        </table></div>
        <div><BotonTope tamano="sm" type="button" tope={tope}
          onClick={() => upd(x => { x.salidas.push({ condicion: '', destino: null, porDefecto: false, clase: null }) })}>+ Salida</BotonTope></div>
      </div>
      <div className="segmento" role="group" aria-label="Estado de confirmación">
        <button type="button" aria-pressed={d.estado !== 'pregunta'} onClick={() => upd(x => { x.estado = 'confirmado' })}>Confirmada</button>
        <button type="button" aria-pressed={d.estado === 'pregunta'} onClick={() => upd(x => { x.estado = 'pregunta' })}>Pregunta abierta</button>
      </div>
      {error && <p className="kz-field__error">{error}</p>}
      <div className="kz-row"><Boton variante="primario" type="submit">Guardar decisión</Boton><Boton type="button" onClick={onCancelar}>Cancelar</Boton></div>
    </form>
  )
}

function guardarDecision(cambiar: Cambiar, d: Decision, nueva: boolean) {
  cambiar(nueva ? 'Agregó la decisión «' + d.pregunta + '»' : 'Editó la decisión «' + d.pregunta + '»', (_p, m) => {
    const f = d.origen ? faseDe(m, d.origen) : null
    const limpio: Decision = Object.assign(clonar(d), { contexto: { faseOrigen: f ? f.id : null }, aceptados: [], estado: d.estado === 'sugerencia' ? 'confirmado' : d.estado })
    const i = m.decisiones.findIndex(x => x.clave === d.clave)
    if (i >= 0) m.decisiones[i] = limpio; else m.decisiones.push(limpio)
  })
}

/** Lo que se está editando: la decisión nueva (`__nueva`, con su borrador) o una existente, y dónde va el foco. */
interface Edicion { clave: string; d?: Decision; foco?: string }

interface ItemDecisionProps {
  d: Decision; seq: ActividadSecuenciada[]; bloq: boolean; cambiar: Cambiar; editando: Edicion | null
  onEditar: (op: { foco?: string }) => void; onFinEdicion: () => void; idp: string
  /** Se va a eliminar (o descartar): quien la lista decide a dónde va el foco. */
  onEliminada: () => void
}

/* Una decisión con sus acciones: aceptar si la sugirió la IA, revisar, editar, eliminar. */
function ItemDecision({ d, seq, bloq, cambiar, editando, onEditar, onFinEdicion, onEliminada, idp }: ItemDecisionProps) {
  const [borrar, setBorrar] = useState(false)
  // Cancelar la confirmación devuelve el foco a «Eliminar decisión» (Task 4.13): el «Cancelar» que lo tenía se va.
  const volverAEliminar = useRef(false)
  const caja = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!volverAEliminar.current) return
    volverAEliminar.current = false
    Array.from(caja.current?.querySelectorAll<HTMLButtonElement>('button') ?? []).find(b => b.textContent === 'Eliminar decisión')?.focus()
  })
  const upd = (et: string, fn: (x: Decision, m: VersionVista) => void) => cambiar(et, (_p, m) => { const x = m.decisiones.find(y => y.clave === d.clave); if (x) fn(x, m) })
  if (editando) {
    return <EditorDecision idp={idp} inicial={d} seq={seq} foco={editando.foco}
      onGuardar={x => { guardarDecision(cambiar, x, false); onFinEdicion() }} onCancelar={onFinEdicion} />
  }
  return (
    <div className="dec-item" data-decision={d.clave} ref={caja}>
      {d.estado === 'sugerencia' && (
        <Aviso tono="ia" acciones={!bloq && [<Boton key="a" tamano="sm" variante="primario" onClick={() => upd('Aceptó la decisión sugerida', (x, m) => { x.estado = 'confirmado'; const f = x.origen ? faseDe(m, x.origen) : null; x.contexto = { faseOrigen: f ? f.id : null } })}>Aceptar</Boton>,
          <Boton key="d" tamano="sm" variante="destructivo" onClick={() => { onEliminada(); cambiar('Descartó una decisión sugerida', (_p, m) => { m.decisiones = m.decisiones.filter(x => x.clave !== d.clave) }) }}>Descartar</Boton>]}>
          Propuesta por la IA.
        </Aviso>
      )}
      {borrar && <Confirmar texto={'¿Eliminar la decisión «' + d.pregunta + '»?'}
        onSi={() => { onEliminada(); cambiar('Eliminó la decisión «' + d.pregunta + '»', (_p, m) => { m.decisiones = m.decisiones.filter(x => x.clave !== d.clave) }); setBorrar(false) }}
        onNo={() => { volverAEliminar.current = true; setBorrar(false) }} />}
      <TarjetaDecision {...d} estado={d.estado === 'sugerencia' ? 'sugerencia' : d.estado} secuencia={seq}
        onEditar={bloq ? undefined : () => onEditar({})}
        onMantener={bloq ? undefined : ids => upd('Mantuvo la decisión «' + d.pregunta + '»', (x, m) => { x.aceptados = aceptadosAlMantener(x, secuencia(m), ids) })}
        onReasignarOrigen={bloq ? undefined : () => onEditar({ foco: 'origen' })}
        onEliminar={bloq ? undefined : () => setBorrar(true)}
        onMarcarRetrabajo={bloq ? undefined : i => upd('Marcó un retrabajo en «' + d.pregunta + '»', x => { x.salidas[i].clase = 'retrabajo' })}
        onCambiarDestino={bloq ? undefined : i => onEditar({ foco: 'salida' + i })} />
    </div>
  )
}

/** Al cerrar el editor, el foco va al «Editar» de la decisión que se editaba; si era una nueva, al de la que
 *  se acaba de guardar (con la clave de su borrador), y si se canceló, a «+ Agregar decisión», que vuelve a
 *  estar (revisión de la 4.10: tras guardar una nueva, «+ Agregar decisión» ya no existe y el foco caía al
 *  `body`). */
function useFocoAlCerrar(edit: Edicion | null) {
  const raiz = useRef<HTMLDivElement>(null)
  const previa = useRef<{ clave: string; nueva: boolean } | null>(null)
  useEffect(() => {
    const cerrada = previa.current
    previa.current = edit ? { clave: edit.clave === '__nueva' && edit.d ? edit.d.clave : edit.clave, nueva: edit.clave === '__nueva' } : null
    const caja = raiz.current
    if (edit || !cerrada || !caja) return
    const boton = (sel: string, texto: string) => {
      const zona = caja.querySelector(sel)
      return zona ? Array.from(zona.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === texto) : undefined
    }
    const destino = boton('[data-decision="' + CSS.escape(cerrada.clave) + '"]', 'Editar') ?? (cerrada.nueva ? boton('.dec-vacia', '+ Agregar decisión') : undefined)
    destino?.focus()
  }, [edit])
  return raiz
}

interface DecisionesDeActividadProps { modelo: VersionVista; clave: string; bloq: boolean; cambiar: Cambiar }

/* Sección «Decisión» de la ficha: lo que pasa cuando el camino se divide después de la actividad. */
export function DecisionesDeActividad({ modelo, clave, bloq, cambiar }: DecisionesDeActividadProps) {
  const seq = secuencia(modelo)
  const lista = modelo.decisiones.filter(d => d.origen === clave)
  const [edit, setEdit] = useState<Edicion | null>(null)
  const raiz = useFocoAlCerrar(edit)
  const tope = topeDecisiones(modelo)
  // Tras eliminar o descartar una: el «Editar» de la que ocupa su lugar (o la anterior), o «+ Agregar decisión».
  const trasEliminar = useRef<number | null>(null)
  useLayoutEffect(() => {
    const i = trasEliminar.current
    const caja = raiz.current
    if (i === null || !caja) return
    trasEliminar.current = null
    const items = caja.querySelectorAll<HTMLElement>('[data-decision]')
    const item = items[Math.min(i, items.length - 1)]
    const destino = Array.from((item ?? caja).querySelectorAll<HTMLButtonElement>('button'))
      .find(b => b.textContent === (item ? 'Editar' : '+ Agregar decisión'))
    destino?.focus()
  })
  return (
    <div className="dec-ficha" ref={raiz}>
      {lista.length === 0 && !edit && (
        <div className="dec-vacia">
          <p className="nota">¿Después de esta actividad el camino se divide? Escríbelo como pregunta: «¿La solicitud está completa?». Kaze elige la compuerta.</p>
          {!bloq && <BotonTope tamano="sm" tope={tope}
            onClick={() => setEdit({ clave: '__nueva', d: nuevaDecision({ origen: clave }) })}>+ Agregar decisión</BotonTope>}
        </div>
      )}
      {edit && edit.clave === '__nueva' && edit.d && (
        <EditorDecision idp={'dn-' + clave} inicial={edit.d} seq={seq}
          onGuardar={d => { if (!topeDecisiones(modelo)) guardarDecision(cambiar, d, true); setEdit(null) }} onCancelar={() => setEdit(null)} />
      )}
      {lista.length > 1 && <Aviso tono="alerta">Esta actividad tiene {lista.length} decisiones y el diagrama solo dibuja la primera: junta sus salidas en una sola.</Aviso>}
      {lista.map((d, i) => (
        <ItemDecision key={d.clave} idp={'de-' + d.clave} d={d} seq={seq} bloq={bloq} cambiar={cambiar}
          editando={edit && edit.clave === d.clave ? edit : null}
          onEditar={op => setEdit({ clave: d.clave, ...op })} onFinEdicion={() => setEdit(null)}
          onEliminada={() => { trasEliminar.current = i }} />
      ))}
    </div>
  )
}

interface PanelDecisionSueltaProps {
  modelo: VersionVista; claveDecision: string; bloq: boolean; cambiar: Cambiar
  /** Se va a eliminar (o descartar): la vista vuelve a la ficha de una actividad, y quien la muestra lleva el foco. */
  onEliminada?: () => void
}

/* Decisiones cuyo origen no existe: se muestran en lugar de la ficha para ubicarlas. */
export function PanelDecisionSuelta({ modelo, claveDecision, bloq, cambiar, onEliminada }: PanelDecisionSueltaProps) {
  const seq = secuencia(modelo)
  const d = modelo.decisiones.find(x => x.clave === claveDecision)
  const [edit, setEdit] = useState<Edicion | null>(null)
  const raiz = useFocoAlCerrar(edit)
  if (!d) return <div className="tarjeta"><p className="vacio">Esta decisión ya no existe o ya se ubicó.</p></div>
  const opciones = seq.map(s => <option key={s.clave} value={s.clave}>{(s.codigo || 'Sin fase') + ' · ' + s.nombre}</option>)
  return (
    <article className="ficha" aria-labelledby="dsu-t">
      <header className="ficha__cab">
        <div className="ficha__meta"><span className="ficha__cod">Decisión por ubicar</span><span>{d.origen ? 'Su actividad de origen se eliminó.' : 'Aún no dice después de qué actividad ocurre.'}</span></div>
        <h2 className="ficha__t" id="dsu-t">{d.pregunta || 'Decisión sin pregunta'}</h2>
      </header>
      <div className="ficha__cuerpo" ref={raiz}>
        {!bloq && (
          <div className="campo"><label className="campo__rot" htmlFor="dsu-orig">Ubicarla después de</label>
            <select id="dsu-orig" className="kz-input" value="" onChange={e => { const k = e.target.value; if (!k) return; cambiar('Ubicó la decisión «' + (d.pregunta || '') + '»', (_p, m) => { const x = m.decisiones.find(y => y.clave === d.clave); if (x) { x.origen = k; const f = faseDe(m, k); x.contexto = { faseOrigen: f ? f.id : null }; x.aceptados = [] } }) }}>
              <option value="">Elige una actividad…</option>{opciones}
            </select></div>
        )}
        <ItemDecision idp="dsu" d={d} seq={seq} bloq={bloq} cambiar={cambiar} editando={edit}
          onEditar={op => setEdit({ clave: d.clave, ...op })} onFinEdicion={() => setEdit(null)}
          // Al eliminarla, la vista vuelve a la ficha de una actividad (VistaCaracterizar): este panel se va.
          onEliminada={() => onEliminada?.()} />
      </div>
    </article>
  )
}
