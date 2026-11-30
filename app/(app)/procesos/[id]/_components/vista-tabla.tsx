'use client'

/* Actividades · Tabla: todas las actividades en una cuadrícula editable, para revisar en bloque. Port de
   `VistaTabla` (reference/captura/prototipo/src/actividades.jsx:687-796) sin cambiar textos, orden ni
   comportamiento. Cambios:
   - Fuera «Desde notas · IA» (`iaDisponible`): la IA no está en esta fase (igual que en `VistaListar`).
   - Abrir la ficha es `ir('actividades', 'caracterizar', { clave })`, que marca la actividad y cambia de
     subvista (el prototipo hacía `setSeleccion` + `ir`: lo mismo).
   - Lo que el documento no admite, la tabla no lo guarda (spec §5.3): un texto en «Proceso» o «Espera» no pasa
     (`numeroDeFicha`, como en la ficha); el prototipo lo guardaba y paraba TODOS los guardados siguientes.
   - Una celda que se guarda con Enter o con las flechas y luego pierde el foco se volvía a guardar con el valor
     de antes (la celda aún no ha recibido el documento nuevo): `recien` salta el segundo guardado, para que el
     historial no tenga cada edición dos veces.
   - Topes del documento (spec §5.3): las celdas llevan el `maxLength` de `Entrada` (`TOPES.texto`); con
     `TOPES.actividades` actividades el alta se apaga —`aria-disabled`, `readOnly` y su `title`, sin `disabled`
     para que el que llena el tope no suelte el foco—, y si lo pegado no cabe entero se agregan las primeras y
     se avisa nombrando la lista.
   - Accesibilidad (Task 4.13): cada control de una fila lleva de descripción su fila («ACT-04 · Investigar
     diferencias», con `aria-describedby` a un texto solo para lectores en la celda del número), y el botón del
     estado ya no tapa el estado con su `aria-label`: se oye «Confirmado · ver estado y ficha». */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Boton, EstadoConfirmacion } from '@/components/kaze'
import { TOPES } from '@/lib/captura/documento'
import { agregarActividades, cambioFrenteAsis, completitud, eliminadasFrenteAsis, faseDe, moverEnSecuencia, ponerEnFase, roles, secuencia } from '@/lib/captura/modelo'
import { numeroDeFicha } from '@/lib/captura/ficha'
import { actividadesLlenas, AVISO_TOPE_ACTIVIDADES, lineasDe, nombresQueCaben, TITULO_TOPE_ACTIVIDADES } from '@/lib/captura/listar'
import { columnasDeTabla, esListaPegada, FILTROS_TABLA, filasDeTabla, type FiltroTabla } from '@/lib/captura/tabla'
import type { Actividad } from '@/lib/captura/tipos'
import type { ComunPestana } from '../editor'
import { apagadoPorTope, cx, Entrada, NotaTope } from './ui'

type CampoCelda = 'nombre' | 'responsable' | 'entregable' | 'tProceso' | 'tEspera'

