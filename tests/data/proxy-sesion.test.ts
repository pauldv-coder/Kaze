import { config } from 'dotenv'
config({ path: '.env.local' })
import { describe, it, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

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

  it('/login y /auth siguen sin redirigir', async () => {
    sigue(await pedir('/login'))
    sigue(await pedir('/auth/confirm'))
  })
})
