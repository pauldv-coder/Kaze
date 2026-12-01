'use client'

/* Actividades · 2 · Caracterizar: una a la vez, con la lista de lo que falta a la izquierda y la ficha completa
   a la derecha. Port de `VistaCaracterizar` (reference/captura/prototipo/src/actividades.jsx:159-215) y de
   `ListaFicha` (217-289) sin cambiar textos, orden ni comportamiento. Cambios:
   - El relato de cada paso lo narra `narradorDePasos`, armado aquí UNA vez por versión (Task 4.6c) y pasado a
     la ficha: `narrarActividad` rehacía el flujo, la frecuencia común y los anexos en cada llamada.
   - Sin nada marcado, se marca la primera actividad (el `useEffect` de la línea 167, que la 4.9 dejó para
     aquí): así «1 · Listar y agrupar» también la ve marcada. */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Boton, IconoBPMN } from '@/components/kaze'
import { completitud, plural, secuencia } from '@/lib/captura/modelo'
import { revisarDecision, type ActividadSecuenciada } from '@/lib/captura/secuencia'
import { narradorDePasos } from '@/lib/captura/narrador'
import { anexosDe } from '@/lib/captura/anexos'
import { porcentaje } from '@/lib/captura/listar'
import type { Decision, VersionVista } from '@/lib/captura/tipos'
import type { ComunPestana } from '../editor'
import { cx } from './ui'
import { FichaActividad } from './ficha'
import { PanelDecisionSuelta } from './decisiones'

