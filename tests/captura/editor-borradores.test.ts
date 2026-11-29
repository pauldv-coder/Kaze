import { describe, expect, it } from 'vitest'
import { avisarAlSalir, borradorSigueAlValor, enlaceDeBusqueda } from '@/lib/captura/editor'

/* Task 4.7b · Lo que decide el borrador de un campo (spec §5.2) y el enlace leído en el cliente. */

describe('borradorSigueAlValor (Entrada)', () => {
  const v = (texto: string, foco: boolean, ajeno = 0) => ({ texto, foco, ajeno })
  it('sin foco, el borrador sigue al valor guardado (como antes)', () => {
    expect(borradorSigueAlValor(v('a', false), v('b', false))).toBe(true)
    expect(borradorSigueAlValor(v('a', true), v('a', false))).toBe(true)        // al salir del campo
  })
  it('con el foco, el propio commit (Enter) no le cambia el borrador al usuario', () => {
    expect(borradorSigueAlValor(v('a', true), v('a, b', true))).toBe(false)
    expect(borradorSigueAlValor(v('a', false), v('a', true))).toBe(false)       // al entrar
  })
  it('con el foco, un documento ajeno (conflicto, bloqueo, conciliación) que cambió el campo lo resincroniza', () => {
    expect(borradorSigueAlValor(v('viejo', true, 0), v('de la otra persona', true, 1))).toBe(true)
  })
  it('con el foco, un documento ajeno que NO cambió el campo conserva lo que se está escribiendo', () => {
    expect(borradorSigueAlValor(v('igual', true, 0), v('igual', true, 1))).toBe(false)
  })
})

describe('avisarAlSalir con el borrador de un campo', () => {
  const guardado = { estado: 'guardado', en: null, pendientes: 0 } as const
  it('avisa si un campo tiene texto sin guardar, aunque la cola no tenga nada', () => {
    expect(avisarAlSalir(guardado, false, true)).toBe(true)
  })
  it('también con la versión bloqueada: la ficha se puede editar y ese texto no está en ninguna copia', () => {
    expect(avisarAlSalir({ estado: 'error', en: null, pendientes: 1, motivo: 'bloqueada' }, true, true)).toBe(true)
  })
  it('sin borrador, igual que antes', () => {
    expect(avisarAlSalir(guardado, false, false)).toBe(false)
    expect(avisarAlSalir(guardado, false)).toBe(false)
  })
})

describe('enlaceDeBusqueda (useSearchParams → enlace)', () => {
  it('lee lo mismo que leerEnlace con el searchParams del servidor', () => {
    expect(enlaceDeBusqueda(new URLSearchParams('v=tobe&tab=fases'), true)).toEqual({ v: 'tobe', tab: 'fases', sub: null })
    expect(enlaceDeBusqueda(new URLSearchParams('v=tobe&tab=actividades&sub=tabla'), false)).toEqual({ v: 'asis', tab: 'actividades', sub: 'tabla' })
    expect(enlaceDeBusqueda(new URLSearchParams(''), true)).toEqual({ v: 'asis', tab: 'resumen', sub: null })
  })
  it('un parámetro repetido no vale (en el servidor llega como lista)', () => {
    expect(enlaceDeBusqueda(new URLSearchParams('tab=fases&tab=diagrama'), true).tab).toBe('resumen')
    expect(enlaceDeBusqueda(new URLSearchParams('v=tobe&v=tobe'), true).v).toBe('asis')
  })
})
