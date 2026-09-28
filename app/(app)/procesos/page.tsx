import { createClient } from '@/lib/supabase/server'
import { getClients } from '@/lib/data/clients'
import { getProjects } from '@/lib/data/projects'
import { listarProcesos } from '@/lib/data/procesos'
import { NuevoProceso, type ProyectoOpcion } from './nuevo-proceso'
import { ProcesosTabla } from './procesos-tabla'

export default async function ProcesosPage() {
  const supabase = await createClient()
  const [procesos, clientes, proyectos] = await Promise.all([
    listarProcesos(supabase),
    getClients(supabase),
    getProjects(supabase),
  ])

  // getProjects trae el cliente embebido (no la columna client_id): el id sale de ahí.
  // Un A3 sin cliente no se puede ofrecer, porque el diálogo filtra por cliente.
  const a3: ProyectoOpcion[] = proyectos.flatMap(p =>
    p.client ? [{ id: p.id, clientId: p.client.id, code: p.code, titulo: p.titulo }] : []
  )

  return (
    // Mismo esqueleto que /proyectos: h-full (NO h-screen) y el scroll dentro del cuerpo.
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-borde bg-white px-7 pt-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-[22px] font-bold tracking-tight">Captura de procesos</h1>
            <p className="mt-0.5 text-[12.5px] text-apagado">Entrevistas convertidas en procesos BPMN documentados</p>
          </div>
          <NuevoProceso clientes={clientes.map(c => ({ id: c.id, nombre: c.nombre }))} proyectos={a3} />
        </div>
      </header>
      <div className="flex-1 overflow-auto px-7 py-5">
        <ProcesosTabla rows={procesos} />
      </div>
    </div>
  )
}