export function VistaCaracterizar({ proc, modelo, version, seleccion, setSeleccion, ir, bloq, cambiar }: ComunPestana) {
  const seq = secuencia(modelo)
  const sueltas = modelo.decisiones.filter(d => !d.origen || !modelo.actividades[d.origen])
  const decSel = seleccion && String(seleccion).indexOf('dec:') === 0 ? seleccion.slice(4) : null
  const decValida = !!decSel && sueltas.some(d => d.clave === decSel)
  const actual = decValida ? null : seleccion && modelo.actividades[seleccion] ? seleccion : seq.length ? seq[0].clave : null
  // Marcar en el editor la que se ve (actividades.jsx:167). No es estado derivado: la selección vive en el
  // editor y la comparte «1 · Listar y agrupar».
  useEffect(() => { if (!decValida && actual && actual !== seleccion) setSeleccion(actual) }, [actual, seleccion, decValida, setSeleccion])
  const narrar = useMemo(() => narradorDePasos(proc, modelo, { anexos: anexosDe(modelo) }), [proc, modelo])
  /** A dónde va el foco tras el próximo render (fix round 1 de la 4.13): al nombre de la ficha que queda tras eliminar
   *  una actividad o una decisión por ubicar, o al «Siguiente» de abajo si el «← Anterior» pulsado desapareció. */
  const enfocar = useRef<'nombre' | 'pie' | null>(null)
  const raiz = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const pedido = enfocar.current
    const caja = raiz.current
    if (!pedido || !caja) return
    enfocar.current = null
    if (pedido === 'nombre') caja.querySelector<HTMLElement>('article.ficha [id="fa-nom"]')?.focus()
    else if (!caja.querySelector('.ficha-pie__b:not(.ficha-pie__b--sig)')) caja.querySelector<HTMLElement>('.ficha-pie__b--sig')?.focus()
  })
  if (decValida && decSel) {
    return (
      <div className="caracterizar" ref={raiz}>
        <ListaFicha modelo={modelo} seq={seq} actual={seleccion} onIr={setSeleccion} sueltas={sueltas} />
        <div className="caracterizar__main">
          <PanelDecisionSuelta modelo={modelo} claveDecision={decSel} bloq={bloq} cambiar={cambiar} onEliminada={() => { enfocar.current = 'nombre' }} />
        </div>
      </div>
    )
  }
  if (!actual) {
    return (
      <div className="tarjeta">
        <p className="vacio">Aún no hay actividades para caracterizar. Primero lístalas, cada una en su fase.</p>
        <div className="kz-row"><Boton tamano="sm" variante="primario" onClick={() => ir('actividades', 'listar')}>Ir a «1 · Listar y agrupar»</Boton></div>
      </div>
    )
  }
  const i = seq.findIndex(s => s.clave === actual)
  const ant = seq[i - 1], sig = seq[i + 1]
  const rotulo = (s: ActividadSecuenciada) => (s.codigo || 'Sin número') + ' · ' + s.nombre
  return (
    <div className="caracterizar" ref={raiz}>
      <ListaFicha modelo={modelo} seq={seq} actual={actual} onIr={setSeleccion} sueltas={sueltas} />
      <div className="caracterizar__main">
        <div className="ficha-nav">
          {/* En los extremos se apagan con `aria-disabled` y no con `disabled` (fix round 1): el que llega al extremo no
              suelta el foco. */}
          <Boton tamano="sm" aria-disabled={!ant || undefined} onClick={() => { if (ant) setSeleccion(ant.clave) }}>← Anterior</Boton>
          <label className="ficha-nav__sel"><span className="kz-sr">Actividad</span>
            <select id="ficha-ir" className="kz-input" value={actual} onChange={e => setSeleccion(e.target.value)}>
              {seq.map(s => <option key={s.clave} value={s.clave}>{rotulo(s)}</option>)}
            </select>
          </label>
          <span className="ficha-nav__pos">{i + 1} de {seq.length}</span>
          <Boton tamano="sm" aria-disabled={!sig || undefined} onClick={() => { if (sig) setSeleccion(sig.clave) }}>Siguiente →</Boton>
          <span className="kz-sr" role="status" aria-live="polite">{rotulo(seq[i]) + ', ' + (i + 1) + ' de ' + seq.length}</span>
        </div>
        <FichaActividad key={version + ':' + actual} proc={proc} modelo={modelo} clave={actual} seq={seq} bloq={bloq} cambiar={cambiar} narrar={narrar}
          onEliminada={() => { enfocar.current = 'nombre'; setSeleccion(sig ? sig.clave : ant ? ant.clave : null) }} />
        <nav className="ficha-pie" aria-label="Actividad anterior y siguiente">
          {ant ? <button type="button" className="ficha-pie__b" onClick={() => { enfocar.current = 'pie'; setSeleccion(ant.clave) }}><span className="ficha-pie__l">← Anterior</span><span className="ficha-pie__n">{rotulo(ant)}</span></button> : <span />}
          {sig
            ? <button type="button" className="ficha-pie__b ficha-pie__b--sig" onClick={() => setSeleccion(sig.clave)}><span className="ficha-pie__l">Siguiente →</span><span className="ficha-pie__n">{rotulo(sig)}</span></button>
            : <button type="button" className="ficha-pie__b ficha-pie__b--sig" onClick={() => ir('diagrama')}><span className="ficha-pie__l">Era la última · Ver el diagrama →</span><span className="ficha-pie__n">El proceso completo en BPMN</span></button>}
        </nav>
      </div>
    </div>
  )
}

interface ListaFichaProps {
  modelo: VersionVista; seq: ActividadSecuenciada[]; actual: string | null; onIr: (clave: string) => void; sueltas: Decision[]
}

