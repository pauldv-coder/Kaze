import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { adminDb, crearProcesoPrueba, docSemilla, limpiarProcesos } from './_captura'
import { hashCodigo, nuevoToken } from '@/lib/aprobar/hash'
import { armarFotografia } from '@/lib/captura/fotografia'

/* Task 7.6b, fix round 1 (C-M2) · Un fallo POR DENTRO del despachador (leer la solicitud o sus personas, o reclamar la
   clave forzada) no es «ya no corresponde»: el resultado lo dice (`fallo`) y «Reenviar» lo traduce a «No se pudo reenviar…
   Vuelve a intentarlo.». Aquí la consulta de las personas y el RPC del reclamo son los de verdad, envueltos para poder
   romperlos; el transporte es el buzón de prueba (KAZE_CORREO_BUZON): nada sale. */
vi.mock('server-only', () => ({}))
const ctl = vi.hoisted(() => ({ romperPersonas: false, romperReclamo: false, romperAnotar: false, reclamoDice: null as null | Record<string, unknown> }))
vi.mock('@/lib/data/query', async orig => {
  const real = await orig<typeof import('@/lib/data/query')>()
  const selectAllRows = ((...a: Parameters<typeof real.selectAllRows>) => (ctl.romperPersonas
    ? Promise.reject(Object.assign(new Error('roto'), { code: 'XX000' }))
    : real.selectAllRows(...a))) as typeof real.selectAllRows
  return { ...real, selectAllRows }
})
vi.mock('@/lib/supabase/admin', async orig => {
  const real = await orig<typeof import('@/lib/supabase/admin')>()
  return {
    ...real,
    createAdminClient: () => {
      const c = real.createAdminClient()
      return new Proxy(c, {
        get(t, k) {
          if (k === 'rpc' && ctl.romperReclamo) return async () => ({ data: null, error: { code: '55P03', message: 'lock_timeout' } })
          if (k === 'rpc' && ctl.reclamoDice) return async () => ({ data: ctl.reclamoDice, error: null })
          // Anotar el resultado lanza: DESPUÉS de mandar (el despachador lo atrapa).
          if (k === 'from' && ctl.romperAnotar) return (tabla: string) => {
            if (tabla === 'aprobacion_correos') throw Object.assign(new Error('roto'), { code: 'XX000' })
            return t.from(tabla as Parameters<typeof t.from>[0])
          }
          const v = Reflect.get(t, k)
          return typeof v === 'function' ? v.bind(t) : v
        },
      })
    },
  }
})
import { despacharCorreos } from '@/lib/correo/despachar'

const admin = adminDb()
let dir: string, buzon: string
afterAll(() => limpiarProcesos(admin))
beforeEach(() => {
  ctl.romperPersonas = false; ctl.romperReclamo = false; ctl.romperAnotar = false; ctl.reclamoDice = null
  dir = mkdtempSync(path.join(tmpdir(), 'kaze-correos-fallos-'))
  buzon = path.join(dir, 'buzon.jsonl')
  vi.stubEnv('KAZE_CORREO_BUZON', buzon)
  vi.stubEnv('RESEND_API_KEY', '')
  vi.stubEnv('KAZE_URL', 'https://kaze.prueba.test')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})
const lineas = () => (existsSync(buzon) ? readFileSync(buzon, 'utf8').trim().split('\n').filter(Boolean) : [])

/** En revisión con una persona de la aprobación final (Rosa Álvarez, con correo). */
async function enviada() {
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
  const sol = (data as { solicitud?: string }).solicitud
  if (!sol) throw new Error('aprobacion_enviar: ' + JSON.stringify(data))
  const pers = await admin.from('aprobacion_personas').select('id').eq('solicitud_id', sol).single()
  if (pers.error) throw pers.error
  return { sol, clave: 'invitacion:' + pers.data.id }
}
async function filas(sol: string) {
  const { data, error } = await admin.from('aprobacion_correos').select('clave, estado').eq('solicitud_id', sol)
  if (error) throw error
  return data
}

describe('despacharCorreos: un fallo por dentro es `fallo`, no «ya no corresponde»', () => {
  it('si leer las personas falla: fallo, sin reclamar ni mandar nada (forzando o no)', async () => {
    const { sol, clave } = await enviada()
    ctl.romperPersonas = true
    expect(await despacharCorreos(sol, { forzar: clave })).toMatchObject({ fallo: true, forzado: false, espera: false, enviados: [] })
    expect(await despacharCorreos(sol)).toMatchObject({ fallo: true, enviados: [] })
    expect(await filas(sol)).toEqual([])
    expect(lineas()).toEqual([])
  })

  it('si el reclamo de la clave forzada falla: fallo (la clave sí se debía), sin mandar nada', async () => {
    const { sol, clave } = await enviada()
    ctl.romperReclamo = true
    expect(await despacharCorreos(sol, { forzar: clave })).toMatchObject({ fallo: true, forzado: true, enviados: [] })
    expect(lineas()).toEqual([])
  })

  it('si el reclamo de la clave forzada responde un código que no es espera (no_existe, invalido): fallo', async () => {
    const { sol, clave } = await enviada()
    for (const error of ['no_existe', 'invalido']) {
      ctl.reclamoDice = { error }
      expect(await despacharCorreos(sol, { forzar: clave }), error).toMatchObject({ fallo: true, espera: false, forzado: true, enviados: [] })
    }
    ctl.reclamoDice = { error: 'espera' }
    expect(await despacharCorreos(sol, { forzar: clave })).toMatchObject({ fallo: false, espera: true, forzado: true, enviados: [] })
    expect(lineas()).toEqual([])
  })

  it('si algo falla DESPUÉS de mandar la clave forzada, no es fallo del reenvío (salió)', async () => {
    const { sol, clave } = await enviada()
    ctl.romperAnotar = true
    expect(await despacharCorreos(sol, { forzar: clave })).toMatchObject({ fallo: false, forzado: true })
    expect(lineas()).toHaveLength(1)
  })

  it('sin fallos: fallo false (y la vuelta forzada manda)', async () => {
    const { sol, clave } = await enviada()
    expect(await despacharCorreos(sol, { forzar: clave })).toMatchObject({ fallo: false, forzado: true, espera: false, enviados: [clave] })
    expect(await filas(sol)).toEqual([{ clave, estado: 'enviado' }])
  })
})
