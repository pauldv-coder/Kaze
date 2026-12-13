import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Nada usa next/image: sin el optimizador, /_next/image no procesa nada (una superficie menos; revisión de seguridad
  // de la 7.8, 7.8-I1). Lo fija tests/data/aprobar-cabeceras.test.ts.
  images: { unoptimized: true },
  experimental: {
    // Un proceso grande (reference/captura/ejemplos/grande.json) y el envío a revisión, que lleva el
    // SVG del diagrama (≤ 2 MB), pasan del 1 MB por defecto. Vercel corta en 4,5 MB.
    serverActions: { bodySizeLimit: '4mb' },
  },
  // /aprobar/[token], la página pública de quien aprueba (§6.5, Task 7.5): no se indexa, no manda el token
  // en el Referer a los enlaces externos, no se puede enmarcar y no se guarda en caché. Defensa en profundidad
  // (Task 7.8, 7.8-M3; es la única página anónima, en un dominio cuya cookie de sesión del SSO no es httpOnly):
  // nosniff y las directivas de la CSP que no necesitan nonces (sin <base>, formularios solo a la misma origen
  // —el del código no lleva `action`—, sin <object>). Lo fija tests/data/aprobar-cabeceras.test.ts.
  async headers() {
    return [{
      source: '/aprobar/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'" },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }]
  },
};

export default nextConfig;
