/* .zip sin compresión (método «stored») para entregar anexos que el visor no deja descargar
   sueltos (p. ej. el .bpmn), y nombres de archivo seguros (solo ASCII: también los usa el
   servidor para rutas de Storage, que no aceptan otra cosa).

   Porta tal cual `reference/captura/prototipo/src/util.js`: `CRC`, `crc32`, `zip` (líneas 5-32) y
   `nombreArchivo` (línea 72). Único cambio: `crc32` se exporta (en el prototipo es privado del
   módulo) para poder probarlo contra un vector conocido. No se portan `descargar`, `usar`, los
   prompts de IA ni `almacenLocal`: usan `window`/`document` o capacidades del prototipo que no
   aplican en el servidor ni en los tests (Vitest, entorno `node`).

   `zip` no toca `window`/`document`: usa `TextEncoder`, `DataView`, `Uint32Array` y `Blob`,
   globales tanto en el navegador como en Node 24 (Vitest). */

/** Una entrada del .zip: `datos` si ya son bytes, `texto` si hay que codificarlo (UTF-8). */
export interface ArchivoZip {
  nombre: string
  texto?: string
  datos?: Uint8Array<ArrayBuffer>
}

const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export const crc32 = (b: Uint8Array<ArrayBufferLike>): number => {
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/** Arma un .zip sin comprimir con `archivos`: cabecera local + datos por archivo, seguido del
 *  directorio central y su registro final (EOCD). Misma fecha/hora (formato DOS) y el mismo flag
 *  de nombre en UTF-8 (bit 11, 0x0800) en todas las entradas, igual que el prototipo. */
export function zip(archivos: ArchivoZip[]): Blob {
  const enc = new TextEncoder()
  const partes: Uint8Array<ArrayBuffer>[] = []
  const central: Uint8Array<ArrayBuffer>[] = []
  let off = 0
  const d = new Date()
  const hora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)
  const fecha = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  archivos.forEach(({ nombre, texto, datos }) => {
    const n = enc.encode(nombre)
    const b = datos instanceof Uint8Array ? datos : enc.encode(texto)
    const c = crc32(b)
    const h = new DataView(new ArrayBuffer(30))
    h.setUint32(0, 0x04034b50, true)
    h.setUint16(4, 20, true)
    h.setUint16(6, 0x0800, true)
    h.setUint16(8, 0, true)
    h.setUint16(10, hora, true)
    h.setUint16(12, fecha, true)
    h.setUint32(14, c, true)
    h.setUint32(18, b.length, true)
    h.setUint32(22, b.length, true)
    h.setUint16(26, n.length, true)
    h.setUint16(28, 0, true)
    partes.push(new Uint8Array(h.buffer), n, b)
    const e = new DataView(new ArrayBuffer(46))
    e.setUint32(0, 0x02014b50, true)
    e.setUint16(4, 20, true)
    e.setUint16(6, 20, true)
    e.setUint16(8, 0x0800, true)
    e.setUint16(10, 0, true)
    e.setUint16(12, hora, true)
    e.setUint16(14, fecha, true)
    e.setUint32(16, c, true)
    e.setUint32(20, b.length, true)
    e.setUint32(24, b.length, true)
    e.setUint16(28, n.length, true)
    e.setUint32(42, off, true)
    central.push(new Uint8Array(e.buffer), n)
    off += 30 + n.length + b.length
  })
  const tam = central.reduce((s, x) => s + x.length, 0)
  const fin = new DataView(new ArrayBuffer(22))
  fin.setUint32(0, 0x06054b50, true)
  fin.setUint16(8, archivos.length, true)
  fin.setUint16(10, archivos.length, true)
  fin.setUint32(12, tam, true)
  fin.setUint32(16, off, true)
  return new Blob(partes.concat(central, [new Uint8Array(fin.buffer)]), { type: 'application/zip' })
}

/** Nombre de archivo seguro: quita tildes y diacríticos (NFD + rango de marcas combinantes),
 *  colapsa cualquier tramo de caracteres que no sea `A-Za-z0-9` en un solo guion, sin guion al
 *  inicio/final, en minúsculas, y nunca vacío (`'proceso'` por defecto). También lo usa el
 *  servidor para las rutas de Storage. */
export const nombreArchivo = (s: string): string =>
  String(s || 'proceso').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'proceso'
