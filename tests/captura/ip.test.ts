import { describe, it, expect } from 'vitest'
import { ipDelCliente } from '@/lib/aprobar/ip'

/** Cabeceras como las de `headers()` de Next: get devuelve null si no está (sin distinguir mayúsculas). */
const cab = (h: Record<string, string>) => ({
  get: (n: string) => {
    const k = Object.keys(h).find(x => x.toLowerCase() === n.toLowerCase())
    return k === undefined ? null : h[k]
  },
})
const VERCEL = { vercel: true }
const LOCAL = { vercel: false }

describe('ipDelCliente: de qué cabecera sale', () => {
  it('en Vercel: x-vercel-forwarded-for, nunca x-forwarded-for (un proxy delante de Vercel puede reescribirla)', () => {
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': '203.0.113.7', 'x-forwarded-for': '1.1.1.1', 'x-real-ip': '198.51.100.2' }), VERCEL)).toBe('203.0.113.7')
    expect(ipDelCliente(cab({ 'x-forwarded-for': '1.1.1.1, 203.0.113.7' }), VERCEL)).toBe('desconocida')
  })
  it('en Vercel sin x-vercel-forwarded-for (o vacía): x-real-ip, su último valor', () => {
    expect(ipDelCliente(cab({ 'x-real-ip': '198.51.100.2' }), VERCEL)).toBe('198.51.100.2')
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': '  ', 'x-real-ip': '10.0.0.1, 198.51.100.2' }), VERCEL)).toBe('198.51.100.2')
    // Una lista que termina en coma tiene su último valor vacío: cuenta como ausente.
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': '203.0.113.7, ', 'x-real-ip': '198.51.100.2' }), VERCEL)).toBe('198.51.100.2')
  })
  it('en Vercel sin ninguna → desconocida', () => {
    expect(ipDelCliente(cab({}), VERCEL)).toBe('desconocida')
  })
  it('de una lista, el ÚLTIMO valor: el de la izquierda lo puede escribir el cliente; el de la derecha lo añadió el proxy más cercano', () => {
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': ' 1.1.1.1 , 203.0.113.7 ' }), VERCEL)).toBe('203.0.113.7')
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': '6.6.6.6, 7.7.7.7, 203.0.113.7' }), VERCEL)).toBe('203.0.113.7')
  })
  it('Headers une las cabeceras repetidas con ", ": también cuenta la última', () => {
    const h = new Headers([['x-vercel-forwarded-for', '1.1.1.1'], ['x-vercel-forwarded-for', '203.0.113.7']])
    expect(h.get('x-vercel-forwarded-for')).toBe('1.1.1.1, 203.0.113.7')
    expect(ipDelCliente(h, VERCEL)).toBe('203.0.113.7')
    expect(ipDelCliente(new Headers([['x-real-ip', '1.1.1.1'], ['x-real-ip', '198.51.100.2']]), VERCEL)).toBe('198.51.100.2')
    expect(ipDelCliente(new Headers([['x-forwarded-for', '1.1.1.1'], ['x-forwarded-for', '5.6.7.8']]), LOCAL)).toBe('5.6.7.8')
  })
  it('fuera de Vercel: último valor de x-forwarded-for, luego x-real-ip, luego local', () => {
    expect(ipDelCliente(cab({ 'x-forwarded-for': '10.0.0.1, 1.2.3.4', 'x-real-ip': '5.6.7.8' }), LOCAL)).toBe('1.2.3.4')
    expect(ipDelCliente(cab({ 'x-real-ip': '5.6.7.8' }), LOCAL)).toBe('5.6.7.8')
    expect(ipDelCliente(cab({ 'x-forwarded-for': '', 'x-real-ip': '5.6.7.8' }), LOCAL)).toBe('5.6.7.8')
    expect(ipDelCliente(cab({}), LOCAL)).toBe('local')
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': '203.0.113.7' }), LOCAL)).toBe('local')
  })
  it('cede el paso solo si la cabecera falta o está vacía: con algo que no es una IP → desconocida, no la siguiente', () => {
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': 'basura', 'x-real-ip': '198.51.100.2' }), VERCEL)).toBe('desconocida')
    expect(ipDelCliente(cab({ 'x-forwarded-for': 'basura', 'x-real-ip': '5.6.7.8' }), LOCAL)).toBe('desconocida')
  })
  it('solo cuenta el último valor: lo que precede a la última coma no se mira', () => {
    expect(ipDelCliente(cab({ 'x-vercel-forwarded-for': 'x'.repeat(100_000) + ',203.0.113.7' }), VERCEL)).toBe('203.0.113.7')
  })
})

