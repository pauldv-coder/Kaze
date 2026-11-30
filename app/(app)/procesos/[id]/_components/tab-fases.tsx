'use client'

/* La pestaña Fases. Port de `TabFases` (reference/captura/prototipo/src/actividades.jsx:797-869) sin cambiar
   textos, orden ni comportamiento. Lo único nuevo es de los topes del documento (spec §5.3, `TOPES`), como
   en el Resumen:
   - Cada texto lleva `maxLength` (Entrada y Campo lo ponen por defecto).
   - «+ Nueva fase» se apaga con `TOPES.lista` fases, y lo dice en su `title`.
   - Los entregables se guardan hasta `TOPES.listaInterna`; si lo escrito pasa de ahí se guardan los
     primeros y se avisa nombrando el campo. «Agregar» (la sugerencia) se apaga en el tope.
   - El nombre se guarda como el prototipo: uno vacío no cambia nada.
   Y el foco (Task 4.13): mover una fase no lo suelta (si la flecha se apaga, pasa a la otra de la misma fase), y al
   eliminarla o cancelar va a un «Eliminar» vecino o a «+ Nueva fase», no al body. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Boton } from '@/components/kaze'
import { secuencia, eliminarFase, nuevaFase, tieneValor } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import {
  entregablesDeActividades, entregablesDeTexto, entregablesLlenos, fasesLlenas, plural, vacioOPregunta,
} from '@/lib/captura/fases'
import type { ComunPestana } from '../editor'
import { Campo, Confirmar, cx, Entrada, Sugerencia } from './ui'

type CampoFase = 'nombre' | 'objetivo' | 'entrada' | 'salida' | 'entregables'
type Lado = 'izquierda' | 'derecha'
/** A dónde va el foco tras el próximo render: la flecha de una fase (o la otra, si esa se apagó), su «Eliminar», o
 *  el «Eliminar» de la fase en la posición `i` (o de la anterior; sin fases, «+ Nueva fase»). */
type FocoFases = { tipo: 'flecha'; fid: string; lado: Lado } | { tipo: 'eliminar'; fid: string } | { tipo: 'tras-eliminar'; i: number }
const flechaDe = (sec: Element, lado: Lado) => sec.querySelector<HTMLButtonElement>('button[aria-label="Mover a la ' + lado + '"]')

