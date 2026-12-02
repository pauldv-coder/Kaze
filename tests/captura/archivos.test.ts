import { describe, expect, it } from 'vitest'
import { avisoTamano, codigoDeStorage, errorDeDescarga, errorDeSubida, MAX_ARCHIVO, TIPOS_PERMITIDOS, tipoDeSubida } from '@/lib/captura/archivos'
import * as datos from '@/lib/data/procesos-archivos'

/* Task 6.2: lo que la ficha y las acciones comparten sobre los adjuntos (lib/captura/archivos.ts). La lista de
   tipos y `tipoDeSubida` se prueban contra la migración y el bucket en tests/data/procesos-archivos.test.ts. */

describe('archivos de formatos', () => {
  it('lib/data/procesos-archivos.ts re-exporta lo mismo (una sola fuente)', () => {
    expect(datos.MAX_ARCHIVO).toBe(MAX_ARCHIVO)
    expect(datos.TIPOS_PERMITIDOS).toBe(TIPOS_PERMITIDOS)
    expect(datos.tipoDeSubida).toBe(tipoDeSubida)
    expect(MAX_ARCHIVO).toBe(25 * 1024 * 1024)
  })

  it('avisoTamano es el copy del prototipo (actividades.jsx:469)', () => {
    expect(avisoTamano('grande.pdf', 26 * 1024 * 1024)).toBe('«grande.pdf» pesa 26,0 MB: el límite es 25 MB.')
    expect(avisoTamano('justo.pdf', MAX_ARCHIVO + 1)).toBe('«justo.pdf» pesa 25,0 MB: el límite es 25 MB.')
  })

  it('codigoDeStorage lee el statusCode del cuerpo y, si no, el HTTP', () => {
    expect(codigoDeStorage(400, { statusCode: '413', error: 'Payload too large' })).toBe(413)
    expect(codigoDeStorage(400, { statusCode: '415' })).toBe(415)
    expect(codigoDeStorage(400, { statusCode: 404 })).toBe(404)
    expect(codigoDeStorage(409, null)).toBe(409)
    expect(codigoDeStorage(500, 'texto')).toBe(500)
    expect(codigoDeStorage(400, { statusCode: 'x' })).toBe(400)
    expect(codigoDeStorage(400, { statusCode: '200' })).toBe(400)
    expect(codigoDeStorage(400, [])).toBe(400)
  })

  it('errorDeSubida: 413 el límite, 415 el tipo, lo demás que lo intente otra vez', () => {
    expect(errorDeSubida(413, 'grande.pdf', 30 * 1024 * 1024)).toBe('«grande.pdf» pesa 30,0 MB: el límite es 25 MB.')
    expect(errorDeSubida(415, 'raro.bin', 10)).toBe('No se pudo subir «raro.bin»: ese tipo de archivo no se admite.')
    for (const c of [409, 500, 400, null]) expect(errorDeSubida(c, 'a.pdf', 10)).toBe('No se pudo subir «a.pdf». Vuelve a intentarlo.')
  })

  it('errorDeDescarga: 404 dice que ya no está; lo demás, el genérico de `descargar` del prototipo', () => {
    expect(errorDeDescarga(404, 'formato.xlsx')).toBe('El archivo «formato.xlsx» ya no está guardado.')
    for (const c of [400, 500, null]) expect(errorDeDescarga(c, 'formato.xlsx')).toBe('No se pudo descargar. Vuelve a intentarlo.')
  })
})
