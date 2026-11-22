import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

// Fuera del proxy: los estáticos de Next, /login, /login/… y /auth/… (con frontera: /loginx… y /authx…
// SÍ pasan por él; lo fija tests/data/proxy-sesion.test.ts). La misma regla está en updateSession.
// OJO: también queda fuera CUALQUIER ruta que acabe en .svg/.png/.jpg/.jpeg/.gif/.webp, no solo los
// archivos de public/ (p. ej. /procesos/x.png). No se ancla a propósito: public/ se sirve en la raíz y con
// cualquier subcarpeta, y anclarlo rompería esas imágenes. Por eso el proxy no es una barrera de nada: una
// página o una acción a la que se llegue por esa vía tiene que protegerse sola (guardia y RLS).
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|login(?:/|$)|auth/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
