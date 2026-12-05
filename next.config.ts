import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Un proceso grande (reference/captura/ejemplos/grande.json) y el envío a revisión, que lleva el
    // SVG del diagrama (≤ 2 MB), pasan del 1 MB por defecto. Vercel corta en 4,5 MB.
    serverActions: { bodySizeLimit: '4mb' },
  },
  // /aprobar/[token], la página pública de quien aprueba (§6.5, Task 7.5): no se indexa, no manda el token
  // en el Referer a los enlaces externos, no se puede enmarcar y no se guarda en caché. Lo fija
  // tests/data/aprobar-cabeceras.test.ts.
  async headers() {
    return [{
      source: '/aprobar/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Cache-Control', value: 'no-store' },
      ],
    }]
  },
};

export default nextConfig;
