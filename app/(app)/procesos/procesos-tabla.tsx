import Link from 'next/link'
import type { EstadoVersion } from '@/lib/captura/tipos'
import type { ProcesoListaRow } from '@/lib/data/procesos'
import { relativo } from '@/lib/captura/modelo'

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
    <div className="overflow-x-auto rounded-lg border border-borde bg-white">
      <table className="w-full min-w-[680px] text-left text-sm">
        <thead className="border-b border-borde">
          <tr>
            {['Proceso', 'Cliente', 'A3', 'Versiones', 'Actualizado'].map(h => (
              <th key={h} scope="col" className={TH}>{h}</th>
            ))}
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
