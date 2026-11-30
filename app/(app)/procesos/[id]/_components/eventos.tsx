'use client'

/* «Eventos y ciclo» de la ficha: lo que hace esperar, interrumpe o repite la actividad. Port de `SeccionEventos`
   y `EditorEvento` (reference/captura/prototipo/src/actividades.jsx:557-683) sin cambiar textos, orden ni
   comportamiento. Cambios:
   - Topes del documento (spec §5.3): con `TOPES.eventosPorActividad` eventos en la actividad, o
     `TOPES.eventosPorVersion` en la versión, todos los «agregar» de eventos se apagan. Con `aria-disabled` y no
     con `disabled`: el que llena el tope conserva el foco (como en la 4.9). Su `title` nombra la lista, y desde la
     4.13 también una nota para lectores de pantalla (`BotonTope`).
   - «Cuánto» guarda solo un número (o nada): el documento no admite «?» ni N/A en un evento, y guardarlos daba
     `estructura` y paraba los guardados siguientes (`duracionDeEvento`). Lo demás, el campo lo deshace al salir.
   - El foco: «+ Espera» abre «¿Qué espera?» con el foco en la primera opción, y al cerrarlo (con una opción o
     con «Cancelar») vuelve a «+ Espera». En el prototipo caía al `body`. Y «Quitar» (Task 4.13) lo deja en el
     evento que ocupa su lugar en la columna o, si no queda ninguno después, en el primer «+ …» de la columna. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { IconoBPMN, type NombreIconoBPMN } from '@/components/kaze'
import { CICLOS, fraseCiclo, fraseEvento, nuevoEvento, plural, TIPOS_EVENTO } from '@/lib/captura/modelo'
import { duracionDeEvento, topeEventos } from '@/lib/captura/ficha'
import type { ActividadSecuenciada } from '@/lib/captura/secuencia'
import type { Actividad, Ciclo, Evento, TipoEvento, VersionVista } from '@/lib/captura/tipos'
import type { Cambiar } from '../editor'
import { BotonTope, Campo, cx } from './ui'

const ICONO_EVENTO: Record<TipoEvento, NombreIconoBPMN> = { tiempo: 'tiempo', fecha: 'tiempo', mensaje: 'mensaje', condicion: 'condicion', aviso: 'aviso', limite: 'tiempo', error: 'error', hito: 'hito' }
const UNIDADES_EV: [string, string][] = [['min', 'minutos'], ['h', 'horas'], ['días', 'días']]
const ESPERAS: TipoEvento[] = ['tiempo', 'fecha', 'mensaje', 'condicion']

type Momento = Evento['momento']
type SetE = <K extends keyof Evento>(eid: string, campo: K) => (v: Evento[K]) => void
const texto = (v: unknown): string | null => (typeof v === 'string' ? v : null)

interface SeccionEventosProps {
  a: Actividad; clave: string; modelo: VersionVista; seq: ActividadSecuenciada[]; bloq: boolean; cambiar: Cambiar
  etq: string; id: (x: string) => string
}

export function SeccionEventos({ a, clave, modelo, seq, bloq, cambiar, etq, id }: SeccionEventosProps) {
  const [abierto, setAbierto] = useState<string | null>(null)
  const [menu, setMenu] = useState<Momento | null>(null)
  const raiz = useRef<HTMLElement>(null)
  /** El menú abierto en el render anterior: al cerrarse (con una opción o «Cancelar»), el foco vuelve a su «+ Espera». */
  const menuPrevio = useRef<Momento | null>(null)
  useEffect(() => {
    const previo = menuPrevio.current
    menuPrevio.current = menu
    const caja = raiz.current
    if (!caja) return
    if (menu) caja.querySelector<HTMLElement>('[data-menu="' + menu + '"] .evs__op')?.focus()
    else if (previo) caja.querySelector<HTMLElement>('[data-espera="' + previo + '"]')?.focus()
  }, [menu])
  /** Tras «Quitar»: la columna y la posición del que se quitó (ver la cabecera). */
  const trasQuitar = useRef<{ momento: Momento; i: number } | null>(null)
  useLayoutEffect(() => {
    const q = trasQuitar.current
    const col = q && raiz.current?.querySelector<HTMLElement>('[data-col="' + q.momento + '"]')
    if (!q || !col) return
    trasQuitar.current = null
    const siguiente = col.querySelectorAll<HTMLElement>('.ev')[q.i]
    const destino = siguiente ? siguiente.querySelector<HTMLElement>('.ev__acc button') : col.querySelector<HTMLElement>(':scope > .kz-btn, :scope > .kz-row > .kz-btn')
    destino?.focus()
  })
  const eventos = a.eventos || []
  const tope = topeEventos(modelo, clave)
  const upd = (et: string, fn: (x: Actividad) => void) => cambiar(et + ' de ' + etq, (_p, m) => { const x = m.actividades[clave]; if (x) { x.eventos = (x.eventos || []).map(e => ({ ...e })); fn(x) } })
  const agregar = (tipo: TipoEvento, momento?: Momento) => {
    if (tope) return
    const e = nuevoEvento(tipo, momento)
    upd('Agregó un evento', x => { x.eventos.push(e) })
    setAbierto(e.id)
    setMenu(null)
  }
  const setE: SetE = (eid, campo) => v => upd('Editó un evento', x => { const e = x.eventos.find(y => y.id === eid); if (e) e[campo] = v })
  const quitar = (eid: string) => {
    const e = eventos.find(y => y.id === eid)
    if (e) trasQuitar.current = { momento: e.momento, i: eventos.filter(y => y.momento === e.momento).indexOf(e) }
    upd('Quitó un evento', x => { x.eventos = x.eventos.filter(y => y.id !== eid) })
    if (abierto === eid) setAbierto(null)
  }
  const rotulo = (k: string) => { if (k === '__fin') return 'terminar el proceso'; const s = seq.find(x => x.clave === k); return s ? (s.codigo || 'Sin número') + ' «' + s.nombre + '»' : 'una actividad eliminada' }
  const ciclo: Partial<Ciclo> = a.ciclo || {}
  const setCiclo = (cambio: Partial<Ciclo> | null) => upd('Editó el ciclo', x => {
    x.ciclo = cambio ? { tipo: '', condicion: null, paralelo: false, ...(x.ciclo || {}), ...cambio } : null
    if (x.ciclo && !x.ciclo.tipo) x.ciclo = null
  })
  const menuEspera = (momento: Momento) => menu === momento
    ? (<div className="evs__menu" role="group" aria-label="¿Qué espera?" data-menu={momento}>
        {ESPERAS.map(t => <button key={t} type="button" className="evs__op" onClick={() => agregar(t, momento)}><IconoBPMN nombre={ICONO_EVENTO[t]} tamano={14} /> {TIPOS_EVENTO[t].nombre}</button>)}
        <button type="button" className="kz-link" onClick={() => setMenu(null)}>Cancelar</button>
      </div>)
    : <BotonTope tamano="sm" data-espera={momento} tope={tope} onClick={() => setMenu(momento)}>+ Espera</BotonTope>
  const columna = (momento: Momento, titulo: string, ayuda: string, botones: ReactNode) => {
    const lista = eventos.filter(e => e.momento === momento)
    return (
      <div className="evs__col" data-col={momento}>
        <h4 className="evs__t">{titulo}</h4>
        {lista.length === 0 && <p className="evs__vacio">{ayuda}</p>}
        {lista.length > 0 && <ul className="evs__l">{lista.map(e => (
          <li key={e.id} className={cx('ev', abierto === e.id && 'ev--abierto')}>
            <div className="ev__cab">
              <span className={cx('ev__ic', e.tipo === 'limite' || e.tipo === 'error' ? 'ev__ic--borde' : '')}><IconoBPMN nombre={ICONO_EVENTO[e.tipo]} tamano={16} /></span>
              <span className="ev__txt">{fraseEvento(e, rotulo)}</span>
              <span className="kz-row ev__acc">
                {!bloq && <button type="button" className="kz-link" aria-expanded={abierto === e.id} onClick={() => setAbierto(abierto === e.id ? null : e.id)}>{abierto === e.id ? 'Listo' : 'Editar'}</button>}
                {!bloq && <button type="button" className="kz-link" onClick={() => quitar(e.id)}>Quitar</button>}
              </span>
            </div>
            {abierto === e.id && !bloq && <EditorEvento e={e} seq={seq} clave={clave} setE={setE} id={x => id('ev-' + e.id + '-' + x)} />}
          </li>
        ))}</ul>}
        {!bloq && botones}
      </div>
    )
  }
  return (
    <section ref={raiz} className="ficha__sec ficha__sec--ancha" aria-label="Eventos y ciclo">
      <h3 className="ficha__st">Eventos y ciclo<span className="ficha__sn">{eventos.length ? plural(eventos.length, 'evento', 'eventos') : 'ninguno'}{ciclo.tipo ? ' · se repite' : ''}</span></h3>
      <p className="nota">Lo que hace esperar, interrumpe o repite esta actividad. Cada evento se dibuja en el diagrama, antes, sobre el borde o después de la tarea.</p>
      <div className="evs">
        {columna('antes', 'Antes de empezar', 'Sin esperas: empieza apenas termina lo anterior.', menuEspera('antes'))}
        {columna('durante', 'Mientras se hace', 'Sin límites de tiempo ni excepciones.',
          <div className="kz-row"><BotonTope tamano="sm" tope={tope} onClick={() => agregar('limite')}>+ Límite de tiempo</BotonTope><BotonTope tamano="sm" tope={tope} onClick={() => agregar('error')}>+ Error</BotonTope></div>)}
        {columna('despues', 'Al terminar', 'Sigue directo con lo siguiente.',
          <div className="kz-row">{menuEspera('despues')}{menu !== 'despues' && <BotonTope tamano="sm" tope={tope} onClick={() => agregar('aviso')}>+ Aviso</BotonTope>}{menu !== 'despues' && <BotonTope tamano="sm" tope={tope} onClick={() => agregar('hito')}>+ Hito</BotonTope>}</div>)}
      </div>
      <div className="campo ciclo">
        <span className="campo__rot" id={id('cil')}>Ciclo de ejecución</span>
        <div className="segmento" role="group" aria-labelledby={id('cil')}>
          {CICLOS.map(([v]) => <button key={v || 'no'} type="button" disabled={bloq} aria-pressed={(ciclo.tipo || '') === v} onClick={() => setCiclo(v ? { tipo: v } : null)}>{v === 'repite' ? <><IconoBPMN nombre="repite" tamano={14} /> Se repite</> : v === 'porCada' ? <><IconoBPMN nombre={ciclo.paralelo ? 'porCada' : 'porCadaSecuencial'} tamano={14} /> Por cada…</> : 'Una vez'}</button>)}
        </div>
        {ciclo.tipo === 'repite' && <Campo id={id('cic')} etiqueta="¿Hasta cuándo se repite?" modo="texto" tri={false} disabled={bloq} valor={ciclo.condicion || null} onCommit={v => setCiclo({ condicion: texto(v) })} ayuda="«hasta que no queden partidas sin cruzar», «cada día hasta el cierre»." />}
        {ciclo.tipo === 'porCada' && (
          <div className="rejilla-2">
            <Campo id={id('cip')} etiqueta="¿Por cada qué?" modo="texto" tri={false} disabled={bloq} valor={ciclo.condicion || null} onCommit={v => setCiclo({ condicion: texto(v) })} ayuda="«cuenta bancaria», «factura recibida»." />
            <div className="campo"><span className="campo__rot" id={id('cio')}>¿Cómo se hacen?</span>
              <div className="segmento" role="group" aria-labelledby={id('cio')}>
                <button type="button" disabled={bloq} aria-pressed={!ciclo.paralelo} onClick={() => setCiclo({ paralelo: false })}>Uno tras otro</button>
                <button type="button" disabled={bloq} aria-pressed={!!ciclo.paralelo} onClick={() => setCiclo({ paralelo: true })}>Todos a la vez</button>
              </div></div>
          </div>
        )}
        {ciclo.tipo && <p className="campo__ayuda">{fraseCiclo({ tipo: ciclo.tipo, condicion: ciclo.condicion ?? null, paralelo: ciclo.paralelo })} En el diagrama la tarea lleva la marca de ciclo.</p>}
      </div>
    </section>
  )
}

