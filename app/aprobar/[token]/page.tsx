/* /aprobar/[token]: la página pública de quien aprueba (Task 7.6, §6.3). Fuera de (app): sin shell y sin
   sesión (el proxy no corre aquí, Task 7.5). No lee filas ni verifica nada: le pasa a la capa
   (lib/data/aprobacion-publica.ts) el token, el VALOR de la cookie de acceso y KAZE_APROBAR_SECRETO, y pinta
   lo que devuelve. Sin un código válido solo hay el formulario del código (o el mensaje de estado si la
   solicitud está cerrada): el código hace falta también para leer.
   Importa createAdminClient (server-only): este archivo no puede terminar en el navegador. Los componentes de
   cliente reciben solo props planas (PersonaPublica, textos y el testigo opaco), nunca ids.
   Fix round 1 (§6.5): la cookie de acceso se lee de la cabecera `cookie` cruda, TODOS sus valores (cookies().get de
   Next se queda con uno solo: una plantada con una ruta más corta lo taparía), y «Tu respuesta» lleva el testigo
   de la cookie con la que se pintó (y su `key`: si cambia la persona, el panel empieza de cero). */
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import { paginaAprobar } from '@/lib/data/aprobacion-publica'
import { valoresDeAcceso } from '@/lib/aprobar/firma'
import { Marco } from './_components/marco'
import { FormCodigo } from './_components/form-codigo'
import { TuRespuesta } from './_components/tu-respuesta'
import { Contenido } from './_components/contenido'

// Correos automáticos de la aprobación; 60 s cabe en el plan Hobby de Vercel con o sin Fluid Compute.
export const maxDuration = 60

export const metadata: Metadata = { title: 'Kaze · Solicitud de aprobación', robots: { index: false, follow: false }, referrer: 'no-referrer' }

const MENSAJES = {
  enlace: 'Este enlace no es válido o fue retirado.',
  cambios: 'Esta ronda se cerró porque alguien pidió cambios. Te llegará un enlace nuevo.',
  aprobada: 'Este proceso ya quedó aprobado.',
} as const

const estado = (texto: string) => <Marco titulo="Solicitud de aprobación" solo><div className="apr-estado"><p role="status">{texto}</p></div></Marco>

export default async function AprobarPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const p = await paginaAprobar(createAdminClient(), {
    token, cookie: valoresDeAcceso((await headers()).get('cookie')), secreto: process.env.KAZE_APROBAR_SECRETO,
  })
  switch (p.tipo) {
    case 'enlace': return estado(MENSAJES.enlace)
    case 'cerrada': return estado(MENSAJES[p.estado])
    // Sin código válido no se lee nada del proceso.
    case 'pideCodigo': return <Marco titulo="Solicitud de aprobación" solo><FormCodigo token={token} /></Marco>
    case 'abierta': return (
      // Como el prototipo, la cabecera dice qué se le pide a esta persona: visto bueno o aprobación.
      <Marco titulo={p.persona.etapa === 'vobo' ? 'Solicitud de visto bueno' : 'Solicitud de aprobación'}>
        <TuRespuesta key={p.testigo} token={token} testigo={p.testigo} persona={p.persona} version={p.version} numero={p.numero}
          proceso={p.contenido.cabecera.nombre} codigoDoc={p.contenido.cabecera.codigoDoc} />
        <Contenido datos={p.contenido} svgDataUrl={p.svgDataUrl} remitente={p.remitente} enviadaAt={p.enviadaAt} version={p.version} numero={p.numero} />
      </Marco>
    )
  }
}
