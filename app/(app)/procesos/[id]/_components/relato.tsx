'use client'

/* «Así se lee en el procedimiento»: el paso contado en tercera persona, tal como sale en el Word. Port de
   `Fragmentos`, `Relato` y `VistaRelato` (reference/captura/prototipo/src/actividades.jsx:23-75) sin cambiar
   textos, orden ni comportamiento. Cambios:
   - El paso lo narra `narrar`, que la vista Caracterizar arma UNA vez por versión con `narradorDePasos`
     (Task 4.6c): `narrarActividad` rehacía el flujo, la frecuencia común y los anexos en cada llamada.
   - La agrupación de las ramas es `bloquesDelRelato` (lib/captura/ficha.ts), pura y con su test.
   - «Escribir mi propio texto» parte del automático recortado a `TOPES.texto` (`semillaDelRelato`): el automático
     junta varios campos de la ficha y no pasa por el `maxLength` de un campo (revisión de la 4.10).
   - El foco: «Escribir mi propio texto» lo lleva a «Tu texto para este paso», y «Volver al texto automático»
     lo devuelve a «Escribir mi propio texto». En el prototipo los dos botones desaparecían con el foco
     dentro, que caía al `body`. */
import { Fragment, useEffect, useRef } from 'react'
import { Boton } from '@/components/kaze'
import { tieneValor } from '@/lib/captura/modelo'
import { bloquesDelRelato, semillaDelRelato } from '@/lib/captura/ficha'
import type { Fragmento, PasoNarrado } from '@/lib/captura/narrador'
import type { Cambiar } from '../editor'
import type { VersionVista } from '@/lib/captura/tipos'
import { Campo, cx } from './ui'

function Fragmentos({ runs }: { runs: Fragmento[] }) {
  return runs.map((r, i) => {
    const cls = cx(r.tono === 'falta' && 'relato__falta', r.tono === 'ia' && 'relato__ia', r.tono === 'suave' && 'relato__suave')
    const t = r.b || r.ref ? <b>{r.t}</b> : r.t
    return cls ? <span key={i} className={cls}>{t}</span> : <Fragment key={i}>{t}</Fragment>
  })
}

export function Relato({ paso }: { paso: PasoNarrado }) {
  const bloques = bloquesDelRelato(paso.parrafos)
  return (
    <div className="relato">
      <p className="relato__t">{paso.numero}. {paso.nombre} <span className="relato__cod">{paso.codigo}</span></p>
      {bloques.map(b => {
        if (b.tipo === 'ramas') return <ul key={b.k} className="relato__ramas">{b.items.map((q, j) => <li key={j}><Fragmentos runs={q.runs} /></li>)}</ul>
        if (b.tipo === 'importante') return <p key={b.k} className="relato__aviso relato__aviso--imp"><b>Importante:</b> <Fragmentos runs={b.runs} /></p>
        if (b.tipo === 'atencion') return <p key={b.k} className="relato__aviso relato__aviso--aten"><b>Atención:</b> <Fragmentos runs={b.runs} /></p>
        return <p key={b.k} className={cx(b.tipo === 'falta' && 'relato__nota')}><Fragmentos runs={b.runs} /></p>
      })}
    </div>
  )
}

interface VistaRelatoProps {
  modelo: VersionVista; clave: string; bloq: boolean; cambiar: Cambiar; etq: string
  narrar: (clave: string) => PasoNarrado | null
}

export function VistaRelato({ modelo, clave, bloq, cambiar, etq, narrar }: VistaRelatoProps) {
  const paso = narrar(clave)
  const a = modelo.actividades[clave]
  const propio = tieneValor(a.relato)
  const raiz = useRef<HTMLElement>(null)
  /** A dónde va el foco cuando el botón que se pulsó desaparece (ver la cabecera). */
  const enfocar = useRef<'texto' | 'boton' | null>(null)
  useEffect(() => {
    const destino = enfocar.current
    enfocar.current = null
    if (!destino || !raiz.current) return
    const el = raiz.current.querySelector<HTMLElement>(destino === 'texto' ? '#fa-relato' : '.relato__acc button')
    el?.focus()
  }, [propio])
  const poner = (v: string | null, et: string) => cambiar(et + ' de ' + etq, (_p, m) => { const x = m.actividades[clave]; if (x) x.relato = v })
  return (
    <section ref={raiz} className="ficha__sec ficha__sec--ancha relato-prev" aria-label="Así se lee en el procedimiento">
      <h3 className="ficha__st">Así se lee en el procedimiento{propio && <span className="ficha__sn">texto propio</span>}</h3>
      {paso ? <>
        {propio ? (
          <>
            <Campo id="fa-relato" etiqueta="Tu texto para este paso" como="textarea" rows={5} modo="texto" tri={false} disabled={bloq} valor={a.relato}
              onCommit={v => poner(typeof v === 'string' && v ? v : null, 'Editó el texto del procedimiento')}
              ayuda="Reemplaza el párrafo automático, tal cual lo escribes. Cómo se llega a este paso, las reglas, los problemas y la decisión se siguen agregando solos." />
            {!bloq && <button type="button" className="kz-link relato__volver" onClick={() => { enfocar.current = 'boton'; poner(null, 'Volvió al texto automático') }}>Volver al texto automático</button>}
          </>
        ) : <p className="campo__ayuda">El documento Word cuenta cada paso así, en tercera persona, con los datos de esta ficha. Lo que falta confirmar sale en color.</p>}
        <Relato paso={paso} />
        {!propio && !bloq && <div className="kz-row relato__acc"><Boton tamano="sm" onClick={() => { enfocar.current = 'texto'; poner(semillaDelRelato(paso, a.nombre), 'Escribió su propio texto del procedimiento') }}>Escribir mi propio texto</Boton>
          <span className="nota">Parte del texto automático; lo que escribas reemplaza el párrafo de este paso.</span></div>}
      </> : <p className="vacio">Cuando la ubiques en una fase, aquí verás cómo se cuenta en el procedimiento.</p>}
    </section>
  )
}
