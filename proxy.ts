import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function proxy(request: NextRequest) {
  return await updateSession(request)
}

// Fuera del proxy: los estáticos de Next, /login, /login/…, /auth/… y /aprobar/… (con frontera: /loginx…,
// /authx…, /aprobarx… y /aprobar a secas SÍ pasan por él; lo fija tests/data/proxy-sesion.test.ts). La misma
// regla está en updateSession (defensa doble). /aprobar/[token] es la página pública de quien aprueba (Task 7.5):
// no tiene sesión, y su acceso lo decide la capa de datos con el token y la cookie firmada, no el proxy.
// OJO: también queda fuera CUALQUIER ruta que acabe en .svg/.png/.jpg/.jpeg/.gif/.webp, no solo los
// archivos de public/ (p. ej. /procesos/x.png). No se ancla a propósito: public/ se sirve en la raíz y con
// cualquier subcarpeta, y anclarlo rompería esas imágenes. Por eso el proxy no es una barrera de nada: una
// página o una acción a la que se llegue por esa vía tiene que protegerse sola (guardia y RLS).
export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|login(?:/|$)|auth/|aprobar/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
