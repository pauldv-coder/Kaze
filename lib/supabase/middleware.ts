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
  // correr y su guardia redirige con el protocolo de acciones. La condición es la MISMA con la que Next la
  // trata como acción de fetch (`isFetchAction` de getServerActionRequestMetadata: POST y cabecera
  // presente): un GET con la cabecera, o un POST de formulario sin ella, sigue yendo a /login.
  //
  // Este proxy NO es la barrera de las acciones, ni lo fue antes de esto: un anónimo ya podía ejecutarlas
  // mandando el POST a /login o a una ruta fuera del matcher (cualquiera que acabe en .png, ver proxy.ts).
  // Las barreras son DOS y solo dos:
  //   1. la guardia (requireMiembro/requireAdmin/requireSesion) como PRIMERA instrucción de cada acción,
  //      que vigila tests/data/acciones-guardadas.test.ts;
  //   2. el RLS (kaze.es_miembro()), que no deja leer ni escribir nada sin fila en kaze.profiles.
  // El layout de (app) NO es una barrera para una acción: tras ejecutarla, Next puede pintar la página
  // (si revalida, si escribe una cookie, o si lanza notFound()/forbidden()/unauthorized()), y ese pintado
  // respeta el `next-router-state-tree` que manda el cliente sin volver a ejecutar los layouts compartidos,
  // así que su redirect no está garantizado. Nada de poner lógica antes de la guardia «porque el layout ya
  // lo cubre».
  // Lo mismo para un route handler bajo el matcher: Next no mira `next-action` en route.ts, así que un POST
  // con esa cabecera llega a él sin sesión. También empieza por su guardia (lo vigila el mismo test).
  const esServerAction = request.method === 'POST' && request.headers.has('next-action')
  // Con frontera: /loginx… o /authx… no son las rutas públicas (el matcher de proxy.ts tiene la misma).
  // /aprobar/… (Task 7.5): la página de quien aprueba, sin cuenta. El matcher ya la deja fuera del proxy; esto
  // es la defensa doble, por si alguien lo cambia. Su acceso lo exige la capa (lib/data/aprobacion-publica.ts).
  const esPublica = path === '/login' || path.startsWith('/login/') || path.startsWith('/auth/') || path.startsWith('/aprobar/')

  if (!user && !esServerAction && !esPublica) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }
  return response
}
