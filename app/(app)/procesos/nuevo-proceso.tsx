'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { crearProcesoAction } from './actions'
// Solo el tipo: `import type` se borra al compilar, así que el bundle de cliente no arrastra
// lib/data/procesos (ni su cliente de Supabase).
import type { ProyectoVinculable } from '@/lib/data/procesos'

type ClienteOpcion = { id: string; nombre: string }

const CAMPO = 'w-full rounded-md border border-borde bg-white px-3 py-2 text-sm'
const ETIQUETA = 'mb-1 block text-[11.5px] font-semibold uppercase tracking-wider text-apagado'

export function NuevoProceso({ clientes, proyectos }: { clientes: ClienteOpcion[]; proyectos: ProyectoVinculable[] }) {
  const [abierto, setAbierto] = useState(false)
  const [nombre, setNombre] = useState('')
  const [clientId, setClientId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [enviando, iniciar] = useTransition()
  const dialogo = useRef<HTMLDialogElement>(null)

  // <dialog> nativo con showModal(): el navegador ya atrapa el foco y cierra con Esc
  // (el evento `cancel` dispara `close`, que devuelve el estado a cerrado).
  useEffect(() => {
    const d = dialogo.current
    if (!d) return
    if (abierto && !d.open) d.showModal()
    if (!abierto && d.open) d.close()
  }, [abierto])

  const abrir = () => {
    setNombre('')
    setClientId('')
    setProjectId('')
    setError(null)
    setAbierto(true)
  }

  const listo = nombre.trim().length > 0 && clientId !== ''

  const enviar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!listo || enviando) return
    setError(null)
    iniciar(async () => {
      try {
        // La acción termina en redirect(): si vuelve, es que algo falló antes.
        await crearProcesoAction({ clientId, projectId: projectId || null, nombre: nombre.trim() })
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo crear el proceso')
      }
    })
  }

  // Solo los A3 del cliente elegido; al cambiar de cliente el A3 se vacía (§5.5: el par
  // cliente/A3 se escribe entero, y un A3 de otro cliente lo rechaza la capa de datos).
  const a3DelCliente = proyectos.filter(p => p.clientId === clientId)

  return (
    <>
      <button type="button" onClick={abrir}
        className="rounded-md bg-tinta px-4 py-2 text-sm font-semibold text-white hover:bg-tinta/90">
        Nuevo proceso
      </button>

      {/* m-auto explícito: el preflight de Tailwind v4 pone margin:0 en todo y se lleva por
          delante el `margin:auto` con que el navegador centra un diálogo modal. */}
      <dialog ref={dialogo} onClose={() => setAbierto(false)} aria-labelledby="np-titulo"
        className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border border-borde bg-white p-0 text-tinta backdrop:bg-tinta/40">
        <form onSubmit={enviar} className="flex flex-col gap-4 p-5">
          <h2 id="np-titulo" className="font-display text-base font-bold tracking-tight">Nuevo proceso</h2>

          <div>
            <label htmlFor="np-nombre" className={ETIQUETA}>Nombre del proceso</label>
            <input id="np-nombre" autoFocus value={nombre} onChange={e => setNombre(e.target.value)}
              maxLength={200} placeholder="Radicación de facturas" className={CAMPO} />
          </div>

          <div>
            <label htmlFor="np-cliente" className={ETIQUETA}>Cliente</label>
            <select id="np-cliente" value={clientId} className={CAMPO}
              onChange={e => { setClientId(e.target.value); setProjectId('') }}>
              <option value="">Elige un cliente</option>
              {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>

          <div>
            <label htmlFor="np-a3" className={ETIQUETA}>Proyecto A3 (opcional)</label>
            <select id="np-a3" value={projectId} disabled={clientId === ''} className={CAMPO}
              onChange={e => setProjectId(e.target.value)}>
              <option value="">Sin proyecto A3</option>
              {a3DelCliente.map(p => <option key={p.id} value={p.id}>{p.code} · {p.titulo}</option>)}
            </select>
          </div>

          {error && <p className="text-xs text-estado-mal">{error}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAbierto(false)}
              className="rounded-md border border-borde px-4 py-2 text-sm font-semibold">
              Cancelar
            </button>
            <button type="submit" disabled={!listo || enviando}
              className="rounded-md bg-marca-cta px-4 py-2 text-sm font-semibold text-white hover:bg-marca-cta-hover disabled:cursor-not-allowed disabled:opacity-45">
              {enviando ? 'Creando…' : 'Crear proceso'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}
