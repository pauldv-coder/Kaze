import { notFound } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { obtenerProceso, proyectosParaVincular } from '@/lib/data/procesos'
import { leerAprobaciones } from '@/lib/data/aprobaciones'
import { getClients } from '@/lib/data/clients'
import { origenKaze } from '@/lib/captura/aprobacion'
import { Editor } from './editor'
import '../captura.css'

// Un uuid canónico en minúsculas, como los escribe Postgres (el mismo de actions.ts). La forma laxa
// [0-9a-f-]{36} deja pasar '-'.repeat(36), que la base rechaza con 22P02: un 500 en vez de un 404.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// Correos automáticos de la aprobación (las acciones esperan hasta ~12 s); 60 s cabe en el plan Hobby de Vercel con o sin Fluid Compute.
export const maxDuration = 60

export default async function ProcesoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const supabase = await createClient()
  // Sin fila en kaze.profiles el RLS no deja ver el proceso: también da 404 (no se distingue de «no existe»).
  const p = await obtenerProceso(supabase, id)
  if (!p) notFound()
  const [solicitudes, clientes, proyectos, { data: { user } }] = await Promise.all([
    leerAprobaciones(supabase, id), getClients(supabase), proyectosParaVincular(supabase), supabase.auth.getUser(),
  ])
  // El layout de (app) ya redirige a /login sin sesión.
  if (!user) notFound()
  const { data: perfil } = await supabase.from('profiles').select('nombre').eq('id', user.id).maybeSingle()
  // El origen de los enlaces de los correos de aprobación (§6.8, Task 7.2): KAZE_URL (configuración, no secreta) y, de
  // respaldo, las cabeceras. Se calcula aquí porque el editor es del cliente y no lee variables del servidor.
  const h = await headers()
  const origen = origenKaze(process.env.KAZE_URL, h.get('x-forwarded-proto'), h.get('host'))
  return (
    // key: al ir de un proceso a otro, la ruta es la misma y React conservaría el estado (y la cola)
    // del anterior. Con la key, cada proceso monta su propio editor.
    <Editor key={p.id} inicial={p} solicitudes={solicitudes}
      clientes={clientes.map(c => ({ id: c.id, nombre: c.nombre }))} proyectos={proyectos}
      yo={{ id: user.id, nombre: perfil?.nombre ?? user.email ?? '', correo: user.email ?? '' }}
      origen={origen}
      // La pestaña y la versión las lee el editor de la URL (useSearchParams), no de aquí: con Atrás, Next
      // restaura esta página de su caché con el searchParams de la primera carga (Task 4.7b).
      cargaId={crypto.randomUUID()} />
  )
}
