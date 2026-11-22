import 'server-only'
import { redirect } from 'next/navigation'
import type { User } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { createClient } from '@/lib/supabase/server'

// Gate de UI y de server actions: sesión + rol admin. Las server actions DEBEN llamarlo
// (el gate de la página sola no es seguridad).
export async function requireAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await supabase.from('profiles').select('rol').eq('id', user.id).single()
  if (profile?.rol !== 'admin') redirect('/proyectos')
  return user
}

// Gate de las acciones que solo tocan la cuenta PROPIA (hoy, updatePassword): sesión y nada más. No
// exige fila en kaze.profiles porque lo que cambia es la cuenta del ecosistema (auth.users), no datos
// de Kaze, y quien no es miembro podría hacerlo igual contra la API de Auth con su JWT. Lo que sí aporta
// es que, sin sesión, la acción redirija a /login con el protocolo de acciones (el proxy ya no lo hace
// para las server actions: ver lib/supabase/middleware.ts) en vez de volver con un error de Supabase.
export async function requireSesion() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  return { user, supabase }
}

type Perfil = Pick<Database['kaze']['Tables']['profiles']['Row'], 'id' | 'nombre' | 'iniciales' | 'rol'>

// Gate de las server actions de Captura: sesión + fila en kaze.profiles. auth.users se comparte con el
// CMS y el HUB, así que estar autenticado no basta. Devuelve el cliente de sesión para no crear dos.
export async function requireMiembro(): Promise<{
  user: User
  perfil: Perfil
  supabase: Awaited<ReturnType<typeof createClient>>
}> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const { data: perfil, error } = await supabase.from('profiles').select('id, nombre, iniciales, rol').eq('id', user.id).maybeSingle()
  if (error) throw error
  if (!perfil) throw new Error('No eres miembro de Kaze')
  return { user, perfil, supabase }
}
