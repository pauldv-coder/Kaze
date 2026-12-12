import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

/* Decisión del usuario (2026-12-12): las páginas que corren el trabajo de servidor de los correos automáticos de la
   aprobación fijan maxDuration = 60 (para las Server Actions se fija en la PÁGINA). Que no se pierda en silencio. */
const RAIZ = path.resolve(__dirname, '../..')

describe('maxDuration de las páginas de la aprobación', () => {
  it.each(['app/(app)/procesos/[id]/page.tsx', 'app/aprobar/[token]/page.tsx'])('%s exporta maxDuration = 60', rel => {
    expect(readFileSync(path.join(RAIZ, rel), 'utf8')).toMatch(/^export const maxDuration = 60$/m)
  })
})
