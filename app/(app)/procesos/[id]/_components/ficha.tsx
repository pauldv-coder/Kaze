'use client'

/* La ficha de una actividad. Port de `FichaActividad` (reference/captura/prototipo/src/actividades.jsx:300-452) y
   de `SeccionFormatos` (454-555) sin cambiar textos, orden ni comportamiento. Cambios:
   - `SeccionFormatos` sin subir ni descargar archivos (Task 4.10; llega con la 6.2, a Storage): fuera la zona
     para soltar, «elige uno», «Cambiar» y «Descargar». Nombre, código, versión, enlace, «Usar uno ya
     registrado» y «Quitar» funcionan. Un formato que ya trae archivo dice su nombre y tamaño.
   - «Abrir enlace» solo con un enlace http(s) (`enlaceAbrible`): el enlace es texto libre del documento.
   - Lo que el documento no admite no se guarda (spec §5.3): en «Tiempo de proceso» y «Tiempo de espera», un
     texto que no es número (el prototipo lo guardaba, y daba `estructura` y paraba los guardados); el campo
     vuelve a lo guardado al salir. «Nombre» vacío no cambia nada, como en el prototipo.
   - Topes (spec §5.3): con `TOPES.formatosPorActividad` formatos, «+ Adjuntar formato» y «Usar uno ya
     registrado» se apagan (`aria-disabled`, sin soltar el foco) y su `title` lo dice; los textos llevan
     `maxLength`.
   - El foco: «+ Adjuntar formato» abre el formulario con el foco en «Nombre del formato», y al guardar o
     cancelar vuelve a «+ Adjuntar formato». En el prototipo caía al `body`.
   - El relato lo narra `narrar` (lo arma la vista Caracterizar una vez por versión, Task 4.6c). */
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Boton, EstadoConfirmacion, IconoBPMN } from '@/components/kaze'
import {
  completitud, EJECUCION, eliminarActividad, faseDe, fechaCorta, formatosDelModelo, normalizarTexto, nuevoFormato, plural,
  ponerEnFase, roles, SECCIONES_FICHA, tieneValor,
} from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { vacioOPregunta } from '@/lib/captura/fases'
import { porcentaje, usosDe } from '@/lib/captura/listar'
import { enlaceAbrible, numeroDeFicha, tamanoLegible, topeFormatos } from '@/lib/captura/ficha'
import type { ActividadSecuenciada } from '@/lib/captura/secuencia'
import type { PasoNarrado } from '@/lib/captura/narrador'
import type { Actividad, ProcesoVista, VersionVista } from '@/lib/captura/tipos'
import type { Cambiar } from '../editor'
import { apagadoPorTope, Aviso, BotonTope, Campo, Confirmar, cx, NotaTope, Sugerencia } from './ui'
import { SeccionEventos } from './eventos'
import { DecisionesDeActividad } from './decisiones'
import { VistaRelato } from './relato'

const UNIDADES: [string, string][] = [['min', 'min'], ['h', 'h'], ['días', 'días']]

/** Lo que guarda un campo de texto de la ficha (`Texto` de tipos.ts): el modo 'especial' da texto, «?» o N/A. */
const texto = (v: unknown): string | null => (typeof v === 'string' ? v : null)

/** Los campos de la ficha que son `Texto` (los que guarda `set` tal cual los lee el campo). */
type CampoTexto = 'nombre' | 'descripcion' | 'responsable' | 'departamento' | 'apoyo' | 'entradas' | 'entregable' | 'receptor'
  | 'criterio' | 'frecuencia' | 'herramientas' | 'documentos' | 'reglas' | 'problemas' | 'fuente'

export interface FichaActividadProps {
  proc: ProcesoVista; modelo: VersionVista; clave: string; seq: ActividadSecuenciada[]; bloq: boolean; cambiar: Cambiar
  onEliminada: () => void; narrar: (clave: string) => PasoNarrado | null
}

