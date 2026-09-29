import { createClient } from '@/lib/supabase/server'
import { getClients } from '@/lib/data/clients'
import { listarProcesos, proyectosParaVincular } from '@/lib/data/procesos'
import { NuevoProceso } from './nuevo-proceso'
import { ANCLA_FOCO, ProcesosTabla } from './procesos-tabla'

export default async function ProcesosPage() {
  const supabase = await createClient()
  // proyectosParaVincular, no getProjects: aquella lleva la guardia de truncamiento y el
  // desempate, y trae `client_id` como columna, así que el desplegable no necesita adaptador.
  const [procesos, clientes, proyectos] = await Promise.all([
    listarProcesos(supabase),
    getClients(supabase),
    proyectosParaVincular(supabase),
  ])

  return (
    // Mismo esqueleto que /proyectos: h-full (NO h-screen) y el scroll dentro del cuerpo.
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-borde bg-white px-7 pt-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            {/* Ancla de foco del borrado: el disparador «Eliminar» se desmonta con su fila, así que
                el foco vuelve aquí. `tabIndex={-1}` es imprescindible —un <h1> no es enfocable y
                .focus() sobre él no hace nada—, y en negativo para no meterlo en el orden de tabulación. */}
            <h1 id={ANCLA_FOCO} tabIndex={-1}
              className="font-display text-[22px] font-bold tracking-tight outline-none focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-marca">Captura de procesos</h1>
            <p className="mt-0.5 text-[12.5px] text-apagado">Entrevistas convertidas en procesos BPMN documentados</p>
          </div>
          <NuevoProceso clientes={clientes.map(c => ({ id: c.id, nombre: c.nombre }))} proyectos={proyectos} />
        </div>
      </header>
      <div className="flex-1 overflow-auto px-7 py-5">
        <ProcesosTabla rows={procesos} />
      </div>
    </div>
  )
}
