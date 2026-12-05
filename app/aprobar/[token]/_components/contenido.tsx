/* El contenido de /aprobar/[token]: lo que pintaba reference/captura/prototipo/src/fotografia.js en la hoja
   (líneas 15-46, 69-70 y 150-161), en el mismo orden y con los mismos textos: datos del proceso (código,
   versión, quién lo envía y cuándo), índice, «En pocas palabras» y alcance, SIPOC, diagrama, el proceso paso a
   paso por fases y formatos, y el pie. Componente de SERVIDOR (Task 7.6): recibe lo que ya calculó la capa
   (`ContenidoPublico`, el SVG como data URL, el nombre del remitente y la fecha) y lo pinta como texto: React
   escapa todo, y nunca hay `dangerouslySetInnerHTML`. Cambios frente al prototipo, y solo estos:
   - El HTML armado a mano con `esc` pasa a JSX; las clases llevan el prefijo `apr-` (aprobar.css).
   - El diagrama es un <img> con el SVG como data URL y zoom con botones (diagrama-zoom.tsx), no el SVG en
     línea con «Ver a tamaño real».
   - La meta y el pie salen de la solicitud (remitente, `enviada_at`, versión y número), con la fecha en Bogotá. */
import { Fragment } from 'react'
import { ANCLA_FORMATOS, type ContenidoPublico, type PasoPublico } from '@/lib/captura/fotografia'
import type { Fragmento, Sipoc } from '@/lib/captura/narrador'
import { bloquesDelRelato } from '@/lib/captura/ficha'
import { fechaCorta } from '@/lib/captura/modelo'
import { etiquetaVersion } from '@/lib/captura/aprobacion'
import type { VersionId } from '@/lib/captura/tipos'
import { DiagramaZoom } from './diagrama-zoom'

export interface ContenidoProps {
  datos: ContenidoPublico
  /** `data:image/svg+xml;base64,…`, o null si la solicitud no lleva diagrama. */
  svgDataUrl: string | null
  /** Nombre de quien envió (nunca su correo) y cuándo. */
  remitente: string
  enviadaAt: string
  /** La versión y el número de la SOLICITUD (sus columnas): la etiqueta «As-Is v1» sale de aquí. */
  version: VersionId
  numero: number
}

/** Los fragmentos de un párrafo del narrador (`runs` de fotografia.js). Un `ref` remite a un paso o a los
 *  formatos de esta misma página: su ancla la arma el narrador (`kz_paso_…` o «formatos»), y va tras '#'. */
function Fragmentos({ runs }: { runs: Fragmento[] }) {
  return runs.map((r, i) => {
    if (r.tono === 'falta') return <span key={i} className="apr-falta">{r.t}</span>
    if (r.tono === 'ia') return <span key={i} className="apr-ia">{r.t}</span>
    if (r.tono === 'suave') return <span key={i} className="apr-suave">{r.t}</span>
    if (r.ref) return <a key={i} href={'#' + r.ref.ancla}><b>{r.t}</b></a>
    return r.b ? <b key={i}>{r.t}</b> : <Fragment key={i}>{r.t}</Fragment>
  })
}

/** Un paso (`pasoHTML`): las ramas seguidas van juntas en una lista. */
function Paso({ p }: { p: PasoPublico }) {
  return (
    <article className="apr-paso" id={p.ancla}>
      <h4><span className="apr-paso__n">{p.numero}.</span> {p.nombre} <span className="apr-paso__cod">{p.codigo}</span></h4>
      {bloquesDelRelato(p.parrafos).map(b => {
        if (b.tipo === 'ramas') return <ul key={b.k} className="apr-ramas">{b.items.map((q, j) => <li key={j}><Fragmentos runs={q.runs} /></li>)}</ul>
        if (b.tipo === 'importante') return <p key={b.k} className="apr-aviso apr-aviso--imp"><b>Importante:</b> <Fragmentos runs={b.runs} /></p>
        if (b.tipo === 'atencion') return <p key={b.k} className="apr-aviso apr-aviso--aten"><b>Atención:</b> <Fragmentos runs={b.runs} /></p>
        if (b.tipo === 'falta') return <p key={b.k} className="apr-nota"><Fragmentos runs={b.runs} /></p>
        return <p key={b.k}><Fragmentos runs={b.runs} /></p>
      })}
    </article>
  )
}