export function FichaActividad({ proc, modelo, clave, seq, bloq, cambiar, onEliminada, narrar }: FichaActividadProps) {
  const [borrar, setBorrar] = useState(false)
  const ref = useRef<HTMLElement>(null)
  // Cancelar «Eliminar actividad» devuelve el foco a ese botón (fix round 1): el «Cancelar» que lo tenía se va.
  const volverAEliminar = useRef(false)
  useLayoutEffect(() => {
    if (!volverAEliminar.current) return
    volverAEliminar.current = false
    Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.ficha__pie button') ?? []).find(b => b.textContent === 'Eliminar actividad')?.focus()
  })
  // Al pasar a otra actividad desde abajo, subir al comienzo de la ficha.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const cab = document.querySelector('.kz-head')
    const tope = cab && getComputedStyle(cab).position === 'sticky' ? cab.getBoundingClientRect().bottom : 0
    if (el.getBoundingClientRect().top < tope) { el.style.scrollMarginTop = (tope + 56) + 'px'; el.scrollIntoView({ block: 'start' }) }
  }, [])
  const a = modelo.actividades[clave]
  if (!a) return null
  const i = seq.findIndex(x => x.clave === clave)
  const s: Partial<ActividadSecuenciada> = seq[i] || {}
  const f = faseDe(modelo, clave)
  const nf = f ? modelo.fases.indexOf(f) + 1 : null
  const numerada = s.numero != null
  const previa = numerada && i > 0 && seq[i - 1].numero != null ? seq[i - 1] : null
  const siguiente = numerada && seq[i + 1] && seq[i + 1].numero != null ? seq[i + 1] : null
  const aPrev = previa && modelo.actividades[previa.clave]
  const aSig = siguiente && modelo.actividades[siguiente.clave]
  const c = completitud(a)
  const etq = s.codigo || '«' + a.nombre + '»'
  const cambiarCampo = <K extends keyof Actividad>(campo: K, et: string, v: Actividad[K]) =>
    cambiar('Editó ' + et + ' de ' + etq, (_p, m) => { const x = m.actividades[clave]; if (x) x[campo] = v })
  const set = (campo: CampoTexto, et: string) => (v: unknown) => cambiarCampo(campo, et, texto(v))
  const setNumero = (campo: 'tProceso' | 'tEspera', et: string) => (v: unknown) => { const r = numeroDeFicha(v); if (r.ok) cambiarCampo(campo, et, r.valor) }
  const usos = usosDe(modelo, clave)
  const sesiones = (proc.sesiones || []).filter(x => x.fecha).slice().sort((x, y) => String(y.fecha).localeCompare(String(x.fecha)))
  const fuentes = sesiones.map(x => 'Entrevista ' + fechaCorta(x.fecha))
  const rolesL = roles(modelo)
  const id = (x: string) => 'fa-' + x
  const titulo = (sid: string) => {
    const S = SECCIONES_FICHA.find(x => x.id === sid)
    if (!S) return null
    const k = completitud(a, S.campos)
    return (
      <h3 className="ficha__st">{S.titulo}
        <span className={cx('ficha__sn', k.completa && 'ficha__sn--ok')}>{k.completa ? '✓ ' : ''}{k.resp} de {k.total}{k.preg ? ' · ' + k.preg + ' ?' : ''}</span>
      </h3>
    )
  }
  // Igual que la anterior: responsable, departamento y frecuencia suelen repetirse de una actividad a la siguiente.
  const comoAnterior = (campo: 'responsable' | 'departamento' | 'frecuencia', et: string, de: string) => !bloq && vacioOPregunta(a[campo]) && aPrev && previa && tieneValor(aPrev[campo])
    ? <Sugerencia texto={String(aPrev[campo])} de={de + ' de ' + previa.codigo} onUsar={() => set(campo, et)(aPrev[campo])} /> : null
  const sug = {
    responsable: comoAnterior('responsable', 'el responsable', 'responsable'),
    departamento: comoAnterior('departamento', 'el departamento', 'departamento'),
    frecuencia: comoAnterior('frecuencia', 'la frecuencia', 'frecuencia'),
    entradas: !bloq && vacioOPregunta(a.entradas) && aPrev && previa && tieneValor(aPrev.entregable)
      ? <Sugerencia texto={String(aPrev.entregable)} de={'entregable de ' + previa.codigo} onUsar={() => set('entradas', 'las entradas')(aPrev.entregable)} /> : null,
    receptor: !bloq && vacioOPregunta(a.receptor) && aSig && siguiente && tieneValor(aSig.responsable) && aSig.responsable !== a.responsable
      ? <Sugerencia texto={String(aSig.responsable)} de={'responsable de ' + siguiente.codigo} onUsar={() => set('receptor', 'el receptor')(aSig.responsable)} /> : null,
    fuente: !bloq && vacioOPregunta(a.fuente) && fuentes[0]
      ? <Sugerencia texto={fuentes[0]} de="la última entrevista" onUsar={() => set('fuente', 'la fuente')(fuentes[0])} /> : null,
  }
  return (
    <article className="ficha" ref={ref} aria-labelledby={id('t')}>
      <header className="ficha__cab">
        <div className="ficha__meta">
          <span className="ficha__cod">{s.codigo || 'Sin número'}</span>
          <span>{f ? 'Fase ' + nf + ' · ' + f.nombre : 'Sin fase: ubícala en una fase para darle número'}</span>
          <EstadoConfirmacion estado={a.estado} fuente={tieneValor(a.fuente) ? String(a.fuente) : undefined} />
        </div>
        <h2 className="ficha__t" id={id('t')}>{a.nombre}</h2>
        <div className="ficha__prog">
          <span className="ficha__barra" aria-hidden="true"><i style={{ width: porcentaje(c.resp, c.total) + '%' }} /></span>
          <span>{c.resp} de {c.total} datos{c.preg ? ' · ' + plural(c.preg, 'por preguntar', 'por preguntar') : ''}{c.completa ? ' · completa' : ''}</span>
        </div>
        {a.estado === 'sugerencia' && (
          <Aviso tono="ia" acciones={!bloq && [<Boton key="a" tamano="sm" variante="primario" onClick={() => cambiar('Aceptó la sugerencia «' + a.nombre + '»', (_p, m) => { const x = m.actividades[clave]; if (x) x.estado = 'confirmado' })}>Aceptar</Boton>,
            <Boton key="d" tamano="sm" variante="destructivo" onClick={() => { cambiar('Descartó la sugerencia «' + a.nombre + '»', (_p, m) => { eliminarActividad(m, clave) }); onEliminada() }}>Descartar</Boton>]}>
            Propuesta por la IA{tieneValor(a.evidencia) ? <>, a partir de: <q>{a.evidencia}</q></> : '.'} Revísala antes de aceptarla.
          </Aviso>
        )}
      </header>
      <div className="ficha__secciones">
        <section className="ficha__sec" aria-label="Básico">
          {titulo('basico')}
          <Campo id={id('nom')} etiqueta="Nombre (verbo + objeto)" modo="texto" tri={false} disabled={bloq} valor={a.nombre} onCommit={v => { const t = texto(v); if (t) cambiarCampo('nombre', 'el nombre', t) }} />
          <Campo id={id('des')} etiqueta="Descripción" como="textarea" rows={2} disabled={bloq} valor={a.descripcion} onCommit={set('descripcion', 'la descripción')} />
          <div className="campo"><label className="campo__rot" htmlFor={id('fase')}>Fase</label>
            <select id={id('fase')} className="kz-input" disabled={bloq} value={f ? f.id : '__sin'} onChange={e => { const destino = e.target.value; cambiar('Cambió de fase «' + a.nombre + '»', (_p, m) => { ponerEnFase(m, clave, destino) }) }}>
              {modelo.fases.map((x, k) => <option key={x.id} value={x.id}>{k + 1 + ' · ' + x.nombre + (f && f.id === x.id ? '' : ' (al final)')}</option>)}<option value="__sin">Sin fase</option></select>
            <p className="campo__ayuda">Para ubicarla entre otras, arrástrala en «1 · Listar y agrupar».</p></div>
          <Campo id={id('resp')} etiqueta="Responsable (rol)" list={id('roles')} disabled={bloq} valor={a.responsable} onCommit={set('responsable', 'el responsable')} ayuda="Da el carril del diagrama." extra={sug.responsable} />
          <datalist id={id('roles')}>{rolesL.map(r => <option key={r} value={r} />)}</datalist>
          <div className="campo"><span className="campo__rot" id={id('ejl')}>¿Quién la ejecuta?</span>
            <div className="segmento segmento--iconos" role="group" aria-labelledby={id('ejl')}>
              {EJECUCION.map(([v, t]) => <button key={v} type="button" aria-pressed={(a.ejecucion || 'persona') === v} disabled={bloq} onClick={() => cambiarCampo('ejecucion', 'quién la ejecuta', v)}><IconoBPMN nombre={v} tamano={15} /> {t}</button>)}
            </div>
            <p className="campo__ayuda">Es el ícono de la tarea en el diagrama.</p></div>
          <Campo id={id('dep')} etiqueta="Departamento" disabled={bloq} valor={a.departamento} onCommit={set('departamento', 'el departamento')} extra={sug.departamento} />
          <Campo id={id('apo')} etiqueta="Participantes de apoyo" disabled={bloq} valor={a.apoyo} onCommit={set('apoyo', 'el apoyo')} />
        </section>
        <section className="ficha__sec" aria-label="Entradas y entregable">
          {titulo('entradas')}
          <Campo id={id('ent')} etiqueta="Entradas requeridas" disabled={bloq} valor={a.entradas} onCommit={set('entradas', 'las entradas')} extra={sug.entradas} />
          <Campo id={id('entr')} etiqueta="Entregable o resultado" disabled={bloq} valor={a.entregable} onCommit={set('entregable', 'el entregable')} />
          <Campo id={id('rec')} etiqueta="Quién lo recibe" disabled={bloq} valor={a.receptor} onCommit={set('receptor', 'el receptor')} extra={sug.receptor} />
          <label className="check"><input id={id('ext')} type="checkbox" disabled={bloq} checked={!!a.receptorExterno} onChange={e => { const v = e.target.checked; cambiar('Editó el receptor de ' + etq, (_p, m) => { const x = m.actividades[clave]; if (x) x.receptorExterno = v }) }} /> El receptor es externo (otra organización)</label>
          <Campo id={id('cri')} etiqueta="Criterio de aceptación" como="textarea" rows={2} disabled={bloq} valor={a.criterio} onCommit={set('criterio', 'el criterio')} ayuda="Cuándo se da por terminada." />
        </section>
        <section className="ficha__sec" aria-label="Tiempos y volumen">
          {titulo('tiempos')}
          <div className="campo"><label className="campo__rot" htmlFor={id('uni')}>Unidad de tiempo</label>
            <select id={id('uni')} className="kz-input" disabled={bloq} value={a.unidad || 'h'} onChange={e => cambiarCampo('unidad', 'la unidad', e.target.value)}>{UNIDADES.map(u => <option key={u[0]} value={u[0]}>{u[1]}</option>)}</select></div>
          <Campo id={id('tp')} etiqueta={'Tiempo de proceso (' + (a.unidad || 'h') + ')'} modo="numero" disabled={bloq} valor={a.tProceso} onCommit={setNumero('tProceso', 'el tiempo de proceso')} />
          <Campo id={id('te')} etiqueta={'Tiempo de espera (' + (a.unidad || 'h') + ')'} modo="numero" disabled={bloq} valor={a.tEspera} onCommit={setNumero('tEspera', 'el tiempo de espera')} ayuda="Aparte del tiempo de proceso; 0 es cero." />
          <Campo id={id('fr')} etiqueta="Frecuencia o volumen" disabled={bloq} valor={a.frecuencia} onCommit={set('frecuencia', 'la frecuencia')} extra={sug.frecuencia} />
        </section>
        <section className="ficha__sec" aria-label="Recursos">
          {titulo('recursos')}
          <Campo id={id('her')} etiqueta="Software o herramientas" disabled={bloq} valor={a.herramientas} onCommit={set('herramientas', 'las herramientas')} />
          <Campo id={id('doc')} etiqueta="Documentos y sistemas" disabled={bloq} valor={a.documentos} onCommit={set('documentos', 'los documentos')} />
        </section>
        <SeccionFormatos a={a} clave={clave} modelo={modelo} bloq={bloq} cambiar={cambiar} etq={etq} id={id} />
        <section className="ficha__sec" aria-label="Reglas y problemas">
          {titulo('reglas')}
          <Campo id={id('reg')} etiqueta="Reglas de negocio" como="textarea" rows={2} disabled={bloq} valor={a.reglas} onCommit={set('reglas', 'las reglas')} />
          <Campo id={id('pro')} etiqueta="Problemas, excepciones y observaciones" como="textarea" rows={2} disabled={bloq} valor={a.problemas} onCommit={set('problemas', 'los problemas')} />
        </section>
        <section className="ficha__sec" aria-label="Fuente y confirmación">
          {titulo('fuente')}
          <Campo id={id('fue')} etiqueta="Fuente de la información" modo="texto" tri={false} list={id('fuentes')} disabled={bloq} valor={a.fuente} onCommit={set('fuente', 'la fuente')} extra={sug.fuente} />
          <datalist id={id('fuentes')}>{fuentes.map(x => <option key={x} value={x} />)}</datalist>
          {a.estado !== 'sugerencia' && (
            <div className="campo"><span className="campo__rot" id={id('est')}>Estado</span>
              <div className="segmento" role="group" aria-labelledby={id('est')}>
                <button type="button" aria-pressed={a.estado === 'confirmado'} disabled={bloq} onClick={() => cambiarCampo('estado', 'el estado', 'confirmado')}>Confirmada</button>
                <button type="button" aria-pressed={a.estado === 'pregunta'} disabled={bloq} onClick={() => cambiarCampo('estado', 'el estado', 'pregunta')}>Pregunta abierta</button>
              </div></div>
          )}
        </section>
        <SeccionEventos a={a} clave={clave} modelo={modelo} seq={seq} bloq={bloq} cambiar={cambiar} etq={etq} id={id} />
        <section className="ficha__sec ficha__sec--ancha" aria-label="Decisión">
          <h3 className="ficha__st">Decisión después de esta actividad
            <span className="ficha__sn">{modelo.decisiones.some(d => d.origen === clave) ? '' : 'ninguna'}</span></h3>
          <DecisionesDeActividad modelo={modelo} clave={clave} bloq={bloq} cambiar={cambiar} />
        </section>
        <VistaRelato modelo={modelo} clave={clave} bloq={bloq} cambiar={cambiar} etq={etq} narrar={narrar} />
      </div>
      {!bloq && (
        <footer className="ficha__pie">
          {borrar
            ? <Confirmar texto={usos ? 'Se eliminará. ' + plural(usos, 'decisión la usa y pasará', 'decisiones la usan y pasarán') + ' a «Revisar».' : '¿Eliminar esta actividad?'}
                onSi={() => { cambiar('Eliminó «' + a.nombre + '»', (_p, m) => { eliminarActividad(m, clave) }); onEliminada() }}
                onNo={() => { volverAEliminar.current = true; setBorrar(false) }} />
            : <Boton tamano="sm" variante="destructivo" onClick={() => setBorrar(true)}>Eliminar actividad</Boton>}
        </footer>
      )}
    </article>
  )
}