describe('ipDelCliente: normalización', () => {
  const v = (ip: string) => ipDelCliente(cab({ 'x-vercel-forwarded-for': ip }), VERCEL)
  it('IPv4 tal cual, sin ceros a la izquierda ni puerto', () => {
    expect(v('203.0.113.7')).toBe('203.0.113.7')
    expect(v('010.001.000.007')).toBe('10.1.0.7')
    expect(v('203.0.113.7:51234')).toBe('203.0.113.7')
  })
  it('IPv4 mapeada en IPv6 → IPv4', () => {
    expect(v('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(v('::FFFF:203.0.113.7')).toBe('203.0.113.7')
    expect(v('::ffff:cb00:7107')).toBe('203.0.113.7')
    expect(v('[::ffff:203.0.113.7]:443')).toBe('203.0.113.7')
  })
  it('IPv6 → su /64, expandido y en minúsculas: toda la parte baja cuenta como una sola IP', () => {
    expect(v('2001:DB8:85A3::8A2E:370:7334')).toBe('2001:0db8:85a3:0000::/64')
    expect(v('2001:db8:85a3:0:ffff:ffff:ffff:1')).toBe('2001:0db8:85a3:0000::/64')
    expect(v('2001:0db8:85a3:0000:0000:8a2e:0370:7334')).toBe('2001:0db8:85a3:0000::/64')
    expect(v('2001:db8::')).toBe('2001:0db8:0000:0000::/64')
    expect(v('::1')).toBe('0000:0000:0000:0000::/64')
    expect(v('[2001:db8:1:2::5]:8080')).toBe('2001:0db8:0001:0002::/64')
    expect(v('fe80::1%eth0')).toBe('fe80:0000:0000:0000::/64')
    expect(v('64:ff9b::203.0.113.7')).toBe('0064:ff9b:0000:0000::/64')
  })
  it('IPv6 en sus formas límite: todo ceros, sin abreviar, «::» por un solo grupo; ::ffff:0:a.b.c.d no es la mapeada', () => {
    expect(v('::')).toBe('0000:0000:0000:0000::/64')
    expect(v('1:2:3:4:5:6:7:8')).toBe('0001:0002:0003:0004::/64')
    expect(v('1:2:3:4:5:6::8')).toBe('0001:0002:0003:0004::/64')
    expect(v('::ffff:0:203.0.113.7')).toBe('0000:0000:0000:0000::/64')
  })
  it('vacío o algo que no es una IP → desconocida', () => {
    for (const x of ['', '   ', 'unknown', 'local', '1.2.3', '1.2.3.256', '1.2.3.4.5', '2001:db8::1::2', '12345::1', ':1:2::', '2001:db8:1:2:3:4:5:6:7', 'gggg::1', '<script>'])
      expect(v(x), JSON.stringify(x)).toBe('desconocida')
  })
  it('puertos, corchetes y zonas donde no van → desconocida', () => {
    for (const x of [
      '203.0.113.7:', '203.0.113.7:abc', '203.0.113.7:123456', '0001.2.3.4', '203.0.113.7%eth0',
      '[2001:db8::1', '[2001:db8::1]x', '[2001:db8::1]:', '[203.0.113.7]', '[203.0.113.7]:80',
      '::ffff:203.0.113.256', '::ffff:203.0.113.7:80', '1:2:3:4:5:6:7::8', ':::', '1'.repeat(200),
    ]) expect(v(x), JSON.stringify(x)).toBe('desconocida')
  })
})
