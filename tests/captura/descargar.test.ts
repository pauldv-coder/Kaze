import { afterEach, describe, expect, it, vi } from 'vitest'
import { bajar, copiarTexto } from '@/app/(app)/procesos/[id]/_components/descargar'

/* Vitest corre en `node` (sin DOM): se simulan solo las piezas que toca cada función. */
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function documentoFalso() {
  const a = { href: '', download: '', rel: '', click: vi.fn(), remove: vi.fn() }
  const body = { appendChild: vi.fn() }
  vi.stubGlobal('document', { createElement: vi.fn(() => a), body })
  return { a, body }
}

describe('bajar', () => {
  it('descarga con el nombre dado y revoca la URL a los 30 s', () => {
    vi.useFakeTimers()
    const { a, body } = documentoFalso()
    const crear = vi.fn(() => 'blob:x')
    const revocar = vi.fn()
    vi.stubGlobal('URL', { createObjectURL: crear, revokeObjectURL: revocar })
    const r = bajar('proceso.json', new Blob(['{}']))
    expect(r).toEqual({ ok: true, nombre: 'proceso.json' })
    expect(a.download).toBe('proceso.json')
    expect(a.href).toBe('blob:x')
    expect(a.rel).toBe('noopener')
    expect(body.appendChild).toHaveBeenCalledWith(a)
    expect(a.click).toHaveBeenCalledOnce()
    expect(a.remove).toHaveBeenCalledOnce()
    expect(revocar).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30000)
    expect(revocar).toHaveBeenCalledWith('blob:x')
  })

  it('si algo lanza, devuelve { ok: false } con el mensaje y no lanza', () => {
    documentoFalso()
    vi.stubGlobal('URL', {
      createObjectURL: () => {
        throw new Error('sin memoria')
      },
      revokeObjectURL: vi.fn(),
    })
    expect(bajar('x.txt', new Blob(['x']))).toEqual({
      ok: false,
      msg: 'No se pudo descargar. Vuelve a intentarlo.',
    })
  })

  it('si el clic lanza, también falla limpio', () => {
    const { a } = documentoFalso()
    a.click.mockImplementation(() => {
      throw new Error('bloqueado')
    })
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:y', revokeObjectURL: vi.fn() })
    const r = bajar('x.txt', new Blob(['x']))
    expect(r.ok).toBe(false)
  })
})

describe('copiarTexto', () => {
  it('usa el portapapeles del navegador', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    expect(await copiarTexto('hola')).toBe(true)
    expect(writeText).toHaveBeenCalledWith('hola')
  })

  it('si el portapapeles rechaza, cae a la selección con execCommand', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: async () => {
          throw new Error('denegado')
        },
      },
    })
    const t = {
      value: '',
      setAttribute: vi.fn(),
      style: { cssText: '' },
      select: vi.fn(),
      remove: vi.fn(),
    }
    vi.stubGlobal('document', {
      createElement: () => t,
      body: { appendChild: vi.fn() },
      execCommand: vi.fn(() => true),
    })
    expect(await copiarTexto('hola')).toBe(true)
    expect(t.value).toBe('hola')
    expect(t.remove).toHaveBeenCalled()
  })

  it('si execCommand no copia, devuelve false y quita el textarea', async () => {
    vi.stubGlobal('navigator', {})
    const t = { value: '', setAttribute: vi.fn(), style: { cssText: '' }, select: vi.fn(), remove: vi.fn() }
    vi.stubGlobal('document', { createElement: () => t, body: { appendChild: vi.fn() }, execCommand: vi.fn(() => false) })
    expect(await copiarTexto('hola')).toBe(false)
    expect(t.remove).toHaveBeenCalled()
  })

  it('si nada funciona, devuelve false', async () => {
    vi.stubGlobal('navigator', {})
    vi.stubGlobal('document', {
      createElement: () => {
        throw new Error('no dom')
      },
    })
    expect(await copiarTexto('hola')).toBe(false)
  })
})
