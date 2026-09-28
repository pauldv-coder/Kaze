'use server'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { requireMiembro } from '@/lib/auth/guards'
import { crearProceso, eliminarProceso } from '@/lib/data/procesos'

// Una server action es un endpoint POST público: el gate de la página no la protege.
// requireMiembro() (sesión + fila en kaze.profiles) va DENTRO de cada acción.
// Las acciones del editor (F4–F7) se agregan a este mismo archivo.
const UUID = /^[0-9a-f-]{36}$/

export async function crearProcesoAction(input: { clientId: string; projectId: string | null; nombre: string }) {
  const { user, supabase } = await requireMiembro()
  if (!UUID.test(input.clientId) || (input.projectId !== null && !UUID.test(input.projectId)) || typeof input.nombre !== 'string') throw new Error('Datos inválidos')
  const id = await crearProceso(supabase, user.id, input)
  // Antes del redirect: el destino necesita la lista fresca (docs de Next 16, «Server Actions»).
  revalidatePath('/procesos')
  redirect(`/procesos/${id}`)
}

export async function eliminarProcesoAction(id: string) {
  const { supabase } = await requireMiembro()
  if (!UUID.test(id)) throw new Error('Datos inválidos')
  await eliminarProceso(supabase, id)
  revalidatePath('/procesos')
  redirect('/procesos')
}
