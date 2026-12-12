'use server'
import 'server-only'

/* Acciones de /aprobar/[token] (Task 7.6, §6.3–6.5). Son endpoints POST públicos: quien aprueba no tiene
   cuenta. No leen filas ni verifican nada por su cuenta: le pasan a la capa (lib/data/aprobacion-publica.ts)
   lo que llegó tal cual (`unknown`), el valor de la cookie de acceso y KAZE_APROBAR_SECRETO, y la capa exige
   el acceso y valida la forma de todo. Lo esperable se DEVUELVE ({ ok: false, error }); un secreto ausente o
   corto lanza (es configuración del servidor, no algo del usuario). Al navegador solo vuelve `ok` o el
   código: la solicitud y la persona viajan únicamente dentro de la cookie firmada.
   Están en EXCEPCIONES de tests/data/acciones-guardadas.test.ts (públicas a propósito, con su porqué).
   Fix round 1 (§6.5): la cookie de acceso se lee de la cabecera `cookie` cruda, TODOS sus valores (cookies().get
   de Next se queda con uno solo, y una plantada con una ruta más corta lo taparía); responderAction devuelve el
   testigo de la página, que la capa compara con la cookie; y una acción reenviada entre rutas no se atiende. */
import { cookies, headers } from 'next/headers'
import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  identificar, responderConAcceso, type ErrorIdentificar, type ResultadoRespuesta,
} from '@/lib/data/aprobacion-publica'
import { COOKIE_ACCESO, DURACION_ACCESO_MS, exigirSecreto, firmarAcceso, valoresDeAcceso } from '@/lib/aprobar/firma'
import { TOKEN_RE } from '@/lib/aprobar/hash'
import { ipDelCliente } from '@/lib/aprobar/ip'
import { despacharCorreos } from '@/lib/correo/despachar'

// La capa valida la forma de todo lo que llega (`unknown`) y lanza si el secreto falta o es corto:
// aquí no se repite.
const secreto = () => process.env.KAZE_APROBAR_SECRETO

/** El plazo de la vuelta de correos que deja una respuesta (after). La página fija maxDuration = 60 (y una Server Action
 *  corre con el de su página): 45 s dejan margen para la respuesta y para anotar el último envío. Con los 10 s por
 *  defecto solo ~5 servían (un envío nuevo empieza con ≥ 5 s por delante) y, al abrirse una etapa final con muchas
 *  personas, las invitaciones de más quedaban «sin enviar» hasta que un miembro actuara (Task 7.8, 7.6b-N2). */
const PLAZO_CORREOS_MS = 45_000

/** Next reenvía a /aprobar una acción que se postea a OTRA ruta (con `x-action-forwarded`): el reenvío lo hace el
 *  servidor, así que la IP que vería esta función sería la suya y no la de quien intenta (se saltaría el tope por
 *  IP). Ninguna página nuestra la reenvía: esa cabecera es siempre un intento de rodeo. */
const reenviada = (h: Headers) => h.has('x-action-forwarded')

/** Si esto corre en un despliegue de Vercel (producción o preview), donde su borde escribe x-vercel-forwarded-for. No
 *  VERCEL a secas: `vercel dev` y `vercel env pull` la ponen también en local (Task 7.8, 7.6b-N1). */
const enVercel = () => ['production', 'preview'].includes((process.env.VERCEL_ENV ?? '').trim())

export async function identificarAction(token: unknown, codigo: unknown): Promise<{ ok: true } | { ok: false; error: ErrorIdentificar }> {
  const h = await headers()
  if (reenviada(h)) return { ok: false, error: 'invalido' }
  // En Vercel, x-vercel-forwarded-for (x-forwarded-for lo puede escribir el cliente); IPv6 cuenta por su /64.
  const ip = ipDelCliente(h, { vercel: enVercel() })
  const r = await identificar(createAdminClient(), { token, codigo, ip, secreto: secreto() })
  // Al navegador, solo el resultado: la solicitud y la persona viajan únicamente dentro de la cookie firmada.
  if (!r.ok) return { ok: false, error: r.error }
  // identificar ya exigió la forma del token; se repite porque va al `path` de la cookie (y estrecha el tipo).
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw new Error('identificarAction: token sin forma')
  const valor = firmarAcceso(exigirSecreto(secreto()), { solicitud: r.solicitud, persona: r.persona })
  // Cookie de host (sin Domain: no viaja al apex ni a las otras apps del SSO, a diferencia de la de sesión),
  // solo para este enlace, y no legible desde JavaScript.
  const jar = await cookies()
  jar.set(COOKIE_ACCESO, valor, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
    path: `/aprobar/${token}`, maxAge: DURACION_ACCESO_MS / 1000,
  })
  return { ok: true }
}

export async function responderAction(token: unknown, testigo: unknown, decision: unknown, comentario: unknown): Promise<{ ok: true } | { ok: false; error: Exclude<ResultadoRespuesta, 'ok'> }> {
  const h = await headers()
  if (reenviada(h)) return { ok: false, error: 'invalido' }
  // La identidad sale SOLO de la cookie firmada; la capa exige que sea de la solicitud de ESTE token y de una
  // persona de ella (si no, 'sesion'), y que sea la de la página que responde: la del `testigo` (si no, 'otro_codigo').
  const cookie = valoresDeAcceso(h.get('cookie'))
  // Task 7.6b · Los correos que la respuesta vuelve debidos (la etapa siguiente, los avisos del cierre) salen DESPUÉS
  // de responder (after: quien aprueba no los espera). El id de la solicitud lo da la capa, de la cookie verificada.
  const vuelta = { solicitud: null as string | null }
  const r = await responderConAcceso(createAdminClient(), {
    token, testigo, decision, comentario, cookie, secreto: secreto(), alResponder: s => { vuelta.solicitud = s },
  })
  const solicitud = vuelta.solicitud
  if (r === 'ok' && solicitud) after(() => despacharCorreos(solicitud, { plazoMs: PLAZO_CORREOS_MS }))
  return r === 'ok' ? { ok: true } : { ok: false, error: r }
}
