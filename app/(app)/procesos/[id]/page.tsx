import { notFound } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { obtenerProceso, proyectosParaVincular } from '@/lib/data/procesos'
import { leerAprobaciones } from '@/lib/data/aprobaciones'
import { getClients } from '@/lib/data/clients'
import { leerEnlace } from '@/lib/captura/editor'
import { Editor } from './editor'
import '../captura.css'

// Un uuid canónico en minúsculas, como los escribe Postgres (el mismo de actions.ts). La forma laxa
// [0-9a-f-]{36} deja pasar '-'.repeat(36), que la base rechaza con 22P02: un 500 en vez de un 404.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export default async function ProcesoPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const { id } = await params
  if (!UUID.test(id)) notFound()
  const supabase = await createClient()
  // Sin fila en kaze.profiles el RLS no deja ver el proceso: también da 404 (no se distingue de «no existe»).
  const p = await obtenerProceso(supabase, id)
  if (!p) notFound()
  const [sp, solicitudes, clientes, proyectos, { data: { user } }] = await Promise.all([
    searchParams, leerAprobaciones(supabase, id), getClients(supabase), proyectosParaVincular(supabase), supabase.auth.getUser(),
  ])
  // El layout de (app) ya redirige a /login sin sesión.
  if (!user) notFound()
  const { data: perfil } = await supabase.from('profiles').select('nombre').eq('id', user.id).maybeSingle()
  return (
    // key: al ir de un proceso a otro, la ruta es la misma y React conservaría el estado (y la cola)
    // del anterior. Con la key, cada proceso monta su propio editor.
    <Editor key={p.id} inicial={p} solicitudes={solicitudes}
      clientes={clientes.map(c => ({ id: c.id, nombre: c.nombre }))} proyectos={proyectos}
      yo={{ id: user.id, nombre: perfil?.nombre ?? user.email ?? '', correo: user.email ?? '' }}
      enlace={leerEnlace(sp, p.documento.versiones.tobe !== null && p.numeros.tobe !== null)} />
  )
}
