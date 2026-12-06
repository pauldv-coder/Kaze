'use client'

/* «Tu respuesta», paso 1: el código (Task 7.6). Port del paso 1 de reference/captura/prototipo/src/fotografia.js
   (líneas 165-170 y 209-221): mismo texto, campo y botón. Cambios, y solo estos:
   - El código lo comprueba el servidor (identificarAction), no un hash en la página: sin un código válido la
     página no tiene nada del proceso. Con uno válido el servidor pone la cookie de acceso y la página se
     recarga, ya abierta.
   - El ejemplo del campo es siempre «Ej.: ABC-01-XXXX» (el respaldo del prototipo): el de la primera persona
     de la etapa revelaría el prefijo de un código ajeno.
   - Los errores son los de la capa (textos.ts); «Escribe tu código.» sigue siendo del cliente.
   - Fix round 1: el formulario es POST y el campo no tiene `name`. Antes de hidratar, un envío nativo era un GET
     con `?codigo=…` (el código y el token en la URL, el historial y los logs); ahora no lleva nada. El foco a la
     primera opción se pide solo con un código válido, y `enfocar` (desde «¿No eres…?» de tu-respuesta.tsx) pone
     el foco en el campo al aparecer.
   Solo `import type` de lib/data y lib/aprobar (lo vigila tests/data/aprobar-estatico.test.ts). */
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { MAX_CODIGO, normalizarCodigo } from '@/lib/captura/aprobacion'
import { identificarAction } from '../actions'
import { trasIdentificar, type TrasIdentificar } from './textos'
import { pedirFoco } from './foco'

export function FormCodigo({ token, enfocar }: { token: string; enfocar?: boolean }) {
  const router = useRouter()
  const [codigo, setCodigo] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [refrescando, startTransition] = useTransition()
  const campo = useRef<HTMLInputElement>(null)

  useEffect(() => { if (enfocar) campo.current?.focus() }, [enfocar])

  async function continuar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (enviando || refrescando) return
    if (!normalizarCodigo(codigo)) { setError('Escribe tu código.'); return }
    setEnviando(true)
    setError('')
    let s: TrasIdentificar
    // La acción no redirige nunca: aquí un error es de red o del servidor, y se dice como `invalido`.
    try { s = trasIdentificar(await identificarAction(token, codigo)) } catch { s = trasIdentificar({ ok: false, error: 'invalido' }) }
    setEnviando(false)
    if (s.tipo === 'error') { setError(s.texto); return }
    if (s.foco) pedirFoco()
    startTransition(() => router.refresh())
  }

  return (
    <aside className="apr-responder" aria-labelledby="t-resp">
      <h2 id="t-resp">Tu respuesta</h2>
      <form method="post" onSubmit={continuar} noValidate>
        <p>Escribe el código que llegó en tu correo.</p>
        <label htmlFor="codigo" className="kz-sr">Tu código</label>
        <div className="apr-fila">
          <input ref={campo} type="text" id="codigo" className="kz-input apr-codigo" autoComplete="off" spellCheck={false}
            maxLength={MAX_CODIGO} placeholder="Ej.: ABC-01-XXXX" value={codigo} onChange={e => setCodigo(e.target.value)}
            aria-invalid={error ? true : undefined} aria-describedby="error1" />
          <button type="submit" className="kz-btn kz-btn--primario" disabled={enviando || refrescando}>Continuar</button>
        </div>
        <p className="apr-error" id="error1" role="alert">{error}</p>
      </form>
    </aside>
  )
}
