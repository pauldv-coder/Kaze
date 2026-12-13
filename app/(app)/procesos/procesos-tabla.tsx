'use client'
import Link from 'next/link'
import { useEffect, useRef, useState, useTransition } from 'react'
import type { EstadoVersion, VersionId } from '@/lib/captura/tipos'
import type { ProcesoListaRow } from '@/lib/data/procesos'
import { relativo } from '@/lib/captura/modelo'
import { eliminarProcesoAction } from './actions'
import { useDialogo } from './use-dialogo'

/** El `<h1>` de page.tsx, que sobrevive al borrado: ahí vuelve el foco cuando la fila se desmonta. */
export const ANCLA_FOCO = 'procesos-titulo'

/* Señal de «acabo de borrar» que cruza el remonte que provoca el redirect de la acción.
   sessionStorage puede lanzar (modo privado, cookies de terceros bloqueadas): si no está
   disponible se pierde el anuncio, que es degradación aceptable, pero nunca rompe el borrado.

   Lleva el id y la hora, y NO se cree a ciegas. Se pone antes del `await`, y solo se retira si la
   promesa resuelve; cualquier otro rechazo que no sea el redirect del éxito —red caída, 500, sesión
   caducada (requireMiembro → redirect('/login')), un intruso sin fila en profiles— la dejaría
   pegada. Con la señal a secas, al volver a /procesos se anunciaba «Proceso eliminado» y el foco
   saltaba al <h1> con el proceso TODAVÍA en la lista: a quien usa un lector de pantalla se le
   afirmaba un borrado destructivo que no había ocurrido. Por eso quien la lee exige además que sea
   fresca y que ese id ya no esté en las filas. */
const SENAL = 'kaze:proceso-eliminado'
const VIGENCIA_MS = 10_000
type Senal = { id: string; ts: number }

const ponerSenal = (id: string) => {
  try { sessionStorage.setItem(SENAL, JSON.stringify({ id, ts: Date.now() } satisfies Senal)) } catch { /* sin anuncio */ }
}
const quitarSenal = () => { try { sessionStorage.removeItem(SENAL) } catch { /* sin anuncio */ } }
/** Lee y BORRA siempre: una señal que no se honra tampoco puede quedarse para la próxima visita. */
function leerYBorrarSenal(): Senal | null {
  try {
    const crudo = sessionStorage.getItem(SENAL)
    sessionStorage.removeItem(SENAL)
    if (crudo === null) return null
    const s: unknown = JSON.parse(crudo)
    if (typeof s !== 'object' || s === null) return null
    const { id, ts } = s as Partial<Senal>
    return typeof id === 'string' && typeof ts === 'number' ? { id, ts } : null
  } catch { return null }        // JSON corrupto o sessionStorage no disponible
}

// Rótulos del prototipo (EstadoProceso de reference/captura/sistema-de-diseno).
// El estado pertenece a una VERSIÓN («As-Is v3 · Borrador»), no al proceso en abstracto.
const ESTADO: Record<EstadoVersion, string> = {
  borrador: 'Borrador',
  revision: 'En revisión',
  aprobado: 'Aprobado',
  cambios: 'Cambios solicitados',
}

/** Datos, no texto ya cocido: en F4 el JSX de la celda pasa a `<EtiquetaVersion>` + `<EstadoProceso>`
 *  y esta función no cambia. */
function versionesDe(p: ProcesoListaRow): { clave: VersionId; numero: number; estado: EstadoVersion }[] {
  const v = [{ clave: 'asis' as VersionId, numero: p.numeroAsis, estado: p.estadoAsis }]
  if (p.numeroTobe !== null && p.estadoTobe !== null) {
    v.push({ clave: 'tobe' as VersionId, numero: p.numeroTobe, estado: p.estadoTobe })
  }
  return v
}

const TH = 'px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-wider text-apagado'
const TD = 'px-4 py-3 align-top'

