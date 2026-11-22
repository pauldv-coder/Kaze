import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { sharedCookieOptions } from '@/lib/supabase/cookie-options'

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: sharedCookieOptions,
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  const path = request.nextUrl.pathname

  // Una server action sin sesión NO se redirige aquí: si se le responde un 307 a /login, `fetch` lo sigue,
  // Next recibe HTML en vez de su respuesta de acción y el cliente lanza «An unexpected response was
  // received from the server», que no navega (el editor se quedaba en «No se pudo guardar»). Se la deja
  // correr y su guardia (requireMiembro/requireAdmin/requireSesion, la PRIMERA instrucción de cada acción,
  // lo vigila tests/data/acciones-guardadas.test.ts) redirige con el protocolo de acciones.
  // Es seguro porque con POST + `next-action` Next nunca pinta la página pedida: un id que no existe da
  // 404 «Server action not found.», uno urlencoded da el árbol de not-found (layout raíz, sin el de
  // (app)), y una acción real solo pinta la página si revalida sin redirigir, y entonces la pinta pasando
  // por el layout de (app), que redirige sin sesión. La condición es la MISMA que usa Next para tratarla
  // como acción de fetch (getServerActionRequestMetadata: método POST y cabecera presente): un GET con la
  // cabecera, o un POST de formulario sin ella, sigue yendo a /login.
  // OJO al añadir un route handler con POST bajo el matcher: Next no mira `next-action` en route.ts, así
  // que esa petición llegaría a él sin sesión. Tiene que validar la sesión él mismo (como toda ruta).
  const esServerAction = request.method === 'POST' && request.headers.has('next-action')

  if (!user && !esServerAction && !path.startsWith('/login') && !path.startsWith('/auth')) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }
  return response
}
