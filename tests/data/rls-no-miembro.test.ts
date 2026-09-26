import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { config } from 'dotenv'
config({ path: '.env.local' })
import { createClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { getProjectsList } from '@/lib/data/projects'
import { getProjectsSummary } from '@/lib/data/summary'
import { adminDb, clienteAndrade, crearProcesoPrueba, crearSolicitudPrueba, limpiarProcesos } from './_captura'

// Cliente ANON firmado como un usuario que existe en auth.users pero NO tiene
// fila en kaze.profiles: el equivalente a alguien del CMS. Debe ver CERO.
const db = createClient<Database>(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { db: { schema: 'kaze' }, auth: { persistSession: false } }
)
const HOY = new Date('2026-06-20T12:00:00Z')

beforeAll(async () => {
  const { error } = await db.auth.signInWithPassword({
    email: 'ajeno@cota.test', password: 'cota-demo-2026',
  })
  if (error) throw error
})

describe('un authenticated que NO es miembro de Kaze', () => {
  it('no lee ningún proyecto', async () => {
    const rows = await getProjectsList(db, HOY)
    expect(rows).toHaveLength(0)
  })

  it('obtiene un resumen en cero, no los datos de los clientes', async () => {
    const s = await getProjectsSummary(db, HOY)
    expect(s.total).toBe(0)
    expect(s.ahorroAnual).toBe(0)
    expect(s.nCasos).toBe(0)
  })

  it('tampoco puede escribir', async () => {
    const { error } = await db.from('clients').insert({ nombre: 'Intruso SA' })
    // 42501 = rechazo de RLS. Sin fijar el código, esta aserción pasaría también
    // por un error trivial (columna mal escrita, NOT NULL) y parecería idéntica.
    expect(error?.code).toBe('42501')
  })

  describe('captura de procesos', () => {
    // El seed no trae procesos: sin una fila real, "ve 0" pasaría con la tabla vacía.
    // El de escritura va sin solicitud: si RLS fallara, el borrado entraría de verdad en vez de
    // chocar con el `restrict` de aprobacion_solicitudes.
    let escribible: { id: string; documento: unknown }
    beforeAll(async () => {
      await crearSolicitudPrueba((await crearProcesoPrueba()).id)
      escribible = await crearProcesoPrueba()
    })
    afterAll(() => limpiarProcesos())

    it('no edita ni borra un proceso real: RLS lo deja en 0 filas', async () => {
      const up = await db.from('procesos').update({ documento: {} }).eq('id', escribible.id).select('id')
      expect(up.error).toBeNull()
      expect(up.data).toEqual([])
      const del = await db.from('procesos').delete().eq('id', escribible.id).select('id')
      expect(del.error).toBeNull()
      expect(del.data).toEqual([])
      const { data } = await adminDb().from('procesos').select('documento').eq('id', escribible.id)
      expect(data).toHaveLength(1)
      expect(data![0].documento).toEqual(escribible.documento)
    })

    it('no lee procesos ni aprobaciones', async () => {
      for (const t of ['procesos', 'aprobacion_solicitudes', 'aprobacion_personas'] as const) {
        const { data, error } = await db.from(t).select('id')
        expect(error).toBeNull()
        expect(data).toHaveLength(0)
      }
      const { error } = await db.from('procesos').insert({ client_id: await clienteAndrade(adminDb()), prefijo: 'TST', documento: {} })
      // 42501 también sería la falta de grant: el mensaje confirma que lo frena RLS (es_miembro).
      expect(error?.code).toBe('42501')
      expect(error?.message).toMatch(/row-level security policy for table "procesos"/)
    })
  })
})
