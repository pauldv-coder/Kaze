import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { selectAllRows } from '@/lib/data/query'
import { correoDePersona, correoValido, type Decision, type Etapa, type EstadoSolicitud } from '@/lib/captura/aprobacion'
import type { VersionId } from '@/lib/captura/tipos'
import { correosDebidos, esClaveCorreo, laQueCerro, type Debido } from './debidos'
import { correoAprobada, correoAuto, correoAvisoInformados, correoCambios } from './plantillas'
import { enviar, espaciadoMs, type Mensaje } from './transporte'
import type { ErrorCorreo } from './estado'

/* Correos automáticos de la aprobación (§6.8, Task 7.6b) · el despachador. Solo del servidor (clave de servicio).
   Recibe SOLO el id de la solicitud (quien llama lo saca de lo que ya verificó: la sesión del miembro o el acceso de
   /aprobar); todo lo demás —estado, personas, direcciones, códigos, el enlace— sale de la base y de KAZE_URL.
   Calcula lo que el estado debe (debidos.ts) y, de a una clave, la reclama (aprobacion_correo_reclamar) JUSTO antes
   de mandarla y anota el resultado. Lo enviado no sale dos veces sin forzar; un error se reintenta en la vuelta
   siguiente con otra clave de idempotencia; un reclamo vencido, con la misma.
   Nunca lanza: un correo que no sale se ve en el panel (con «Reenviar») y no cambia el resultado de quien llamó.
   A la consola va solo el id de la solicitud, la clave y el código del error: nunca direcciones, códigos ni tokens. */