function ListaFicha({ modelo, seq, actual, onIr, sueltas }: ListaFichaProps) {
  const ref = useRef<HTMLElement>(null)
  const decDe: Record<string, Decision> = {}
  modelo.decisiones.forEach(d => { if (d.origen && modelo.actividades[d.origen] && !decDe[d.origen]) decDe[d.origen] = d })
  const cod: Record<string, string | null> = {}
  seq.forEach(s => { cod[s.clave] = s.codigo })
  const grupos = modelo.fases.map((f, i) => ({ id: f.id, n: i + 1 as number | null, titulo: f.nombre, claves: f.actividades }))
    .concat(modelo.sinFase.length ? [{ id: '__sin', n: null, titulo: 'Sin fase', claves: modelo.sinFase }] : [])
  const todas = Object.values(modelo.actividades).map(a => completitud(a))
  const completas = todas.filter(c => c.completa).length
  const preg = todas.reduce((t, c) => t + c.preg, 0)
  useEffect(() => {
    const el = ref.current && ref.current.querySelector('[aria-current="true"]')
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
  }, [actual])
  return (
    <nav className="lf" aria-label="Actividades por caracterizar" ref={ref}>
      <p className="lf__res">{plural(completas, 'completa', 'completas')} de {todas.length}{preg ? ' · ' + plural(preg, 'dato por preguntar', 'datos por preguntar') : ''}</p>
      {grupos.map(g => (
        <div key={g.id} className="lf__g">
          <div className={cx('lf__gt', g.n == null && 'lf__gt--sin')}>{g.n != null && <span className="kz-phase__n">{g.n}</span>}<span>{g.titulo}</span></div>
          {g.claves.length === 0 ? <p className="lf__vacio">Sin actividades</p> : (
            <ul className="lf__l">
              {g.claves.map(k => {
                const a = modelo.actividades[k]
                if (!a) return null
                const c = completitud(a)
                const dec = decDe[k]
                const revisar = dec ? revisarDecision(dec, seq).length > 0 : false
                return (
                  <li key={k}>
                    <button type="button" className={cx('lf__i', a.estado === 'sugerencia' && 'lf__i--ia', a.estado === 'pregunta' && 'lf__i--q')} aria-current={k === actual ? 'true' : undefined} onClick={() => onIr(k)}>
                      <span className="lf__cod">{cod[k] || '—'}</span>
                      <span className="lf__nom">{a.nombre}</span>
                      <span className="lf__prog" aria-hidden="true">
                        <span className="lf__barra"><i style={{ width: porcentaje(c.resp, c.total) + '%' }} /></span>
                        <span>{c.resp}/{c.total}</span>
                        {c.preg > 0 && <span className="lf__q">? {c.preg}</span>}
                        {a.estado === 'sugerencia' && <span className="lf__ia">IA</span>}
                        {a.estado === 'pregunta' && <span className="lf__q">Pregunta</span>}
                        {(a.formatos || []).length > 0 && <IconoBPMN nombre="hoja" tamano={13} />}
                        {(a.eventos || []).length > 0 && <IconoBPMN nombre="tiempo" tamano={13} />}
                        {dec && <IconoBPMN nombre="decision" tamano={13} />}
                        {dec && revisar && <span className="lf__q">! Revisar</span>}
                      </span>
                      <span className="kz-sr">{', ' + c.resp + ' de ' + c.total + ' datos' + (c.preg ? ', ' + c.preg + ' por preguntar' : '') + (a.estado === 'sugerencia' ? ', sugerencia de la IA' : a.estado === 'pregunta' ? ', pregunta abierta' : '')
                        + ((a.formatos || []).length ? ', con formatos' : '') + ((a.eventos || []).length ? ', con eventos' : '') + (dec ? ', con decisión' + (revisar ? ' por revisar' : '') : '')}</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ))}
      {sueltas && sueltas.length > 0 && (
        <div className="lf__g">
          <div className="lf__gt lf__gt--sin"><span>Decisiones por ubicar</span></div>
          <ul className="lf__l">
            {sueltas.map(d => (
              <li key={d.clave}>
                <button type="button" className="lf__i lf__i--dec" aria-current={actual === 'dec:' + d.clave ? 'true' : undefined} onClick={() => onIr('dec:' + d.clave)}>
                  <span className="lf__cod"><IconoBPMN nombre="decision" tamano={14} /></span>
                  <span className="lf__nom">{d.pregunta || 'Decisión sin pregunta'}</span>
                  <span className="lf__prog" aria-hidden="true"><span className="lf__q">! Sin actividad de origen</span></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  )
}
