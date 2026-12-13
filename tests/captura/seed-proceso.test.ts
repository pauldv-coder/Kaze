import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'
import { esUrlLocal, sembrarProcesoEjemplo } from '../../scripts/seed-proceso'

/* Task 8.2 (fix round): el proceso de ejemplo lleva códigos de verificación fijos y documentados: solo se siembra en local. */

describe('esUrlLocal', () => {
  it.each(['http://127.0.0.1:55321', 'http://localhost:55321', 'http://[::1]:55321', 'http://LOCALHOST'])('%s es local', u => {
    expect(esUrlLocal(u)).toBe(true)
  })
  it.each(['https://nrysdnavawyhaqgruunl.supabase.co', 'https://localhost.evil.com', 'http://127.0.0.1.evil.com', 'http://evil.com/127.0.0.1', '', 'no es url', undefined])('%s no lo es', u => {
    expect(esUrlLocal(u)).toBe(false)
  })
})

describe('sembrarProcesoEjemplo', () => {
  const sinRed = new Proxy({}, { get() { throw new Error('tocó la base') } }) as unknown as SupabaseClient<Database, 'kaze'>
  const a3 = { id: 'a', client_id: 'c' }
  it('con una URL alojada lanza, sin tocar la base', async () => {
    await expect(sembrarProcesoEjemplo(sinRed, a3, 'u', 'https://nrysdnavawyhaqgruunl.supabase.co')).rejects.toThrow(/solo local/i)
  })
  it('con una URL local sigue adelante (llega a la base)', async () => {
    await expect(sembrarProcesoEjemplo(sinRed, a3, 'u', 'http://127.0.0.1:55321')).rejects.toThrow('tocó la base')
  })
})