export interface ResultadoDespacho {
  /** Si `forzar` nombró una clave que el estado debe (y se intentó). */
  forzado: boolean
  enviados: string[]
  errores: { clave: string; error: ErrorCorreo }[]
  /** Se acabó el plazo: lo que faltaba queda debido (sin reclamar) para la vuelta siguiente. */
  agotado: boolean
}
export interface OpcionesDespacho {
  /** Reenviar esa clave aunque ya haya salido (el intento siguiente), si el estado la debe; si no, la vuelta no hace
   *  nada (forzado: false). Lo demás que se deba sale en la misma vuelta, sin forzar. */
  forzar?: string
  /** Tiempo total de la vuelta (10 s por defecto). */
  plazoMs?: number
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const PLAZO_MS = 10_000
/** Con menos que esto por delante no se reclama otro correo: queda para la vuelta siguiente. */
const MINIMO_RESTANTE_MS = 1000
const ORIGEN_VALIDO = /^https?:\/\/[^\s"'<>\\]+$/i
const dormir = (ms: number) => new Promise<void>(r => setTimeout(r, ms))
const anotar = (solicitud: string, clave: string, codigo: string) => console.warn('[correos]', solicitud, clave, codigo)

type Persona = {
  id: string; etapa: Etapa; nombre: string; correo: string | null; codigo: string; decision: Decision
  comentario: string | null; via: 'enlace' | 'manual' | null; registrada_at: string | null
}

export async function despacharCorreos(solicitudId: string, op: OpcionesDespacho = {}): Promise<ResultadoDespacho> {
  const r: ResultadoDespacho = { forzado: false, enviados: [], errores: [], agotado: false }
  if (typeof solicitudId !== 'string' || !UUID.test(solicitudId)) return r
  const inicio = Date.now()
  const plazo = op.plazoMs ?? PLAZO_MS
  try {
    const admin = createAdminClient()
    const { data: sol, error: e1 } = await admin.from('aprobacion_solicitudes')
      .select('id, proceso_id, version, numero, estado, enlace_token, remitente_nombre, remitente_correo, nombre:fotografia->>nombre, codigoDoc:fotografia->>codigoDoc')
      .eq('id', solicitudId).maybeSingle()
    if (e1) throw e1
    if (!sol || sol.estado === 'retirada') return r
    const personas = (await selectAllRows('aprobacion_personas', admin.from('aprobacion_personas')
      .select('id, etapa, nombre, correo, codigo, decision, comentario, via, registrada_at', { count: 'exact' })
      .eq('solicitud_id', solicitudId)
      .order('etapa', { ascending: false }).order('orden').order('id'))) as Persona[]
    // Los informados, del documento VIVO: la fotografía no guarda contactos (§6.4). Como el menú «Avisar a los
    // informados»: papel informado y un correo válido (sin repetir).
    const { data: proc, error: e2 } = await admin.from('procesos').select('participantes:documento->participantes').eq('id', sol.proceso_id).maybeSingle()
    if (e2) throw e2
    const informados = informadosDelDocumento(proc?.participantes)

    let debidos = correosDebidos({ estado: sol.estado as EstadoSolicitud, remitente_correo: sol.remitente_correo, personas, informados })
    // Forzar: esa clave primero y solo ella con p_forzar; lo demás que se deba sale en la misma vuelta (sin forzar).
    if (op.forzar !== undefined) {
      const uno = esClaveCorreo(op.forzar) ? debidos.find(d => d.clave === op.forzar) : undefined
      if (!uno) return r
      r.forzado = true
      debidos = [uno, ...debidos.filter(d => d !== uno)]
    }
    if (!debidos.length) return r

    const origen = (process.env.KAZE_URL ?? '').trim().replace(/\/+$/, '')
    const hayOrigen = ORIGEN_VALIDO.test(origen)
    const base = {
      proceso: sol.nombre ?? '', codigoDoc: sol.codigoDoc ?? null,
      version: sol.version as VersionId, numero: sol.numero,
    }
    const enlaceAnalista = origen + '/procesos/' + sol.proceso_id + '?tab=aprobacion'
    const analista = (sol.remitente_correo ?? '').trim()
    // «Responder a» solo con un correo válido (sale de la sesión de quien envió; sin él, el campo no viaja).
    const responderA = correoValido(analista) ? analista : undefined

    const armar = (d: Debido): Mensaje | null => {
      if (d.tipo === 'invitacion') {
        const p = personas.find(x => x.id === d.personaId)
        if (!p || !correoValido(p.correo)) return null
        const enlace = origen + '/aprobar/' + sol.enlace_token
        const c = correoDePersona({
          proceso: base.proceso, codigoDoc: base.codigoDoc,
          solicitud: { version: base.version, numero: base.numero, enlace_token: sol.enlace_token },
          persona: { etapa: p.etapa, nombre: p.nombre, correo: p.correo, codigo: p.codigo },
          origen, remitente: sol.remitente_nombre,
        })
        return { para: [p.correo!.trim()], responderA, ...correoAuto(c, [enlace]) }
      }
      if (d.tipo === 'cambios') {
        const pidieron = personas.filter(p => p.decision === 'cambios')
          .sort((a, b) => String(a.registrada_at ?? '').localeCompare(String(b.registrada_at ?? '')) || a.id.localeCompare(b.id))
          .map(p => ({ nombre: p.nombre, comentario: p.comentario }))
        return { para: [analista], responderA, ...correoCambios({ ...base, analista: sol.remitente_nombre, pidieron, enlace: enlaceAnalista }) }
      }
      if (d.tipo === 'aprobada') {
        const ultima = laQueCerro(personas)?.nombre ?? ''
        return {
          para: [analista], responderA,
          ...correoAprobada({ ...base, analista: sol.remitente_nombre, ultima, hayInformados: informados.length > 0, enlace: enlaceAnalista }),
        }
      }
      // Los informados, en copia oculta, a nombre de quien envió (Resend exige un `to`; la dirección de notificaciones
      // no recibe correo).
      return { para: [analista], cco: informados, responderA, ...correoAvisoInformados({ ...base, remitente: sol.remitente_nombre }) }
    }

    let mandoAlgo = false
    for (const d of debidos) {
      if (mandoAlgo && espaciadoMs() > 0) await dormir(espaciadoMs())
      const restante = plazo - (Date.now() - inicio)
      if (restante < MINIMO_RESTANTE_MS) { r.agotado = true; break }

      const { data: rec, error: e3 } = await admin.rpc('aprobacion_correo_reclamar', {
        p_solicitud: solicitudId, p_clave: d.clave,
        p_persona: (d.tipo === 'invitacion' ? d.personaId : null) as never,
        p_forzar: r.forzado && d.clave === op.forzar,
      })
      if (e3) { anotar(solicitudId, d.clave, 'reclamo:' + (e3.code ?? 'error')); continue }
      const fila = rec as { id?: unknown; intentos?: unknown; reclamado_at?: unknown; error?: unknown } | null
      if (fila === null) continue                                   // ya enviado, o otro lo está mandando
      if (typeof fila.id !== 'string' || typeof fila.intentos !== 'number' || typeof fila.reclamado_at !== 'string') {
        anotar(solicitudId, d.clave, 'reclamo:' + String(fila.error ?? 'respuesta'))
        continue
      }

      const mensaje = hayOrigen ? armar(d) : null
      const envio = !hayOrigen
        ? { ok: false as const, error: 'config' as const }
        : mensaje === null
          ? { ok: false as const, error: 'rechazado' as const }
          : await enviar(mensaje, { clave: `${solicitudId}/${d.clave}/${fila.intentos}`, plazoMs: restante })
      if (hayOrigen && mensaje) mandoAlgo = true

      const { data: anotada, error: e4 } = await admin.from('aprobacion_correos')
        .update(envio.ok
          ? { estado: 'enviado', error: null, enviado_at: new Date().toISOString(), proveedor_id: envio.id?.slice(0, 200) ?? null }
          : { estado: 'error', error: envio.error })
        .eq('id', fila.id).eq('estado', 'reclamado').eq('reclamado_at', fila.reclamado_at)
        .select('id')
      if (e4) anotar(solicitudId, d.clave, 'anotar:' + (e4.code ?? 'error'))
      else if (!anotada?.length) anotar(solicitudId, d.clave, 'anotar:reclamado_por_otro')

      if (envio.ok) r.enviados.push(d.clave)
      else {
        r.errores.push({ clave: d.clave, error: envio.error })
        anotar(solicitudId, d.clave, envio.error)
        if (envio.error === 'limite') break                         // el proveedor pidió esperar: lo demás, después
      }
    }
  } catch (e) {
    anotar(solicitudId, '-', 'despacho:' + String((e as { code?: unknown })?.code ?? 'error'))
  }
  return r
}

/** Los correos válidos de los informados del documento, sin repetir (sin distinguir mayúsculas). */
function informadosDelDocumento(participantes: unknown): string[] {
  if (!Array.isArray(participantes)) return []
  const vistos = new Set<string>()
  const correos: string[] = []
  for (const c of participantes) {
    if (!c || typeof c !== 'object') continue
    const { papel, correo } = c as { papel?: unknown; correo?: unknown }
    if (papel !== 'informado' || typeof correo !== 'string' || !correoValido(correo)) continue
    const limpio = correo.trim()
    if (vistos.has(limpio.toLowerCase())) continue
    vistos.add(limpio.toLowerCase())
    correos.push(limpio)
  }
  return correos
}
