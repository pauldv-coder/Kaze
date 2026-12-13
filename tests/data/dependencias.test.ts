import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

/* Task 7.8 (7.8-I1, decisión del usuario 2026-12-12): Next 16.2.10 estaba dentro del rango de 25 avisos publicados,
   entre ellos dos High de «Denial of Service in App Router using Server Actions» (GHSA-m99w-x7hq-7vfj, <16.2.11, y
   GHSA-p3m5-59mp-jv5r, ≤16.4.0). Las dos acciones de /aprobar/[token] son anónimas a propósito: es la superficie de esos
   avisos. El techo vulnerable más alto era ≤16.4.4: el mínimo es 16.4.5 (se subió a 16.5.1). Que no se baje en silencio. */
const RAIZ = path.resolve(__dirname, '../..')
const MINIMO = [16, 4, 5] as const

/** [mayor, menor, parche] de una versión exacta 'a.b.c' (sin rangos ni prerelease), o null. */
function partes(v: unknown): [number, number, number] | null {
  const m = typeof v === 'string' ? /^(\d+)\.(\d+)\.(\d+)$/.exec(v) : null
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}
const alMenos = (v: [number, number, number], min: readonly [number, number, number]) =>
  v[0] !== min[0] ? v[0] > min[0] : v[1] !== min[1] ? v[1] > min[1] : v[2] >= min[2]

describe('dependencias: Next fuera del rango de los avisos de seguridad', () => {
  const pkg = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as {
    dependencies: Record<string, string>; devDependencies: Record<string, string>
  }

  it('package.json fija next y eslint-config-next a la MISMA versión exacta, ≥ 16.4.5', () => {
    const next = partes(pkg.dependencies.next)
    expect(next, `next = ${pkg.dependencies.next}`).not.toBeNull()
    expect(alMenos(next!, MINIMO), `next = ${pkg.dependencies.next}`).toBe(true)
    expect(pkg.devDependencies['eslint-config-next']).toBe(pkg.dependencies.next)
  })

  it('el next instalado (node_modules) también es ≥ 16.4.5 y el mismo que fija package.json', () => {
    const instalado = (createRequire(path.join(RAIZ, 'package.json'))('next/package.json') as { version: string }).version
    const v = partes(instalado)
    expect(v, `instalado = ${instalado}`).not.toBeNull()
    expect(alMenos(v!, MINIMO), `instalado = ${instalado}`).toBe(true)
    expect(instalado).toBe(pkg.dependencies.next)
  })
})