export function ProcesosTabla({ rows }: { rows: ProcesoListaRow[] }) {
  // UN solo diálogo para toda la tabla, parametrizado por la fila en curso. Con uno por fila,
  // 200 filas son ~150 KB de HTML y otros tantos componentes de cliente, y con la confirmación
  // abierta la fila tendría DOS botones «Eliminar»: cualquier
  // `fila.getByRole('button', { name: 'Eliminar' })` de F4 rompería por modo estricto.
  const [objetivo, setObjetivo] = useState<{ id: string; nombre: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [borrando, iniciar] = useTransition()
  const dialogo = useDialogo(borrando)

  /* El éxito del borrado NO vuelve por el `await`: la acción termina en redirect() y la promesa
     rechaza con NEXT_REDIRECT (que debe propagarse: es la navegación). Y ese redirect REMONTA el
     subárbol —medido: tras borrar, el <p role="status"> es otro nodo del DOM y el foco acaba en
     <body>—, así que NADA del estado de este componente sobrevive al éxito. Por eso la señal viaja
     por sessionStorage: se pone antes de llamar y se retira si la acción responde con un error
     (el éxito nunca llega a esa línea). Al montar de nuevo, se anuncia y se recupera el foco. */
  // El texto se escribe en el nodo, no por estado: en SSR no hay sessionStorage, así que
  // calcularlo en el render daría una discrepancia de hidratación, y `setState` dentro de un
  // efecto lo prohíbe react-hooks/set-state-in-effect. Para una región viva, además, inyectar el
  // texto cuando ya está montada y vacía es lo que dispara el anuncio de forma fiable.
  const anuncio = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const s = leerYBorrarSenal()
    // Fresca Y con la fila efectivamente ausente: si el borrado falló, el proceso sigue en `rows`
    // y aquí no se anuncia nada ni se mueve el foco.
    if (!s || Date.now() - s.ts >= VIGENCIA_MS || rows.some(r => r.id === s.id)) return
    if (anuncio.current) anuncio.current.textContent = 'Proceso eliminado'
    // El disparador se desmontó con su fila; sin esto el foco se queda en <body> y quien navega
    // por teclado vuelve al principio del documento.
    document.getElementById(ANCLA_FOCO)?.focus()
    // `rows` en las dependencias por exhaustive-deps; no cambia el comportamiento, porque
    // leerYBorrarSenal consume la señal en la primera pasada y las siguientes no hacen nada.
  }, [rows])

  const abrirBorrado = (p: ProcesoListaRow) => {
    setError(null)
    if (anuncio.current) anuncio.current.textContent = ''
    setObjetivo({ id: p.id, nombre: p.nombre })
    dialogo.abrir()
  }

  const confirmarBorrado = () => {
    if (!objetivo || borrando) return
    setError(null)
    iniciar(async () => {
      ponerSenal(objetivo.id)
      // Sin try/catch a propósito: si la promesa RESUELVE es un error del dominio (lo esperable se
      // devuelve), y si RECHAZA es el NEXT_REDIRECT del éxito, que tiene que propagarse.
      const r = await eliminarProcesoAction(objetivo.id)
      quitarSenal()                 // solo se llega aquí si falló: el éxito salió por el redirect
      setError(r.error)
    })
  }

  return (
    <>
      {/* Presente desde el primer render y vacío: una región viva que se monta con el texto ya
          dentro no se anuncia en varios lectores. */}
      <p ref={anuncio} role="status" aria-live="polite" className="sr-only" />

      {rows.length === 0 ? (
        <div className="py-16 text-center text-sm text-apagado">Aún no hay procesos. Crea el primero.</div>
      ) : (
        // El scroll horizontal vive DENTRO de la tarjeta: a 400 px el documento no desborda
        // (lo comprueba A1 con documentElement.scrollWidth <= innerWidth).
        // `relative` NO es decorativo: `sr-only` es position:absolute, y sin un ancestro posicionado
        // su bloque contenedor es el documento, así que el <th> de acciones se escapaba de este
        // overflow-x-auto y estiraba documentElement.scrollWidth hasta 727 px. Con `relative` el
        // bloque contenedor es esta tarjeta y el scroll horizontal se queda dentro.
        <div className="relative overflow-x-auto rounded-lg border border-borde bg-white">
          {/* min-w 760 y no 680 por la columna de acciones: «Eliminar» no debe partirse. */}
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
                        <span key={v.clave} className="whitespace-nowrap">
                          {v.clave === 'tobe' ? 'To-Be' : 'As-Is'} v{v.numero} · {ESTADO[v.estado]}
                        </span>
                      ))}
                    </div>
                  </td>
                  {/* «hace N s» cambia con el reloj: el HTML del servidor y el primer render del cliente pueden diferir (React #418). */}
                  <td className={`${TD} whitespace-nowrap text-apagado`} suppressHydrationWarning>{relativo(p.updatedAt)}</td>
                  {/* Con alguna solicitud el proceso es evidencia de una aprobación y
                      aprobacion_solicitudes.proceso_id es `on delete restrict`: la fila no ofrece
                      el enlace en vez de ofrecerlo y fallar al pulsarlo (lib/data/procesos.ts:28). */}
                  <td className={`${TD} whitespace-nowrap text-right`}>
                    {!p.tieneSolicitudes && (
                      // aria-label propio: si no, la lista de elementos de un lector de pantalla
                      // muestra N botones «Eliminar» indistinguibles entre sí.
                      <button type="button" aria-label={`Eliminar ${p.nombre}`} onClick={() => abrirBorrado(p)}
                        className="text-[12.5px] font-semibold text-apagado underline-offset-2 hover:text-estado-mal hover:underline">
                        Eliminar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* m-auto explícito: el preflight de Tailwind v4 borra el margin:auto con que el navegador
          centra un diálogo modal. Nombre accesible CORTO por aria-labelledby y el mensaje por
          aria-describedby: con la frase entera de nombre, el lector la repite dos veces. */}
      <dialog {...dialogo.props} role="alertdialog" aria-labelledby="borrar-titulo" aria-describedby="borrar-mensaje"
        className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-borde bg-white p-0 text-tinta backdrop:bg-tinta/40">
        <div className="flex flex-col gap-4 p-5">
          <h2 id="borrar-titulo" className="font-display text-base font-bold tracking-tight">Eliminar proceso</h2>
          <p id="borrar-mensaje" className="text-sm">
            ¿Eliminar «{objetivo?.nombre ?? ''}»? No se puede deshacer.
          </p>

          {/* role="alert" (región viva asertiva): el error se inserta con el foco en un botón, así
              que sin esto un lector de pantalla no lo lee NUNCA — y es justo el mensaje que todo
              este cambio existe para entregar. */}
          {error && <p role="alert" className="text-xs text-estado-mal">{error}</p>}

          <div className="flex justify-end gap-2">
            {/* Primero en el DOM: showModal() enfoca el primer elemento enfocable, así que el
                destructivo nunca es el foco por defecto. `disabled` en vuelo, junto con el
                onCancel de useDialogo, impide quedarse sin diálogo con el borrado en marcha. */}
            <button type="button" autoFocus disabled={borrando} onClick={dialogo.cerrar}
              className="rounded-md border border-borde px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:text-apagado">
              Cancelar
            </button>
            {/* Sin opacity al deshabilitarse: «Eliminando…» es información de estado, y a
                opacity-45 el blanco sobre rojo se queda en 2,0:1. */}
            <button type="button" onClick={confirmarBorrado} disabled={borrando}
              className="rounded-md bg-estado-mal px-4 py-2 text-sm font-semibold text-white hover:bg-estado-mal/90 disabled:cursor-not-allowed">
              {borrando ? 'Eliminando…' : 'Eliminar'}
            </button>
          </div>
        </div>
      </dialog>
    </>
  )
}
