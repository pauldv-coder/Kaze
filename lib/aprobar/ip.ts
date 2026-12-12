/* La IP de quien intenta un código en /aprobar/[token] (§6.5: 10 fallidos por IP en 15 min).

   El límite solo sirve si la IP no la elige el atacante. En Vercel se usa `x-vercel-forwarded-for` (o
   `x-real-ip`), que escribe su borde, y nunca `x-forwarded-for`: Vercel documenta que la sobrescribe,
   pero un proxy puesto delante de Vercel puede reescribirla. De una lista se toma el ÚLTIMO valor: el
   de la izquierda lo puede escribir el cliente (el error clásico con `x-forwarded-for`); el de la
   derecha lo añadió el proxy de confianza más cercano. Fuera de Vercel (local) no hay cabecera
   confiable y se toma la que haya, con la misma regla.

   Se normaliza para que una misma dirección no cuente como varias:
   - IPv4 sin ceros a la izquierda ni puerto;
   - IPv4 mapeada en IPv6 (`::ffff:a.b.c.d`, también en hex) → esa IPv4;
   - IPv6 → su /64: un cliente suele tener todo un /64 y, si contara cada dirección, rotaría la parte
     baja para renovar el cupo;
   - lo que no es una IP → 'desconocida' (un solo cupo para todas).

   La cabecera la puede escribir el cliente: se analiza a mano, carácter a carácter y en tiempo lineal,
   sin expresiones regulares. Lógica pura, sin Next ni `server-only`: se prueba en node. */

/** Lo que ofrece `headers()` de Next (o un `Headers`). */
export type Cabeceras = { get(nombre: string): string | null }

const DESCONOCIDA = 'desconocida'
/** Más que cualquier IP escrita (IPv6 con corchetes, zona y puerto): lo que pase de aquí no es una IP. */
const MAX_LARGO = 100

/** La IP de quien hace la petición, normalizada, para el hash de `aprobacion_intentos`. `vercel`:
 *  si corre en un despliegue de Vercel (`VERCEL_ENV` production o preview; no `VERCEL`, que `vercel dev`
 *  pone también en local). Sin cabecera: 'desconocida' en Vercel (no debería pasar) y 'local' fuera. */
export function ipDelCliente(h: Cabeceras, { vercel }: { vercel: boolean }): string {
  // `??` es presencia, no validez: una cabecera con algo que no es una IP no cede el paso a la
  // siguiente (daría 'desconocida').
  // La rama `!vercel` es para desarrollo: tomar el último valor de `x-forwarded-for` da la dirección del
  // proxy anterior, no la del cliente, así que NO sirve para un despliegue detrás de otro proxy (juntaría
  // a todos en un solo cupo de intentos). Un despliegue así tendría que decir de qué cabecera fiarse.
  const valor = vercel
    ? ultimoValor(h, 'x-vercel-forwarded-for') ?? ultimoValor(h, 'x-real-ip')
    : ultimoValor(h, 'x-forwarded-for') ?? ultimoValor(h, 'x-real-ip')
  if (valor === null) return vercel ? DESCONOCIDA : 'local'
  return normalizar(valor)
}

/** El último valor de la lista de la cabecera (`Headers` une las repetidas con ", "), recortado; null
 *  si falta o queda vacío. */
function ultimoValor(h: Cabeceras, nombre: string): string | null {
  const v = h.get(nombre)
  if (typeof v !== 'string') return null
  const s = v.slice(v.lastIndexOf(',') + 1).trim()
  return s === '' ? null : s
}

