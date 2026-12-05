import { config } from 'dotenv'
config({ path: '.env.local' })
import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { AsyncLocalStorage } from 'node:async_hooks'
import { updateSession } from '@/lib/supabase/middleware'
import { config as configProxy } from '@/proxy'

// La utilidad de Next carga código de servidor que espera el AsyncLocalStorage global que pone su runtime.
;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
const { unstable_doesMiddlewareMatch } = await import('next/experimental/testing/server')

/* Task 4.6b · La regla del proxy sin sesión, petición a petición.
   Sin cookies `getUser()` responde «sin sesión» sin salir a la red, así que esto no depende del stack.
   El caso de punta a punta (la acción de verdad redirige a /login, y un id inventado no pinta la página)
   está en e2e/sesion-caducada.spec.ts. */

const BASE = 'http://localhost:3100'
const pedir = (ruta: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  updateSession(new NextRequest(new URL(ruta, BASE), init))

const aLogin = (r: Response) => {
  expect(r.status).toBe(307)
  expect(new URL(r.headers.get('location')!).pathname).toBe('/login')
}
// NextResponse.next(): sin Location, y Next lo marca con x-middleware-next.
const sigue = (r: Response) => {
  expect(r.headers.get('location')).toBeNull()
  expect(r.headers.get('x-middleware-next')).toBe('1')
}

describe('updateSession sin sesión', () => {
  it('una página sigue yendo a /login', async () => {
    aLogin(await pedir('/procesos'))
    aLogin(await pedir('/admin'))
  })

  it('un POST de server action (POST + next-action) pasa: la redirección la hace la guardia de la acción', async () => {
    sigue(await pedir('/procesos', { method: 'POST', headers: { 'next-action': '7f00', 'content-type': 'text/plain;charset=UTF-8' } }))
    sigue(await pedir('/cuenta/contrasena', { method: 'POST', headers: { 'next-action': '7f00', 'content-type': 'multipart/form-data; boundary=x' } }))
  })

  it('(a) un GET con next-action NO pasa', async () => {
    aLogin(await pedir('/procesos', { headers: { 'next-action': '7f00' } }))
    aLogin(await pedir('/procesos', { method: 'HEAD', headers: { 'next-action': '7f00' } }))
  })

  it('un POST sin next-action (formulario sin JS, o cualquier POST) NO pasa', async () => {
    aLogin(await pedir('/procesos', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=x' } }))
    aLogin(await pedir('/procesos', { method: 'POST' }))
  })

  it('otros métodos con next-action NO pasan', async () => {
    for (const method of ['PUT', 'PATCH', 'DELETE']) aLogin(await pedir('/procesos', { method, headers: { 'next-action': '7f00' } }))
  })

  it('/login, /login/… y /auth/… siguen sin redirigir', async () => {
    sigue(await pedir('/login'))
    sigue(await pedir('/login/'))
    sigue(await pedir('/login/algo'))
    sigue(await pedir('/auth/confirm'))
  })

  it('pero /loginx… y /authx… (o /auth a secas) no son /login ni /auth/: van a /login', async () => {
    aLogin(await pedir('/loginx'))
    aLogin(await pedir('/login-falso/procesos'))
    aLogin(await pedir('/authx'))
    aLogin(await pedir('/auth'))
    aLogin(await pedir('/authorizacion/x'))
  })

  /* Task 7.5 · /aprobar/[token] es pública: quien aprueba no tiene cuenta. El matcher de proxy.ts ya la
     deja fuera; esto es la defensa doble (si alguien cambia el matcher, /aprobar sigue sin exigir sesión). */
  it('/aprobar/… no redirige sin sesión, con cualquier método', async () => {
    const token = 'A'.repeat(32)
    sigue(await pedir(`/aprobar/${token}`))
    sigue(await pedir('/aprobar/x'))
    sigue(await pedir(`/aprobar/${token}`, { method: 'POST', headers: { 'next-action': '7f00', 'content-type': 'text/plain;charset=UTF-8' } }))
    sigue(await pedir(`/aprobar/${token}`, { method: 'POST' }))
  })

  it('pero /aprobarx…, /aprobar-falso/… o /aprobar a secas no son /aprobar/: van a /login', async () => {
    aLogin(await pedir('/aprobarx'))
    aLogin(await pedir('/aprobar'))
    aLogin(await pedir('/aprobar-falso/procesos'))
    aLogin(await pedir('/aprobaciones/x'))
  })
})

/* El matcher de proxy.ts decide si el proxy corre. Se comprueba con la utilidad de Next, que compila el
   matcher igual que el build. */
describe('matcher de proxy.ts', () => {
  const corre = (url: string) => unstable_doesMiddlewareMatch({ config: configProxy, url })

  it('no corre en /login, /login/… ni /auth/…', () => {
    for (const u of ['/login', '/login/', '/login/algo', '/auth/confirm', '/auth/confirm?token_hash=x']) expect(corre(u), u).toBe(false)
  })

  it('corre en lo que solo EMPIEZA como login o auth', () => {
    for (const u of ['/loginx', '/login-falso/procesos', '/authx', '/auth', '/authorizacion/x']) expect(corre(u), u).toBe(true)
  })

  it('no corre en /aprobar/… (Task 7.5: la página pública de quien aprueba)', () => {
    for (const u of [`/aprobar/${'A'.repeat(32)}`, '/aprobar/x', '/aprobar/x?y=1', '/aprobar/x/y']) expect(corre(u), u).toBe(false)
  })

  it('corre en lo que solo EMPIEZA como aprobar', () => {
    for (const u of ['/aprobarx', '/aprobar', '/aprobar-falso/procesos', '/aprobaciones/x']) expect(corre(u), u).toBe(true)
  })

  it('corre en las páginas de la app', () => {
    for (const u of ['/', '/procesos', '/procesos/00000000-0000-4000-8000-000000000000', '/admin', '/cuenta/contrasena', '/proyectos']) {
      expect(corre(u), u).toBe(true)
    }
  })

  it('no corre en los estáticos (y, a sabiendas, tampoco en cualquier ruta que acabe en una extensión de imagen)', () => {
    for (const u of ['/_next/static/chunks/x.js', '/_next/image?url=x', '/favicon.ico', '/logo.svg', '/foto.png']) expect(corre(u), u).toBe(false)
    // El agujero conocido, anotado en proxy.ts: no se ancla porque public/ se sirve en la raíz.
    expect(corre('/procesos/x.png')).toBe(false)
  })
})
