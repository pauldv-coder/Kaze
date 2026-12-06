'use client'

/* «Tu respuesta», con el acceso ya comprobado (Task 7.6, §6.3). Port del panel de
   reference/captura/prototipo/src/fotografia.js (líneas 163-190 y 216-253): el saludo, «Estoy de acuerdo…» /
   «Pido cambios», «¿Qué hay que cambiar?» (obligatorio si pide cambios) y «Enviar mi respuesta» (el CTA),
   con los mismos textos. Cambios, y solo estos:
   - La respuesta la registra el servidor (responderAction) y es definitiva: desaparecen el código KZR1, el
     correo de vuelta, «Copiar la respuesta», Gmail/Outlook/«Mi correo» y «Cambiar mi respuesta» (§6.7).
     En su lugar, lo enviado: «Tu respuesta quedó registrada el …» con la frase del correo del prototipo
     («Doy mi visto bueno a …», «Apruebo …», «Pido cambios en …» y «Cambios que pido:»).
   - Estados nuevos de §6.3: ya respondió («Ya respondiste el …», con su respuesta) y etapa no abierta.
   - Los errores de la acción (textos.ts). Si la cookie venció, no se recarga ni se borra el comentario.
   - El comentario tiene el tope de la capa (MAX_COMENTARIO) y el foco no cae al <body>: tras identificarse
     va a la primera opción (foco.ts) y, al enviar, al resumen.
   - Fix round 1 (§6.5): la cookie del enlace es una para todas las personas, así que la respuesta lleva el
     `testigo` de la cookie con la que se pintó la página; si otro código la reemplazó (otra pestaña), la capa no
     registra nada (`otro_codigo`) y aquí se pide recargar sin borrar el comentario. «¿No eres {nombre}? Escribe
     tu código» vuelve al formulario del código (identificarse otra vez reemplaza la cookie).
   Recibe solo props planas (PersonaPublica, textos y el testigo opaco), nunca ids. Solo `import type` de lib/data. */
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode, type Ref } from 'react'
import { useRouter } from 'next/navigation'
import { MAX_COMENTARIO, etiquetaVersion } from '@/lib/captura/aprobacion'
import { fechaCorta } from '@/lib/captura/modelo'
import type { VersionId } from '@/lib/captura/tipos'
import type { PersonaPublica } from '@/lib/data/aprobacion-publica'
import { responderAction } from '../actions'
import { trasResponder, type TrasResponder } from './textos'
import { tomarFoco } from './foco'
import { FormCodigo } from './form-codigo'

type Eleccion = 'aprobado' | 'cambios'

export interface TuRespuestaProps {
  token: string
  /** El testigo de la cookie con la que se pintó la página (PaginaAprobar): vuelve con la respuesta. */
  testigo: string
  persona: PersonaPublica
  version: VersionId
  numero: number
  /** Nombre y código del proceso, para la frase de lo enviado («Doy mi visto bueno a «…» (PR-CON-01 · As-Is v1).»). */
  proceso: string
  codigoDoc: string
}

