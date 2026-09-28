import Link from 'next/link'
import type { EstadoVersion } from '@/lib/captura/tipos'
import type { ProcesoListaRow } from '@/lib/data/procesos'
import { relativo } from '@/lib/captura/modelo'
import { EliminarProceso } from './eliminar-proceso'

// Rótulos del prototipo (EstadoProceso de reference/captura/sistema-de-diseno).
// El estado pertenece a una VERSIÓN («As-Is v3 · Borrador»), no al proceso en abstracto.
const ESTADO: Record<EstadoVersion, string> = {
  borrador: 'Borrador',
  revision: 'En revisión',
  aprobado: 'Aprobado',
  cambios: 'Cambios solicitados',
}

// Texto plano a propósito: EtiquetaVersion y EstadoProceso (chips del sistema de diseño)
// llegan en F4 y sustituyen solo el contenido de esta celda.
function versionesDe(p: ProcesoListaRow): { clave: string; texto: string }[] {
  const v = [{ clave: 'asis', texto: `As-Is v${p.numeroAsis} · ${ESTADO[p.estadoAsis]}` }]
  if (p.numeroTobe !== null && p.estadoTobe !== null) {
    v.push({ clave: 'tobe', texto: `To-Be v${p.numeroTobe} · ${ESTADO[p.estadoTobe]}` })
  }
  return v
}

const TH = 'px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-apagado'
const TD = 'px-4 py-3 align-top'

export function ProcesosTabla({ rows }: { rows: ProcesoListaRow[] }) {
  if (rows.length === 0) {
    return <div className="py-16 text-center text-sm text-apagado">Aún no hay procesos. Crea el primero.</div>
  }
  return (
    // El scroll horizontal vive DENTRO de la tarjeta: a 400 px el documento no desborda
    // (lo comprueba A1 con documentElement.scrollWidth <= innerWidth).
    // `relative` NO es decorativo: `sr-only` es position:absolute, y sin un ancestro posicionado
    // su bloque contenedor es el documento, así que el <th> de acciones se escapaba de este
    // overflow-x-auto y estiraba documentElement.scrollWidth hasta 727 px. Con `relative` el
    // bloque contenedor es esta tarjeta y el scroll horizontal se queda dentro.
    <div className="relative overflow-x-auto rounded-lg border border-borde bg-white">
      {/* min-w sube de 680 a 760 con la columna de acciones: «Eliminar» no debe partirse. */}
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-borde">
          <tr>
            {['Proceso', 'Cliente', 'A3', 'Versiones', 'Actualizado'].map(h => (
              <th key={h} scope="col" className={TH}>{h}</th>
            ))}
            {/* Columna de acciones: el rótulo es solo para lectores de pantalla (prototipo, app.jsx:263). */}
            <th scope="col" className={TH}><span className="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {rows.map(p => (
            <tr key={p.id}>
              <td className={`${TD} min-w-0`}>
                <Link href={`/procesos/${p.id}`} className="font-display text-sm font-semibold hover:text-marca">
                  {p.nombre}
                </Link>
                {/* `codigo` sale de documento->>'codigoDoc': un proceso recién creado aún no lo tiene. */}
                <div className="mt-0.5 text-[11.5px] tabular-nums text-apagado">{p.codigo ?? '—'}</div>
              </td>
              <td className={TD}>{p.cliente ?? '—'}</td>
              <td className={`${TD} tabular-nums`}>{p.a3 ?? '—'}</td>
              <td className={TD}>
                <div className="flex flex-col gap-0.5">
                  {versionesDe(p).map(v => (
                    <span key={v.clave} className="whitespace-nowrap">{v.texto}</span>
                  ))}
                </div>
              </td>
              <td className={`${TD} whitespace-nowrap text-apagado`}>{relativo(p.updatedAt)}</td>
              {/* Con alguna solicitud el proceso es evidencia de una aprobación y
                  aprobacion_solicitudes.proceso_id es `on delete restrict`: la fila no ofrece
                  el enlace en vez de ofrecerlo y fallar al pulsarlo (lib/data/procesos.ts:28). */}
              <td className={`${TD} whitespace-nowrap text-right`}>
                {!p.tieneSolicitudes && <EliminarProceso id={p.id} nombre={p.nombre} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
