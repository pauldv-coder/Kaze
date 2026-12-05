'use server'
import 'server-only'

/* Acciones de /aprobar/[token] (Task 7.6, §6.3–6.5). Son endpoints POST públicos: quien aprueba no tiene
   cuenta. No leen filas ni verifican nada por su cuenta: le pasan a la capa (lib/data/aprobacion-publica.ts)
   lo que llegó tal cual (`unknown`), el valor de la cookie de acceso y KAZE_APROBAR_SECRETO, y la capa exige
   el acceso y valida la forma de todo. Lo esperable se DEVUELVE ({ ok: false, error }); un secreto ausente o
   corto lanza (es configuración del servidor, no algo del usuario). Al navegador solo vuelve `ok` o el
   código: la solicitud y la persona viajan únicamente dentro de la cookie firmada.
   Están en EXCEPCIONES de tests/data/acciones-guardadas.test.ts (públicas a propósito, con su porqué). */
import { cookies, headers } from 'next/headers'
import { createAdminClient } from '@/lib/supabase/admin'
import {
  identificar, responderConAcceso, type ErrorIdentificar, type ResultadoRespuesta,
} from '@/lib/data/aprobacion-publica'
import { COOKIE_ACCESO, DURACION_ACCESO_MS, exigirSecreto, firmarAcceso } from '@/lib/aprobar/firma'
import { TOKEN_RE } from '@/lib/aprobar/hash'
import { ipDelCliente } from '@/lib/aprobar/ip'

// La capa valida la forma de todo lo que llega (`unknown`) y lanza si el secreto falta o es corto:
// aquí no se repite.
const secreto = () => process.env.KAZE_APROBAR_SECRETO

export async function identificarAction(token: unknown, codigo: unknown): Promise<{ ok: true } | { ok: false; error: ErrorIdentificar }> {
  // En Vercel, x-vercel-forwarded-for (x-forwarded-for lo puede escribir el cliente); IPv6 cuenta por su /64.
  const ip = ipDelCliente(await headers(), { vercel: process.env.VERCEL === '1' })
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

export async function responderAction(token: unknown, decision: unknown, comentario: unknown): Promise<{ ok: true } | { ok: false; error: Exclude<ResultadoRespuesta, 'ok'> }> {
  // La identidad sale SOLO de la cookie firmada; la capa exige que sea de la solicitud de ESTE token y
  // de una persona de ella (si no, 'sesion').
  const cookie = (await cookies()).get(COOKIE_ACCESO)?.value
  const r = await responderConAcceso(createAdminClient(), { token, decision, comentario, cookie, secreto: secreto() })
  return r === 'ok' ? { ok: true } : { ok: false, error: r }
}
