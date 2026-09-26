// La forma del argumento de `zip` en el test del plan (docs/superpowers/plans/2026-09-24-kaze-captura-procesos.md,
// Task 1.10) ya coincide con la del prototipo (`{ nombre, texto?, datos? }`, util.js:13): el test
// del plan solo usa `datos` (opcional en la firma), así que no hace falta ajustar su forma.
import { describe, it, expect } from 'vitest'
import { zip, crc32, nombreArchivo } from '@/lib/captura/zip'
import type { ArchivoZip } from '@/lib/captura/zip'

interface EntradaCentral { nombre: string; crc: number; comprimido: number; offset: number }

/** Recorre a mano el directorio central de un .zip «stored»: Node no trae un lector de zips en
 *  el core y la tarea pide no agregar dependencias nuevas. */
function leerDirectorioCentral(b: Uint8Array): EntradaCentral[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const finEocd = b.length - 22
  expect(dv.getUint32(finEocd, true)).toBe(0x06054b50)
  const total = dv.getUint16(finEocd + 10, true)
  let off = dv.getUint32(finEocd + 16, true)
  const dec = new TextDecoder()
  const entradas: EntradaCentral[] = []
  for (let i = 0; i < total; i++) {
    expect(dv.getUint32(off, true)).toBe(0x02014b50)
    const crc = dv.getUint32(off + 16, true)
    const comprimido = dv.getUint32(off + 20, true)
    const nLen = dv.getUint16(off + 28, true)
    const eLen = dv.getUint16(off + 30, true)
    const cLen = dv.getUint16(off + 32, true)
    const offsetLocal = dv.getUint32(off + 42, true)
    const nombre = dec.decode(b.slice(off + 46, off + 46 + nLen))
    entradas.push({ nombre, crc, comprimido, offset: offsetLocal })
    off += 46 + nLen + eLen + cLen
  }
  return entradas
}

describe('zip', () => {
  it('arma un zip con las entradas y el directorio central', async () => {
    const blob = zip([{ nombre: 'a.txt', datos: new TextEncoder().encode('hola') }, { nombre: 'Anexos/b.txt', datos: new Uint8Array([1, 2]) }])
    const b = new Uint8Array(await blob.arrayBuffer())
    expect([...b.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
    const fin = b.length - 22
    expect([...b.slice(fin, fin + 4)]).toEqual([0x50, 0x4b, 0x05, 0x06])
    expect(b[fin + 10] | (b[fin + 11] << 8)).toBe(2)
    expect(new TextDecoder().decode(b)).toContain('Anexos/b.txt')
  })

  it('el directorio central describe cada entrada: nombre, CRC-32 y offset de su cabecera local', async () => {
    const archivos: ArchivoZip[] = [
      { nombre: 'a.txt', datos: new TextEncoder().encode('hola') },
      { nombre: 'Anexos/b.txt', datos: new Uint8Array([1, 2]) },
    ]
    const b = new Uint8Array(await zip(archivos).arrayBuffer())
    const entradas = leerDirectorioCentral(b)
    expect(entradas.map(e => e.nombre)).toEqual(['a.txt', 'Anexos/b.txt'])
    expect(entradas[0].crc).toBe(crc32(archivos[0].datos as Uint8Array))
    expect(entradas[1].crc).toBe(crc32(archivos[1].datos as Uint8Array))
    expect(entradas[0].comprimido).toBe(4)
    expect(entradas[1].comprimido).toBe(2)
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    // Cada cabecera local empieza exactamente donde su registro central dice que empieza.
    for (const e of entradas) expect(dv.getUint32(e.offset, true)).toBe(0x04034b50)
  })

  it('CRC-32 de un vector conocido', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('codifica el nombre en UTF-8 y marca el flag de UTF-8 (bit 11) en la cabecera local', async () => {
    const nombre = 'Conciliación.txt'
    const b = new Uint8Array(await zip([{ nombre, datos: new Uint8Array([1]) }]).arrayBuffer())
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const flag = dv.getUint16(6, true)
    expect(flag & 0x0800).toBe(0x0800)
    const nLen = dv.getUint16(26, true)
    expect(nLen).toBe(new TextEncoder().encode(nombre).length)
    expect(new TextDecoder().decode(b.slice(30, 30 + nLen))).toBe(nombre)
  })

  it('zip vacío: solo el registro EOCD, con 0 entradas', async () => {
    const b = new Uint8Array(await zip([]).arrayBuffer())
    expect(b.length).toBe(22)
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    expect(dv.getUint32(0, true)).toBe(0x06054b50)
    expect(dv.getUint16(8, true)).toBe(0)
    expect(dv.getUint16(10, true)).toBe(0)
    expect(dv.getUint32(12, true)).toBe(0)
    expect(dv.getUint32(16, true)).toBe(0)
  })

  it('un archivo de ~5 MB no tarda más de 1 s', () => {
    const nombre = 'grande.bin'
    const datos = new Uint8Array(5 * 1024 * 1024).fill(0x41)
    const inicio = Date.now()
    const blob = zip([{ nombre, datos }])
    expect(Date.now() - inicio).toBeLessThan(1000)
    expect(blob.size).toBe(30 + nombre.length + datos.length + 46 + nombre.length + 22)
  })
})

describe('nombreArchivo', () => {
  it('quita tildes y caracteres raros', () => {
    expect(nombreArchivo('Conciliación bancaria / mensual')).toMatch(/^[A-Za-z0-9 _.-]+$/)
    expect(nombreArchivo('Conciliación bancaria / mensual')).toBe('conciliacion-bancaria-mensual')
  })

  it('quita la ñ y otros diacríticos', () => {
    expect(nombreArchivo('Diseño Ñoño')).toBe('diseno-nono')
  })

  it('colapsa barras y no deja rutas', () => {
    expect(nombreArchivo('../../etc/passwd')).toBe('etc-passwd')
  })

  it('cadena vacía: el valor por defecto del prototipo', () => {
    expect(nombreArchivo('')).toBe('proceso')
  })

  it('el resultado es siempre ASCII', () => {
    expect(nombreArchivo('日本語 café münchen')).toMatch(/^[\x00-\x7f]+$/)
    expect(nombreArchivo('¡Órdenes % de pago!')).toMatch(/^[\x00-\x7f]+$/)
  })
})