export function TuRespuesta({ token, testigo, persona, version, numero, proceso, codigoDoc }: TuRespuestaProps) {
  const router = useRouter()
  const [decision, setDecision] = useState<Eleccion | null>(null)
  const [comentario, setComentario] = useState('')
  const [error, setError] = useState('')
  const [sesion, setSesion] = useState<{ texto: string; boton: string } | null>(null)
  const [otroCodigo, setOtroCodigo] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [refrescando, startTransition] = useTransition()
  const [enviada, setEnviada] = useState<{ decision: Eleccion; comentario: string; fecha: string } | null>(null)
  const raiz = useRef<HTMLElement>(null)
  const caja = useRef<HTMLTextAreaElement>(null)
  const resumen = useRef<HTMLDivElement>(null)

  const etiqueta = etiquetaVersion(version, numero)
  const vobo = persona.etapa === 'vobo'
  const hola = 'Hola, ' + persona.nombre + (persona.cargo ? ' (' + persona.cargo + ')' : '') + '. '
    + (vobo ? 'Te piden tu visto bueno' : 'Te piden tu aprobación') + ' de ' + etiqueta + '.'
  const decSi = vobo ? 'Estoy de acuerdo: doy mi visto bueno' : 'Estoy de acuerdo: apruebo el proceso'
  const ref = '«' + proceso + '» (' + (codigoDoc ? codigoDoc + ' · ' : '') + etiqueta + ')'
  const frase = (d: Eleccion) => (d === 'cambios' ? 'Pido cambios en ' + ref + '.' : vobo ? 'Doy mi visto bueno a ' + ref + '.' : 'Apruebo ' + ref + '.')
  const listo = decision !== null && (decision !== 'cambios' || comentario.trim() !== '')

  useEffect(() => {
    if (!tomarFoco()) return
    const r = raiz.current
    const el = r?.querySelector<HTMLElement>('input[name=dec]') ?? r?.querySelector<HTMLElement>('.apr-hola')
    el?.focus()
  }, [])
  useEffect(() => { if (decision === 'cambios') caja.current?.focus() }, [decision])
  useEffect(() => { if (enviada) resumen.current?.focus() }, [enviada])

  async function enviar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!decision || enviando || refrescando) return
    const coment = decision === 'cambios' ? comentario.trim() : ''
    if (decision === 'cambios' && !coment) { setError('Escribe qué hay que cambiar.'); return }
    setEnviando(true)
    setError('')
    setSesion(null)
    let s: TrasResponder
    // La acción no redirige nunca: aquí un error es de red o del servidor, y se dice como `invalido`.
    try { s = trasResponder(await responderAction(token, testigo, decision, coment)) } catch { s = trasResponder({ ok: false, error: 'invalido' }) }
    setEnviando(false)
    if (s.tipo === 'resumen') setEnviada({ decision, comentario: coment, fecha: new Date().toISOString() })
    else if (s.tipo === 'refrescar') startTransition(() => router.refresh())
    else if (s.tipo === 'sesion') setSesion({ texto: s.texto, boton: s.boton })
    else setError(s.texto)
  }

  // «¿No eres …?»: el formulario del código en lugar del panel (la página le pone `key` al panel con el testigo,
  // así que tras identificarse otra persona el panel vuelve a empezar).
  if (otroCodigo) return <FormCodigo token={token} enfocar />

  let cuerpo: ReactNode
  if (enviada) {
    cuerpo = <Lo titulo="Tu respuesta quedó registrada" fecha={fechaCorta(enviada.fecha)} frase={frase(enviada.decision)}
      comentario={enviada.decision === 'cambios' ? enviada.comentario : null} refRaiz={resumen} />
  } else if (persona.decision !== 'pendiente') {
    cuerpo = <Lo titulo="Ya respondiste" fecha={fechaCorta(persona.respondidaAt)} frase={frase(persona.decision)}
      comentario={persona.decision === 'cambios' ? persona.comentario : null} />
  } else if (!persona.etapaAbierta) {
    cuerpo = <p className="apr-nota">Tu etapa aún no está abierta: faltan vistos buenos.</p>
  } else {
    cuerpo = (
      <form onSubmit={enviar} noValidate>
        <div className="apr-opciones" role="radiogroup" aria-label="Tu decisión">
          <label className="apr-op"><input type="radio" name="dec" value="aprobado" checked={decision === 'aprobado'} onChange={() => setDecision('aprobado')} /><span>{decSi}</span></label>
          <label className="apr-op"><input type="radio" name="dec" value="cambios" checked={decision === 'cambios'} onChange={() => setDecision('cambios')} /><span>Pido cambios</span></label>
        </div>
        {decision === 'cambios' && (
          <div className="apr-cambios">
            <label htmlFor="cambios">¿Qué hay que cambiar?</label>
            <textarea ref={caja} id="cambios" className="kz-input" rows={5} maxLength={MAX_COMENTARIO} aria-required="true"
              placeholder="Ej.: en el paso 4, la revisión la hace tesorería, no contabilidad." value={comentario} onChange={e => setComentario(e.target.value)} />
          </div>
        )}
        <button type="submit" className="kz-btn kz-btn--acento apr-cta" disabled={!listo || enviando || refrescando}>Enviar mi respuesta</button>
        <p className="apr-error" role="alert">{error}</p>
        {sesion && (
          <div className="apr-sesion" role="alert">
            <p>{sesion.texto}</p>
            <button type="button" className="kz-btn" onClick={() => startTransition(() => router.refresh())}>{sesion.boton}</button>
          </div>
        )}
      </form>
    )
  }

  return (
    <aside ref={raiz} className="apr-responder" aria-labelledby="t-resp">
      <h2 id="t-resp">Tu respuesta</h2>
      <p className="apr-hola" tabIndex={-1}>{hola}</p>
      <p className="apr-otro"><button type="button" className="kz-link" onClick={() => setOtroCodigo(true)}>{'¿No eres ' + persona.nombre + '? Escribe tu código'}</button></p>
      {cuerpo}
    </aside>
  )
}

/** Lo enviado: «Tu respuesta quedó registrada el …» / «Ya respondiste el …», la frase y el comentario. */
function Lo({ titulo, fecha, frase, comentario, refRaiz }: {
  titulo: string; fecha: string; frase: string; comentario: string | null; refRaiz?: Ref<HTMLDivElement>
}) {
  return (
    <div ref={refRaiz} className="apr-listo" tabIndex={-1}>
      <p><b>{titulo}</b>{fecha ? ' el ' + fecha : ''}.</p>
      <p>{frase}</p>
      {comentario ? <><p>Cambios que pido:</p><blockquote className="apr-cita">{comentario}</blockquote></> : null}
    </div>
  )
}
