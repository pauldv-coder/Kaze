import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { adminDb, crearProcesoPrueba, limpiarProcesos } from './_captura'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { armarFotografia } from '@/lib/captura/fotografia'
import { docSemilla } from './_captura'

/* Task 7.6b · La anotación del resultado no pisa un reclamo ajeno. Si el envío tarda más que el vencimiento del reclamo
   (5 min) y otro despachador lo reclama mientras tanto, el primero NO debe marcar la fila como suya: la actualización va
   guardada por el `reclamado_at` de SU reclamo. Aquí el transporte es un doble que, a mitad del envío, simula ese otro
   reclamo (y nada sale a ningún lado). */
vi.mock('server-only', () => ({}))
const hook = vi.hoisted(() => ({ durante: null as null | (() => Promise<void>) }))
vi.mock('@/lib/correo/transporte', () => ({
  MINIMO_PETICION_MS: 5000,
  espaciadoMs: () => 0,
  enviar: async () => { await hook.durante?.(); return { ok: true, id: 're_doble' } },
}))
import { despacharCorreos } from '@/lib/correo/despachar'

const admin = adminDb()
afterAll(() => limpiarProcesos(admin))
beforeEach(() => { vi.stubEnv('KAZE_URL', 'https://kaze.prueba.test'); hook.durante = null })
afterEach(() => { vi.unstubAllEnvs() })

describe('despacharCorreos: la anotación va guardada por el reclamo', () => {
  it('si otro reclamó la fila mientras se mandaba, no se marca como enviada (queda el reclamo del otro)', async () => {
    const p = await crearProcesoPrueba(admin)
    const codigo = 'CBM-03-R4TN'
    const { data, error } = await admin.rpc('aprobacion_enviar', {
      p_proceso: p.id, p_version: 'asis', p_rev: p.rev, p_con_vobo: false, p_token: nuevoToken(),
      p_fotografia: armarFotografia(docSemilla(), 'asis', 1) as never, p_svg: null as never,
      p_remitente_nombre: 'Carmen Vidal', p_remitente_correo: 'carmen@cota.test', p_enviada_por: null as never,
      p_personas: [{ etapa: 'final', orden: 1, contacto_num: 3, nombre: 'Rosa Álvarez', cargo: 'Jefa', area: 'Contabilidad',
        correo: 'rosa.alvarez@ejemplo.co', codigo, codigo_hash: hashCodigo(codigo) }] as never,
    })
    if (error) throw error
    const sol = (data as { solicitud: string }).solicitud
    const otro = new Date(Date.now() + 60_000).toISOString()
    hook.durante = async () => {
      const u = await admin.from('aprobacion_correos').update({ reclamado_at: otro }).eq('solicitud_id', sol)
      if (u.error) throw u.error
    }
    const r = await despacharCorreos(sol)
    expect(r.enviados).toHaveLength(1)                        // el transporte dijo ok…
    const { data: filas } = await admin.from('aprobacion_correos').select('estado, reclamado_at, proveedor_id').eq('solicitud_id', sol)
    expect(filas).toHaveLength(1)
    expect(filas![0]).toMatchObject({ estado: 'reclamado', proveedor_id: null })   // …pero la fila es del otro
    expect(new Date(filas![0].reclamado_at).getTime()).toBe(new Date(otro).getTime())
  })
})