function normalizar(s: string): string {
  if (s.length > MAX_LARGO) return DESCONOCIDA
  // [IPv6] o [IPv6]:puerto
  if (s[0] === '[') {
    const cierre = s.indexOf(']')
    if (cierre < 0) return DESCONOCIDA
    const resto = s.slice(cierre + 1)
    if (resto !== '' && !(resto[0] === ':' && esPuerto(resto.slice(1)))) return DESCONOCIDA
    return deIpv6(s.slice(1, cierre))
  }
  const dosPuntos = s.indexOf(':')
  if (dosPuntos < 0) return deIpv4(s)
  // Un solo ':' es IPv4:puerto. Con más, IPv6, que sin corchetes no lleva puerto.
  if (s.indexOf(':', dosPuntos + 1) < 0) return esPuerto(s.slice(dosPuntos + 1)) ? deIpv4(s.slice(0, dosPuntos)) : DESCONOCIDA
  return deIpv6(s)
}

function deIpv4(s: string): string {
  const o = ipv4(s)
  return o ? o.join('.') : DESCONOCIDA
}

function deIpv6(s: string): string {
  // La zona (fe80::1%eth0) dice por qué interfaz se llega, no de quién es la dirección.
  const pct = s.indexOf('%')
  const g = ipv6(pct < 0 ? s : s.slice(0, pct))
  if (!g) return DESCONOCIDA
  // ::ffff:a.b.c.d (80 bits en cero y ffff) es una IPv4 escrita como IPv6: cuenta como esa IPv4.
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff)
    return [g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff].join('.')
  return g.slice(0, 4).map(n => n.toString(16).padStart(4, '0')).join(':') + '::/64'
}

/* ---------- el análisis, a mano ---------- */

/** Valor de un dígito hex, o -1. */
function hex(c: number): number {
  if (c >= 48 && c <= 57) return c - 48    // 0-9
  if (c >= 97 && c <= 102) return c - 87   // a-f
  if (c >= 65 && c <= 70) return c - 55    // A-F
  return -1
}

/** Entero de 1 a `max` dígitos en base `base` (10 o 16), o -1. */
function entero(s: string, max: number, base: 10 | 16): number {
  if (s.length < 1 || s.length > max) return -1
  let n = 0
  for (let i = 0; i < s.length; i++) {
    const d = hex(s.charCodeAt(i))
    if (d < 0 || d >= base) return -1
    n = n * base + d
  }
  return n
}

const esPuerto = (s: string): boolean => entero(s, 5, 10) >= 0

/** Los 4 octetos de a.b.c.d (1 a 3 dígitos decimales cada uno: '010' es 10), o null. */
function ipv4(s: string): number[] | null {
  const partes = s.split('.')
  if (partes.length !== 4) return null
  const o = partes.map(p => entero(p, 3, 10))
  return o.every(n => n >= 0 && n <= 255) ? o : null
}

/** Grupos de 16 bits separados por ':' (un lado de '::', o la dirección entera). Con `ipv4Final`, el
 *  último puede ser una IPv4 con puntos (::ffff:1.2.3.4), que vale por dos grupos. '' = ningún grupo. */
function grupos(s: string, ipv4Final: boolean): number[] | null {
  if (s === '') return []
  const partes = s.split(':')
  const r: number[] = []
  for (let i = 0; i < partes.length; i++) {
    if (ipv4Final && i === partes.length - 1 && partes[i].includes('.')) {
      const o = ipv4(partes[i])
      if (!o) return null
      r.push(o[0] * 256 + o[1], o[2] * 256 + o[3])
    } else {
      const g = entero(partes[i], 4, 16)
      if (g < 0) return null
      r.push(g)
    }
  }
  return r
}

/** Los 8 grupos de una IPv6 (sin corchetes ni zona), o null. '::' abrevia uno o más grupos en cero y
 *  aparece a lo sumo una vez. */
function ipv6(s: string): number[] | null {
  const lados = s.split('::')
  if (lados.length > 2) return null
  if (lados.length === 1) {
    const g = grupos(s, true)
    return g && g.length === 8 ? g : null
  }
  const cabeza = grupos(lados[0], false), cola = grupos(lados[1], true)
  if (!cabeza || !cola || cabeza.length + cola.length > 7) return null
  return [...cabeza, ...new Array<number>(8 - cabeza.length - cola.length).fill(0), ...cola]
}