export function VistaTabla({ proc, modelo, version, bloq, cambiar, seleccion, ir, abrirModal, avisar }: ComunPestana) {
  const seq = secuencia(modelo)
  const asis = version === 'tobe' ? proc.versiones.asis : null
  const [filtro, setFiltro] = useState<FiltroTabla>('todas')
  const [destino, setDestino] = useState('__sin')
  const [nuevo, setNuevo] = useState('')
  const tabla = useRef<HTMLDivElement>(null)
  const pendiente = useRef<{ clave: string; c: number } | null>(null)
  /** Lo que se guardó en este mismo instante, por celda: ver la cabecera. Se vacía al llegar el documento. */
  const recien = useRef(new Map<string, string>())
  const rolesL = roles(modelo)
  const llenas = actividadesLlenas(modelo)
  const abrir = (clave: string) => ir('actividades', 'caracterizar', { clave })
  const filas = filasDeTabla(modelo, seq, filtro)
  useEffect(() => { recien.current.clear() }, [modelo])
  useEffect(() => {
    if (!pendiente.current || !tabla.current) return
    const { clave, c } = pendiente.current
    pendiente.current = null
    const el = tabla.current.querySelector<HTMLElement>('tr[data-clave="' + clave + '"] [data-c="' + c + '"]')
    if (el) el.focus()
  })
  const enfocar = (i: number, c: number) => {
    const el = tabla.current && tabla.current.querySelector<HTMLElement>('[data-f="' + i + '"][data-c="' + c + '"]')
    if (el) el.focus()
  }
  const tecla = (i: number, c: number, clave: string) => (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, commit: () => void) => {
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault(); commit()
      pendiente.current = { clave, c }
      const dir = e.key === 'ArrowUp' ? -1 : 1
      cambiar('Movió ' + (seq.find(s => s.clave === clave)?.codigo || 'una actividad'), (_p, m) => { moverEnSecuencia(m, clave, dir) })
      return
    }
    if (e.key === 'Enter' || (e.key === 'ArrowDown' && !e.altKey)) { e.preventDefault(); commit(); enfocar(i + 1, c) }
    if (e.key === 'ArrowUp' && !e.altKey) { e.preventDefault(); commit(); enfocar(i - 1, c) }
  }
  /** Guarda la celda con su tipo (como `cambiarCampo` de la ficha), salvo que sea el segundo guardado de lo mismo. */
  const guardarCelda = <K extends CampoCelda>(clave: string, campo: K, et: string, v: Actividad[K]) => {
    const marca = clave + ':' + campo, json = JSON.stringify(v)
    if (recien.current.get(marca) === json) return
    recien.current.set(marca, json)
    cambiar('Editó ' + et, (_p, m) => { const a = m.actividades[clave]; if (a) a[campo] = v })
  }
  /** Las celdas de texto: lo que lee `Entrada` es texto, «?», N/A o vacío (`Texto` de tipos.ts). */
  const set = (clave: string, campo: 'responsable' | 'entregable', et: string) => (v: unknown) =>
    guardarCelda(clave, campo, et, typeof v === 'string' ? v : null)
  const setNumero = (clave: string, campo: 'tProceso' | 'tEspera', et: string) => (v: unknown) => { const r = numeroDeFicha(v); if (r.ok) guardarCelda(clave, campo, et, r.valor) }
  const agregar = (todos: string[]) => {
    const { nombres, recortada } = nombresQueCaben(modelo, todos)
    if (recortada) avisar(AVISO_TOPE_ACTIVIDADES)
    if (!nombres.length) return
    cambiar(nombres.length === 1 ? 'Agregó «' + nombres[0] + '»' : 'Agregó ' + nombres.length + ' actividades', (_p, m) => { agregarActividades(m, destino, nombres) })
  }
  const elim = eliminadasFrenteAsis(asis, modelo)
  return (
    <>
      <div className="barra">
        <label className="barra__f">Mostrar
          <select id="filtro-act" className="kz-input" value={filtro} onChange={e => setFiltro(e.target.value as FiltroTabla)}>
            <option value="todas">Todas ({seq.length})</option>
            {FILTROS_TABLA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
          </select></label>
        <span className="barra__sep" />
        <Boton tamano="sm" disabled={bloq} onClick={() => abrirModal({ tipo: 'pegar', destino })}>Pegar lista</Boton>
      </div>
      <p className="nota">Para revisar en bloque. Escribe «?» si aún no se sabe y «n/a» si no aplica; «0» es cero. Alt+↑/↓ mueve la fila y la renumera. El número abre la ficha completa.</p>
      <div className="kz-grid-wrap" ref={tabla}>
        <table className="kz-grid grid-edit">
          <thead><tr>
            {columnasDeTabla(!!asis).map(c => <th key={c} scope="col">{c}</th>)}
          </tr></thead>
          <tbody>
            {filas.map((s, i) => {
              const a: Actividad = modelo.actividades[s.clave]
              const f = faseDe(modelo, s.clave)
              const cambio = asis ? cambioFrenteAsis(asis, modelo, a) : null
              const c = completitud(a)
              const idFila = 'tabla-fila-' + s.clave
              return (
                <tr key={s.clave} data-clave={s.clave} className={cx(a.estado === 'sugerencia' && 'kz-grid__row--ia', seleccion === s.clave && 'kz-grid__row--sel')}>
                  <td className="kz-grid__id"><button type="button" className="celda-id" onClick={() => abrir(s.clave)} aria-label={'Abrir la ficha de ' + a.nombre}>{s.codigo || '—'}</button><span id={idFila} className="kz-sr">{(s.codigo || 'Sin fase') + ' · ' + a.nombre}</span></td>
                  <td className="kz-grid__name"><Entrada data-f={i} data-c={1} aria-label="Actividad" aria-describedby={idFila} className="celda celda--nombre" disabled={bloq} valor={a.nombre} onCommit={v => { if (typeof v === 'string' && v) guardarCelda(s.clave, 'nombre', 'el nombre', v) }} onTecla={tecla(i, 1, s.clave)} /></td>
                  <td><select data-f={i} data-c={2} aria-label="Fase" aria-describedby={idFila} className="celda" disabled={bloq} value={f ? f.id : '__sin'} onChange={e => { const fase = e.target.value; cambiar('Cambió de fase «' + a.nombre + '»', (_p, m) => { ponerEnFase(m, s.clave, fase) }) }}>
                    {modelo.fases.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}<option value="__sin">Sin fase</option></select></td>
                  <td><Entrada data-f={i} data-c={3} aria-label="Responsable" aria-describedby={idFila} list="roles-lista" modo="especial" className="celda" disabled={bloq} valor={a.responsable} onCommit={set(s.clave, 'responsable', 'el responsable')} onTecla={tecla(i, 3, s.clave)} /></td>
                  <td><Entrada data-f={i} data-c={4} aria-label="Entregable" aria-describedby={idFila} modo="especial" className="celda" disabled={bloq} valor={a.entregable} onCommit={set(s.clave, 'entregable', 'el entregable')} onTecla={tecla(i, 4, s.clave)} /></td>
                  <td className="kz-grid__num"><span className="celda-num"><Entrada data-f={i} data-c={5} aria-label="Tiempo de proceso" aria-describedby={idFila} modo="numero" className="celda celda--num" disabled={bloq} valor={a.tProceso} onCommit={setNumero(s.clave, 'tProceso', 'el tiempo de proceso')} onTecla={tecla(i, 5, s.clave)} /><span className="celda-u">{a.unidad}</span></span></td>
                  <td className="kz-grid__num"><span className="celda-num"><Entrada data-f={i} data-c={6} aria-label="Tiempo de espera" aria-describedby={idFila} modo="numero" className="celda celda--num" disabled={bloq} valor={a.tEspera} onCommit={setNumero(s.clave, 'tEspera', 'el tiempo de espera')} onTecla={tecla(i, 6, s.clave)} /><span className="celda-u">{a.unidad}</span></span></td>
                  <td className="kz-grid__num"><span className="celda-datos">{c.resp}/{c.total}{c.preg ? <b className="lf__q"> ?{c.preg}</b> : null}</span></td>
                  <td><button type="button" className="celda-estado" onClick={() => abrir(s.clave)} aria-describedby={idFila}><EstadoConfirmacion estado={a.estado} compacto /><span className="kz-sr"> · ver estado y ficha</span></button></td>
                  {asis && <td>{cambio && <span className={'cambio cambio--' + cambio}>{cambio === 'nueva' ? 'Nueva' : 'Modificada'}</span>}</td>}
                </tr>
              )
            })}
            {!bloq && (
              <tr className="kz-grid__new">
                <td className="kz-grid__id">+</td>
                <td colSpan={asis ? 9 : 8}>
                  <div className="alta">
                    <input id="alta-actividad" className="celda alta__in" value={nuevo} maxLength={TOPES.texto} placeholder="Escribe una actividad y pulsa Enter · pega una lista para crear varias"
                      readOnly={llenas} {...apagadoPorTope(llenas ? TITULO_TOPE_ACTIVIDADES : null, 'alta-actividad-tope')}
                      onChange={e => setNuevo(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && nuevo.trim()) { e.preventDefault(); if (!llenas) agregar(lineasDe(nuevo)); setNuevo('') } }}
                      onPaste={e => { const t = e.clipboardData.getData('text'); if (esListaPegada(t)) { e.preventDefault(); if (!llenas) agregar(lineasDe(t)) } }} />
                    <NotaTope id="alta-actividad-tope" motivo={llenas ? TITULO_TOPE_ACTIVIDADES : null} />
                    <label className="alta__dest">en <select id="alta-destino" className="celda" value={destino} onChange={e => setDestino(e.target.value)}>
                      <option value="__sin">Sin fase</option>{modelo.fases.map(x => <option key={x.id} value={x.id}>{x.nombre} (al final)</option>)}</select></label>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <datalist id="roles-lista">{rolesL.map(r => <option key={r} value={r} />)}</datalist>
      </div>
      {asis && elim.length > 0 && <p className="nota">Quitadas frente al As-Is: {elim.map(a => '«' + a.nombre + '»').join(', ')}.</p>}
    </>
  )
}
