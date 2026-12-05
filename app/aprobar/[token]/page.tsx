/* /aprobar/[token]: la página pública de quien aprueba (Task 7.6, §6.3). Fuera de (app): sin shell y sin
   sesión (el proxy no corre aquí, Task 7.5). No lee filas ni verifica nada: le pasa a la capa
   (lib/data/aprobacion-publica.ts) el token, el VALOR de la cookie de acceso y KAZE_APROBAR_SECRETO, y pinta
   lo que devuelve. Sin un código válido solo hay el formulario del código (o el mensaje de estado si la
   solicitud está cerrada): el código hace falta también para leer.
   Importa createAdminClient (server-only): este archivo no puede terminar en el navegador. Los componentes de
   cliente reciben solo props planas (PersonaPublica y textos), nunca ids. */
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { paginaAprobar } from '@/lib/data/aprobacion-publica'
import { COOKIE_ACCESO } from '@/lib/aprobar/firma'
import { FormCodigo } from './_components/form-codigo'
import { TuRespuesta } from './_components/tu-respuesta'
import { Contenido } from './_components/contenido'
import '../../(app)/procesos/captura.css'
import '@/components/kaze/kaze.css'
import './aprobar.css'

export const metadata: Metadata = { title: 'Kaze · Solicitud de aprobación', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const MENSAJES = {
  enlace: 'Este enlace no es válido o fue retirado.',
  cambios: 'Esta ronda se cerró porque alguien pidió cambios. Te llegará un enlace nuevo.',
  aprobada: 'Este proceso ya quedó aprobado.',
} as const

/** La cabecera «Kaze · Solicitud de …» (fotografia.js:148) y el marco. `solo`: una sola columna, para el
 *  formulario del código y los mensajes de estado. */
function Marco({ titulo, solo, children }: { titulo: string; solo?: boolean; children: ReactNode }) {
  return (
    <div className="captura aprobar">
      <header className="apr-barra">
        <div className="apr-barra__in">
          <span className="apr-marca">
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="4" /></svg>
            Kaze
          </span>
          <span className="apr-barra__t">{titulo}</span>
        </div>
      </header>
      <main className={solo ? 'apr-marco apr-marco--solo' : 'apr-marco'}>{children}</main>
    </div>
  )
}

const estado = (texto: string) => <Marco titulo="Solicitud de aprobación" solo><div className="apr-estado"><p role="status">{texto}</p></div></Marco>

export default async function AprobarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const p = await paginaAprobar(createAdminClient(), {
    token, cookie: (await cookies()).get(COOKIE_ACCESO)?.value, secreto: process.env.KAZE_APROBAR_SECRETO,
  })
  switch (p.tipo) {
    case 'enlace': return estado(MENSAJES.enlace)
    case 'cerrada': return estado(MENSAJES[p.estado])
    // Sin código válido no se lee nada del proceso.
    case 'pideCodigo': return <Marco titulo="Solicitud de aprobación" solo><FormCodigo token={token} /></Marco>
    case 'abierta': return (
      // Como el prototipo, la cabecera dice qué se le pide a esta persona: visto bueno o aprobación.
      <Marco titulo={p.persona.etapa === 'vobo' ? 'Solicitud de visto bueno' : 'Solicitud de aprobación'}>
        <TuRespuesta token={token} persona={p.persona} version={p.version} numero={p.numero}
          proceso={p.contenido.cabecera.nombre} codigoDoc={p.contenido.cabecera.codigoDoc} />
        <Contenido datos={p.contenido} svgDataUrl={p.svgDataUrl} remitente={p.remitente} enviadaAt={p.enviadaAt} version={p.version} numero={p.numero} />
      </Marco>
    )
  }
}
