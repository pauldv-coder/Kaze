'use server'
import { redirect } from 'next/navigation'
import { requireSesion } from '@/lib/auth/guards'
import { codigoDeErrorAuth, type CodigoError } from './mensajes'

// `?error=` lleva un código de ./mensajes, nunca un texto: la página solo pinta los de esa lista.
const conError = (codigo: CodigoError) => `/cuenta/contrasena?error=${codigo}`

export async function updatePassword(formData: FormData) {
  // Sesión y no miembro: cambia la cuenta propia del ecosistema, no datos de Kaze (lib/auth/guards.ts).
  // Va primero para que sin sesión se acabe en /login y no en «Auth session missing!».
  const { supabase } = await requireSesion()
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  if (password.length < 8) redirect(conError('corta'))
  if (password !== confirm) redirect(conError('distintas'))

  const { error } = await supabase.auth.updateUser({ password })
  if (error) {
    // El mensaje de GoTrue (en inglés, y a veces revelador) solo va al log del servidor.
    console.error('[updatePassword] no se pudo cambiar la contraseña:', error.code, error.message)
    const codigo = codigoDeErrorAuth(error)
    redirect(codigo === 'sesion' ? '/login' : conError(codigo))
  }
  redirect('/proyectos')
}