/** El SIPOC (`sipocHTML`). */
function TablaSipoc({ sp }: { sp: Sipoc }) {
  const cols = [['S', 'Proveedores', sp.proveedores], ['I', 'Entradas', sp.entradas], ['P', 'Proceso', sp.proceso],
    ['O', 'Salidas', sp.salidas], ['C', 'Clientes', sp.clientes]] as const
  return (
    <div className="apr-sipoc">
      {cols.map(([l, n, xs]) => (
        <div key={l} className="apr-sipoc__c">
          <div className="apr-sipoc__cab"><span className="apr-sipoc__l">{l}</span>{n}</div>
          {xs.length ? (
            <ul>
              {xs.map((x, i) => (
                <li key={i}>
                  {'pasos' in x
                    ? <><b>{i + 1}. {x.t}</b>{x.pasos ? <><br /><span className="apr-suave">{x.pasos}</span></> : null}</>
                    : <>{x.t}{x.externo ? <> <span className="apr-suave">(externo)</span></> : null}</>}
                </li>
              ))}
            </ul>
          ) : <p className="apr-falta">Por definir</p>}
        </div>
      ))}
    </div>
  )
}

export function Contenido({ datos, svgDataUrl, remitente, enviadaAt, version, numero }: ContenidoProps) {
  const { cabecera: c } = datos
  const etiqueta = etiquetaVersion(version, numero)
  const fecha = fechaCorta(enviadaAt)
  const meta = [c.codigoDoc || null, etiqueta, 'enviado' + (remitente ? ' por ' + remitente : '') + ' el ' + fecha].filter(Boolean).join(' · ')
  const hayFormatos = datos.formatos.length > 0
  return (
    <div className="apr-hoja">
      <p className="apr-meta">{meta}</p>
      <h1>{c.nombre}</h1>
      {c.objetivo ? <p className="apr-obj">{c.objetivo}</p> : null}
      <nav className="apr-indice" aria-label="Contenido">
        <a href="#resumen">En pocas palabras</a><a href="#sipoc">SIPOC</a><a href="#diagrama">Diagrama</a><a href="#pasos">El proceso paso a paso</a>
        {hayFormatos ? <a href={'#' + ANCLA_FORMATOS}>Formatos</a> : null}
      </nav>
      <section id="resumen">
        <h2>En pocas palabras</h2>
        <div className="apr-caja">{datos.resumen.map((p, i) => <p key={i}><Fragmentos runs={p.runs} /></p>)}</div>
        {datos.alcance.length ? <><h3>Alcance</h3>{datos.alcance.map((p, i) => <p key={i}><Fragmentos runs={p.runs} /></p>)}</> : null}
      </section>
      <section id="sipoc"><h2>SIPOC</h2><TablaSipoc sp={datos.sipoc} /></section>
      <section id="diagrama">
        <h2>Diagrama</h2>
        {svgDataUrl ? <DiagramaZoom src={svgDataUrl} /> : <p className="apr-nota">El diagrama no se pudo incluir en esta fotografía.</p>}
      </section>
      <section id="pasos">
        <h2>El proceso paso a paso</h2>
        {datos.comoLeer.map((p, i) => <p key={i} className="apr-nota"><Fragmentos runs={p.runs} /></p>)}
        {datos.fases.map(f => (
          <section key={f.indice} className="apr-fase">
            <h3>Fase {f.indice}: {f.nombre}</h3>
            {f.intro.map((p, i) => <p key={i} className="apr-fase__intro"><Fragmentos runs={p.runs} /></p>)}
            {f.pasos.map((p, i) => <Paso key={i} p={p} />)}
          </section>
        ))}
      </section>
      {hayFormatos ? (
        <section id={ANCLA_FORMATOS}>
          <h2>Formatos</h2>
          <ul className="apr-formatos">
            {datos.formatos.map(x => (
              <li key={x.n}>
                <b>Anexo {x.n}</b> · {[x.codigo, x.nombre].filter(Boolean).join(' · ')}{x.version ? ' (v' + x.version + ')' : ''}{' '}
                <span className="apr-suave">· se usa en {x.usos.join(', ')}</span>
              </li>
            ))}
          </ul>
          <p className="apr-nota">Los archivos de los formatos no van en esta fotografía.</p>
        </section>
      ) : null}
      <p className="apr-pie">Fotografía de {etiqueta} tomada el {fecha} con Kaze · Captura de procesos. Si el proceso cambia, recibirás una nueva.</p>
    </div>
  )
}
