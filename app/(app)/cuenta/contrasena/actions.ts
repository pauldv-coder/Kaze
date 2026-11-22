'use server'
import { redirect } from 'next/navigation'
import { requireSesion } from '@/lib/auth/guards'

export async function updatePassword(formData: FormData) {
  // Sesión y no miembro: cambia la cuenta propia del ecosistema, no datos de Kaze (lib/auth/guards.ts).
  // Va primero para que sin sesión se acabe en /login y no en «Auth session missing!».
  const { supabase } = await requireSesion()
  const password = String(formData.get('password') ?? '')
  const confirm = String(formData.get('confirm') ?? '')
  if (password.length < 8) redirect(`/cuenta/contrasena?error=${encodeURIComponent('Mínimo 8 caracteres')}`)
  if (password !== confirm) redirect(`/cuenta/contrasena?error=${encodeURIComponent('Las contraseñas no coinciden')}`)

  const { error } = await supabase.auth.updateUser({ password })
  if (error) redirect(`/cuenta/contrasena?error=${encodeURIComponent(error.message)}`)
  redirect('/proyectos')
}
