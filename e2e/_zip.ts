import { inflateRawSync } from 'node:zlib'

/* Lectura mínima de un .zip para los e2e del documento (Task 6.3), sin dependencias: el directorio central
   (registro final EOCD → entradas) y, por entrada, sus bytes («stored» tal cual; «deflate» con
   `inflateRawSync`). Sirve para el .zip de anexos (sin comprimir) y para el .docx (deflate). */

export interface EntradaZip { nombre: string; metodo: number; comprimido: number; tamano: number; desplazamiento: number }

/** Las entradas del directorio central, en su orden. Lanza si no es un .zip. */
export function entradasZip(b: Buffer): EntradaZip[] {
  let fin = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (b.readUInt32LE(i) === 0x06054b50) { fin = i; break }
  }
  if (fin < 0) throw new Error('No es un .zip: no tiene registro final')
  const n = b.readUInt16LE(fin + 10)
  let p = b.readUInt32LE(fin + 16)
  const out: EntradaZip[] = []
  for (let i = 0; i < n; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw new Error('Directorio central dañado')
    const metodo = b.readUInt16LE(p + 10)
    const comprimido = b.readUInt32LE(p + 20)
    const tamano = b.readUInt32LE(p + 24)
    const largoNombre = b.readUInt16LE(p + 28)
    const extra = b.readUInt16LE(p + 30)
    const comentario = b.readUInt16LE(p + 32)
    const desplazamiento = b.readUInt32LE(p + 42)
    const nombre = b.subarray(p + 46, p + 46 + largoNombre).toString('utf8')
    out.push({ nombre, metodo, comprimido, tamano, desplazamiento })
    p += 46 + largoNombre + extra + comentario
  }
  return out
}

/** Los bytes de la entrada `nombre`, o null si no está. */
export function leerEntradaZip(b: Buffer, nombre: string): Buffer | null {
  const e = entradasZip(b).find(x => x.nombre === nombre)
  if (!e) return null
  const h = e.desplazamiento
  if (b.readUInt32LE(h) !== 0x04034b50) throw new Error('Cabecera local dañada: ' + nombre)
  const ini = h + 30 + b.readUInt16LE(h + 26) + b.readUInt16LE(h + 28)
  const datos = b.subarray(ini, ini + e.comprimido)
  if (e.metodo === 0) return Buffer.from(datos)
  if (e.metodo === 8) return inflateRawSync(datos)
  throw new Error('Método de compresión no soportado: ' + e.metodo)
}

/** El texto visible de `word/document.xml` de un .docx: los `<w:t>` de cada párrafo, un párrafo por línea. */
export function textoDocx(docx: Buffer): string {
  const xml = leerEntradaZip(docx, 'word/document.xml')
  if (!xml) throw new Error('El .docx no tiene word/document.xml')
  return parrafosDocx(xml.toString('utf8')).join('\n')
}

const desescapar = (s: string): string =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** Los párrafos de un `document.xml`, cada uno con el texto de sus `<w:t>` unido. */
export function parrafosDocx(xml: string): string[] {
  return xml.split(/<\/w:p>/).map(p => Array.from(p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)).map(m => desescapar(m[1])).join('')).filter(Boolean)
}

/** Los títulos (estilos Heading1–3) de un `document.xml`, con su nivel: «1 Objetivo». */
export function titulosDocx(xml: string): string[] {
  return xml.split(/<\/w:p>/).flatMap(p => {
    const m = /<w:pStyle w:val="(?:Heading|Ttulo|Titulo)(\d)"\/>/i.exec(p)
    if (!m) return []
    const t = Array.from(p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)).map(x => desescapar(x[1])).join('')
    return t ? [m[1] + ' ' + t] : []
  })
}
