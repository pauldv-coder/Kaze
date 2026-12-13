import { describe, it, expect } from 'vitest'
import { AsyncLocalStorage } from 'node:async_hooks'
import nextConfig from '@/next.config'

// La utilidad de Next carga código de servidor que espera el AsyncLocalStorage global que pone su runtime.
;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
const { unstable_getResponseFromNextConfig } = await import('next/experimental/testing/server')

/* Task 7.5 · Las cabeceras de /aprobar/[token] (§6.5): la página pública de quien aprueba no se indexa,
   no filtra el token por el Referer a los enlaces externos, no se puede enmarcar y no se guarda en caché.
   Se comprueban con la utilidad de Next, que aplica `headers()` de next.config igual que el servidor. El
   e2e de la página (e2e/aprobar-pagina.spec.ts) mira las que llegan de verdad desde `next start`. */

const BASE = 'http://localhost:3100'
const TOKEN = 'A'.repeat(32)
const cabeceras = async (ruta: string) => (await unstable_getResponseFromNextConfig({ url: BASE + ruta, nextConfig })).headers

/** Task 7.8 (7.8-M3): la CSP lleva, además de frame-ancestors, las directivas que no necesitan nonces (sin `<base>`, los
 *  formularios solo a la misma origen, sin `<object>`), y nosniff. Defensa en profundidad: es la única página anónima,
 *  en un dominio cuya cookie de sesión del SSO no es httpOnly. */
const CSP = "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"
const ESPERADAS = {
  'x-robots-tag': 'noindex, nofollow',
  'referrer-policy': 'no-referrer',
  'content-security-policy': CSP,
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'cache-control': 'no-store',
}

describe('cabeceras de /aprobar', () => {
  it('next.config declara exactamente estas para /aprobar/:path*', async () => {
    expect(await nextConfig.headers?.()).toEqual([{
      source: '/aprobar/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Content-Security-Policy', value: CSP },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }])
  })

  it('/aprobar/<token> (y lo que cuelgue de él) las lleva todas', async () => {
    for (const ruta of [`/aprobar/${TOKEN}`, `/aprobar/${TOKEN}?x=1`, '/aprobar/x/y']) {
      const h = await cabeceras(ruta)
      for (const [k, v] of Object.entries(ESPERADAS)) expect(h.get(k), `${ruta} · ${k}`).toBe(v)
    }
  })

  it('el resto de la app no: ni las páginas internas ni lo que solo empieza como «aprobar»', async () => {
    for (const ruta of ['/procesos', '/login', '/aprobarx', '/aprobaciones/x']) {
      const h = await cabeceras(ruta)
      for (const k of Object.keys(ESPERADAS)) expect(h.get(k), `${ruta} · ${k}`).toBeNull()
    }
  })

  it('se conserva el tope de 4 MB de las server actions (el envío a revisión lleva el SVG)', () => {
    expect(nextConfig.experimental?.serverActions?.bodySizeLimit).toBe('4mb')
  })

  // Task 7.8 (7.8-I1): nada usa next/image; sin el optimizador, /_next/image no procesa nada.
  it('el optimizador de imágenes está apagado', () => {
    expect(nextConfig.images?.unoptimized).toBe(true)
  })
})