export function TabFases({ proc, modelo, bloq, cambiar, ir, focoFase, avisar }: ComunPestana) {
  const [borrar, setBorrar] = useState<string | null>(null)
  const raiz = useRef<HTMLDivElement>(null)
  const enfocar = useRef<FocoFases | null>(null)
  // Tras el render que movió, eliminó o cerró la confirmación (sin deps: el pedido lo deja el manejador).
  useLayoutEffect(() => {
    const pedido = enfocar.current
    const r = raiz.current
    if (!pedido || !r) return
    enfocar.current = null
    const secciones = Array.from(r.querySelectorAll<HTMLElement>('[data-fase-ed]'))
    const de = (fid: string) => secciones.find(x => x.dataset.faseEd === fid)
    let el: HTMLElement | null | undefined = null
    if (pedido.tipo === 'flecha') {
      const sec = de(pedido.fid)
      const b = sec && flechaDe(sec, pedido.lado)
      el = b && !b.disabled ? b : sec && flechaDe(sec, pedido.lado === 'derecha' ? 'izquierda' : 'derecha')
    } else if (pedido.tipo === 'eliminar') {
      el = de(pedido.fid)?.querySelector<HTMLElement>('.editor-fases__cab .kz-link')
    } else {
      const sec = secciones[Math.min(pedido.i, secciones.length - 1)]
      el = sec ? sec.querySelector<HTMLElement>('.editor-fases__cab .kz-link') : r.querySelector<HTMLElement>('.barra .kz-btn')
    }
    el?.focus()
  })
  const seq = secuencia(modelo)
  const cod: Record<string, string | null> = {}
  seq.forEach(s => { cod[s.clave] = s.codigo })
  useEffect(() => {
    if (!focoFase || !raiz.current) return
    const el = raiz.current.querySelector<HTMLElement>('[data-fase-ed="' + CSS.escape(focoFase) + '"]')
    if (!el) return
    el.style.scrollMarginTop = 'calc(var(--alto-cab, 150px) + 16px)'
    el.scrollIntoView({ block: 'start' })
    const campo = el.querySelector<HTMLElement>('[id="fo-' + CSS.escape(focoFase) + '"]') ?? el.querySelector<HTMLElement>('input, textarea')
    if (campo) campo.focus({ preventScroll: true })
  }, [focoFase])
  // Se busca la fase por id al escribir, no por su posición: si la lista cambió entre medias, no se escribe en otra.
  const setF = (fid: string, campo: CampoFase, et: string) => (v: unknown) => {
    let items: string[] = []
    if (campo === 'entregables') {
      const r = entregablesDeTexto(v)
      items = r.items
      if (r.recortada) avisar('«Entregables esperados» admite hasta ' + TOPES.listaInterna + ': se guardaron los primeros.')
    }
    cambiar('Editó ' + et + ' de una fase', (_p, m) => {
      const f = m.fases.find(x => x.id === fid)
      if (!f) return
      if (campo === 'entregables') f.entregables = items
      else if (campo === 'nombre') f.nombre = String(v)
      else f[campo] = v == null ? null : String(v)
    })
  }
  const mover = (i: number, d: number) => {
    const fid = modelo.fases[i]?.id
    if (fid) enfocar.current = { tipo: 'flecha', fid, lado: d > 0 ? 'derecha' : 'izquierda' }
    cambiar('Reordenó las fases', (_p, m) => {
      const [f] = m.fases.splice(i, 1)
      m.fases.splice(i + d, 0, f)
    })
  }
  const llenas = fasesLlenas(modelo.fases)
  return (
    <div className="fases-ed" ref={raiz}>
      <div className="barra">
        <Boton tamano="sm" disabled={bloq || llenas} title={llenas ? 'Hasta ' + TOPES.lista + ' fases' : undefined}
          onClick={() => cambiar('Agregó una fase', (_p, m) => { nuevaFase(m) })}>+ Nueva fase</Boton>
        <span className="nota nota--barra">Qué entra, qué se entrega y cuándo termina cada fase. Las actividades se listan y se ordenan en <button type="button" className="kz-link" onClick={() => ir('actividades', 'listar')}>Actividades · 1 · Listar y agrupar</button>.</span>
      </div>
      {modelo.fases.length === 0 && <p className="vacio tarjeta">Aún no hay fases. Créalas aquí o en el tablero de actividades, con «+ Nueva fase».</p>}
      {modelo.fases.map((f, i) => {
        const acts = f.actividades.map(k => modelo.actividades[k]).filter(Boolean)
        const previa = modelo.fases[i - 1]
        const ultima = acts[acts.length - 1]
        const propios = f.entregables || []
        const deActs = entregablesDeActividades(propios, acts)
        let sugEntrada = null
        if (!bloq && vacioOPregunta(f.entrada)) {
          if (previa && tieneValor(previa.salida)) sugEntrada = <Sugerencia texto={String(previa.salida)} de={'salida de «' + previa.nombre + '»'} onUsar={() => setF(f.id, 'entrada', 'la entrada')(previa.salida)} />
          else if (i === 0 && tieneValor(proc.disparador)) sugEntrada = <Sugerencia texto={proc.disparador} de="evento que inicia el proceso" onUsar={() => setF(f.id, 'entrada', 'la entrada')(proc.disparador)} />
        }
        const topeEntregables = entregablesLlenos(f)
        const sugEntregables = !bloq && deActs.length
          ? <Sugerencia accion="Agregar" texto={deActs.join('», «')} de={deActs.length === 1 ? 'entregable de una de sus actividades' : 'entregables de sus actividades'}
            disabled={topeEntregables} title={topeEntregables ? 'Hasta ' + TOPES.listaInterna + ' entregables por fase' : undefined}
            onUsar={() => setF(f.id, 'entregables', 'los entregables')(propios.concat(deActs).join(', '))} /> : null
        const sugSalida = !bloq && vacioOPregunta(f.salida) && ultima && tieneValor(ultima.criterio)
          ? <Sugerencia texto={String(ultima.criterio)} de={'criterio de ' + (cod[ultima.clave] || 'su última actividad')} onUsar={() => setF(f.id, 'salida', 'la salida')(ultima.criterio)} /> : null
        return (
          <section key={f.id} data-fase-ed={f.id} className={cx('editor-fases__f', focoFase === f.id && 'editor-fases__f--foco')} aria-label={'Fase ' + (i + 1) + ': ' + f.nombre}>
            <div className="editor-fases__cab">
              <span className="kz-phase__n">{i + 1}</span>
              <Entrada id={'fn-' + f.id} aria-label="Nombre de la fase" className="kz-input editor-fases__nom" disabled={bloq} valor={f.nombre} onCommit={v => { if (v) setF(f.id, 'nombre', 'el nombre')(v) }} />
              <button type="button" className="kz-icon-btn" aria-label="Mover a la izquierda" disabled={bloq || i === 0} onClick={() => mover(i, -1)}>←</button>
              <button type="button" className="kz-icon-btn" aria-label="Mover a la derecha" disabled={bloq || i === modelo.fases.length - 1} onClick={() => mover(i, 1)}>→</button>
              {!bloq && <button type="button" className="kz-link" onClick={() => setBorrar(f.id)}>Eliminar</button>}
            </div>
            {borrar === f.id && <Confirmar texto={acts.length ? 'Sus ' + plural(acts.length, 'actividad pasará', 'actividades pasarán') + ' a «Sin fase».' : '¿Eliminar esta fase?'}
              onSi={() => { enfocar.current = { tipo: 'tras-eliminar', i }; cambiar('Eliminó la fase «' + f.nombre + '»', (_p, m) => eliminarFase(m, f.id)); setBorrar(null) }}
              onNo={() => { enfocar.current = { tipo: 'eliminar', fid: f.id }; setBorrar(null) }} />}
            {acts.length ? (
              <ol className="editor-fases__acts" aria-label="Sus actividades">
                {acts.map(a => <li key={a.clave}><b>{cod[a.clave]}</b>{a.nombre}</li>)}
              </ol>
            ) : <p className="nota">Sin actividades todavía.</p>}
            <div className="rejilla-2">
              <Campo id={'fo-' + f.id} etiqueta="Objetivo" disabled={bloq} valor={f.objetivo} onCommit={setF(f.id, 'objetivo', 'el objetivo')} />
              <Campo id={'fe-' + f.id} etiqueta="Criterio de entrada" disabled={bloq} valor={f.entrada} onCommit={setF(f.id, 'entrada', 'la entrada')} extra={sugEntrada} />
              <Campo id={'fg-' + f.id} etiqueta="Entregables esperados" modo="texto" tri={false} disabled={bloq} valor={propios.join(', ') || null} onCommit={setF(f.id, 'entregables', 'los entregables')} ayuda="Separados por comas." extra={sugEntregables} />
              <Campo id={'fs-' + f.id} etiqueta="Criterio de salida" disabled={bloq} valor={f.salida} onCommit={setF(f.id, 'salida', 'la salida')} ayuda="Cuándo se da por terminada la fase." extra={sugSalida} />
            </div>
          </section>
        )
      })}
    </div>
  )
}