/* ---------- Formatos y adjuntos ---------- */

interface BorradorFormato { nombre: string; codigo: string; version: string; enlace: string }
const vacioFormato = (): BorradorFormato => ({ nombre: '', codigo: '', version: '', enlace: '' })

interface SeccionFormatosProps {
  a: Actividad; clave: string; modelo: VersionVista; bloq: boolean; cambiar: Cambiar; etq: string; id: (x: string) => string
}

function SeccionFormatos({ a, clave, modelo, bloq, cambiar, etq, id }: SeccionFormatosProps) {
  const [form, setForm] = useState<BorradorFormato | null>(null)
  const [msg, setMsg] = useState('')
  const raiz = useRef<HTMLElement>(null)
  const idTope = useId()
  /** Abrir enfoca «Nombre del formato»; cerrar devuelve el foco a «+ Adjuntar formato» (ver la cabecera). Lo pide
   *  el botón que se pulsó: el formulario abre y cierra solo por ellos. */
  const enfocar = useRef<'form' | 'boton' | null>(null)
  const abierto = form !== null
  /** Tras «Quitar» (Task 4.13): la posición del que se quitó. El foco va al formato que ocupa su lugar o, si no queda
   *  ninguno después, a «+ Adjuntar formato»; antes caía al `body`. */
  const trasQuitar = useRef<number | null>(null)
  useLayoutEffect(() => {
    const i = trasQuitar.current
    const caja = raiz.current
    if (i === null || !caja) return
    trasQuitar.current = null
    const siguiente = caja.querySelectorAll<HTMLElement>('.fmt')[i]
    const destino = siguiente
      ? siguiente.querySelector<HTMLElement>('.fmt__acc a, .fmt__acc button')
      : Array.from(caja.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === '+ Adjuntar formato')
    destino?.focus()
  })
  useEffect(() => {
    const destino = enfocar.current
    enfocar.current = null
    const caja = raiz.current
    if (!destino || !caja) return
    if (destino === 'form') caja.querySelector<HTMLElement>('[id="' + id('fmn') + '"]')?.focus()
    else Array.from(caja.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent === '+ Adjuntar formato')?.focus()
    // Solo al abrir o cerrar el formulario; `id` da lo mismo en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto])
  const cerrar = () => { enfocar.current = 'boton'; setForm(null); setMsg('') }
  const lista = a.formatos || []
  const otros = formatosDelModelo(modelo).filter(f => !lista.some(x => normalizarTexto(x.codigo || x.nombre) === f.llave))
  const tope = topeFormatos(a)
  const upd = (et: string, fn: (x: Actividad) => void) => cambiar(et + ' en ' + etq, (_p, m) => { const x = m.actividades[clave]; if (x) { x.formatos = (x.formatos || []).slice(); fn(x) } })
  const guardar = (e: FormEvent) => {
    e.preventDefault()
    const f = form
    if (!f) return
    if (!f.nombre.trim()) { setMsg('Escribe el nombre del formato.'); return }
    if (!tope) upd('Adjuntó «' + f.nombre.trim() + '»', x => { x.formatos.push(nuevoFormato({ nombre: f.nombre.trim(), codigo: f.codigo.trim() || null, version: f.version.trim() || null, archivo: null, enlace: f.enlace.trim() || null })) })
    cerrar()
  }
  const reusar = (llave: string) => {
    const f = otros.find(x => x.llave === llave)
    if (!f || tope) return
    upd('Usó el formato «' + f.nombre + '»', x => { x.formatos.push(nuevoFormato({ nombre: f.nombre, codigo: f.codigo, version: f.version, archivo: f.archivo, enlace: f.enlace })) })
  }
  const campo = (k: keyof BorradorFormato, sufijo: string, rotulo: string, placeholder: string, tipo?: string) => form && (
    <div className="campo"><label className="campo__rot" htmlFor={id(sufijo)}>{rotulo}</label>
      <input id={id(sufijo)} className="kz-input" type={tipo} maxLength={TOPES.texto} value={form[k]}
        onChange={e => setForm({ ...form, [k]: e.target.value })} placeholder={placeholder} /></div>
  )
  return (
    <section ref={raiz} className="ficha__sec" aria-label="Formatos y adjuntos">
      <h3 className="ficha__st">Formatos y adjuntos<span className="ficha__sn">{lista.length ? plural(lista.length, 'formato', 'formatos') : 'ninguno'}</span></h3>
      {lista.length === 0 && !form && <p className="nota">Los formatos, plantillas o tablas que se usan en esta actividad. Quedan en el anexo del documento y la tarea lleva una hoja en el diagrama.</p>}
      {lista.length > 0 && (
        <ul className="fmts">
          {lista.map((f, i) => {
            const enlace = enlaceAbrible(f.enlace)
            return (
              <li key={f.id} className="fmt">
                <IconoBPMN nombre="hoja" tamano={18} />
                <div className="fmt__txt">
                  <span className="fmt__nom">{f.codigo && <b className="cod">{f.codigo} </b>}{f.nombre}{f.version ? ' · v' + f.version : ''}</span>
                  <span className="fmt__meta">{f.archivo ? f.archivo.nombre + ' · ' + tamanoLegible(f.archivo.tamano) : f.enlace ? 'Enlace' : 'Sin archivo adjunto'}</span>
                </div>
                <div className="kz-row fmt__acc">
                  {enlace && <a className="kz-link" href={enlace} target="_blank" rel="noopener noreferrer">Abrir enlace</a>}
                  {!bloq && <button type="button" className="kz-link" onClick={() => { trasQuitar.current = i; upd('Quitó «' + f.nombre + '»', x => { x.formatos = x.formatos.filter(y => y.id !== f.id) }) }}>Quitar</button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {!bloq && !form && (
        <div className="kz-row">
          <BotonTope tamano="sm" tope={tope} onClick={() => { enfocar.current = 'form'; setForm(vacioFormato()); setMsg('') }}>+ Adjuntar formato</BotonTope>
          {otros.length > 0 && (
            <select className="kz-input fmt__reusar" aria-label="Usar un formato ya registrado" value="" {...apagadoPorTope(tope, idTope)} onChange={e => reusar(e.target.value)}>
              <option value="">Usar uno ya registrado…</option>
              {otros.map(f => <option key={f.llave} value={f.llave}>{(f.codigo ? f.codigo + ' · ' : '') + f.nombre}</option>)}
            </select>
          )}
          {otros.length > 0 && <NotaTope id={idTope} motivo={tope} />}
        </div>
      )}
      {form && (
        <form className="fmt-form" onSubmit={guardar} aria-label="Adjuntar formato">
          <div className="rejilla-3">
            {campo('nombre', 'fmn', 'Nombre del formato', 'Formato de conciliación bancaria')}
            {campo('codigo', 'fmc', 'Código', 'FT-CON-01')}
            {campo('version', 'fmv', 'Versión', '3')}
          </div>
          {campo('enlace', 'fme', 'Enlace (opcional)', 'https://… donde vive la versión vigente', 'url')}
          <div className="kz-row"><Boton tamano="sm" variante="primario" type="submit">Guardar formato</Boton><Boton tamano="sm" type="button" onClick={cerrar}>Cancelar</Boton></div>
        </form>
      )}
      {msg && <p className="nota" role="status">{msg}</p>}
    </section>
  )
}