interface EditorEventoProps { e: Evento; seq: ActividadSecuenciada[]; clave: string; setE: SetE; id: (x: string) => string }

function EditorEvento({ e, seq, clave, setE, id }: EditorEventoProps) {
  const destinos = (
    <div className="campo"><label className="campo__rot" htmlFor={id('dst')}>Entonces pasa a</label>
      <select id={id('dst')} className="kz-input" value={e.destino || ''} onChange={x => setE(e.id, 'destino')(x.target.value || null)}>
        <option value="">Aún no se sabe</option>
        {seq.filter(s => s.clave !== clave).map(s => <option key={s.clave} value={s.clave}>{(s.codigo || 'Sin fase') + ' · ' + s.nombre}</option>)}
        <option value="__fin">Termina el proceso</option>
        {e.destino && e.destino !== '__fin' && !seq.some(s => s.clave === e.destino) && <option value={e.destino}>Actividad eliminada: elige otra</option>}
      </select></div>
  )
  const duracion = (
    <div className="ev__dur">
      <Campo id={id('n')} etiqueta="Cuánto" modo="numero" tri={false} valor={e.n} onCommit={v => { const r = duracionDeEvento(v); if (r.ok) setE(e.id, 'n')(r.valor) }} />
      <div className="campo"><label className="campo__rot" htmlFor={id('u')}>Unidad</label>
        <select id={id('u')} className="kz-input" value={e.unidad || 'h'} onChange={x => setE(e.id, 'unidad')(x.target.value)}>{UNIDADES_EV.map(u => <option key={u[0]} value={u[0]}>{u[1]}</option>)}</select></div>
    </div>
  )
  const quien = (etiqueta: string) => (
    <>
      <Campo id={id('q')} etiqueta={etiqueta} modo="texto" tri={false} valor={e.quien} onCommit={v => setE(e.id, 'quien')(texto(v))} />
      <label className="check"><input type="checkbox" checked={!!e.externo} onChange={x => setE(e.id, 'externo')(x.target.checked)} /> Es de otra organización: se dibuja con un flujo de mensaje</label>
    </>
  )
  const textoEv = (etiqueta: string, ayuda: string) => <Campo id={id('t')} etiqueta={etiqueta} modo="texto" tri={false} valor={e.texto} onCommit={v => setE(e.id, 'texto')(texto(v))} ayuda={ayuda} />
  return (
    <div className="ev__ed">
      {e.tipo === 'tiempo' && <>{duracion}{textoEv('Motivo (opcional)', 'Es el nombre del evento en el diagrama.')}</>}
      {e.tipo === 'fecha' && textoEv('¿Hasta cuándo?', '«El tercer día hábil del mes», «las 5:00 p. m.».')}
      {e.tipo === 'mensaje' && <>{textoEv('¿Qué llega?', '«Respuesta del cliente», «Soporte de pago».')}{quien('¿De quién?')}</>}
      {e.tipo === 'condicion' && textoEv('¿Qué se debe cumplir?', '«Los fondos están disponibles».')}
      {e.tipo === 'aviso' && <>{quien('¿A quién se avisa?')}{textoEv('¿Qué se avisa?', '«Conciliación lista».')}</>}
      {e.tipo === 'hito' && textoEv('¿Qué hito se cumple?', '«Movimientos del mes cargados», «Conciliación cerrada».')}
      {e.tipo === 'limite' && (
        <>
          {duracion}
          <div className="campo"><span className="campo__rot" id={id('il')}>Si se cumple el plazo</span>
            <div className="segmento" role="group" aria-labelledby={id('il')}>
              <button type="button" aria-pressed={e.interrumpe !== false} onClick={() => setE(e.id, 'interrumpe')(true)}>Se detiene</button>
              <button type="button" aria-pressed={e.interrumpe === false} onClick={() => setE(e.id, 'interrumpe')(false)}>Sigue, y además…</button>
            </div></div>
          {destinos}
          {textoEv('Nombre (opcional)', '«Sin respuesta en 3 días».')}
        </>
      )}
      {e.tipo === 'error' && <>{textoEv('¿Qué error o excepción?', '«El banco rechaza la descarga».')}{destinos}</>}
    </div>
  )
}
