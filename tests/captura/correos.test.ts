import { describe, it, expect } from 'vitest'
import * as A from '@/lib/captura/aprobacion'
import type { Contacto } from '@/lib/captura/tipos'

/* Task 7.2 · Correos (spec §6.8). El texto de `correoInvitacion` y `correoInformados` ya lo prueba
   tests/captura/aprobacion.test.ts; aquí, lo que arma la pestaña con ellos: el origen del enlace (KAZE_URL o, de
   respaldo, las cabeceras), el enlace de la solicitud y el código y el correo GUARDADOS en la persona de la solicitud
   (no los del documento de ahora), y quiénes son los informados. */

describe('origenKaze: el origen de los enlaces del correo', () => {
  it('KAZE_URL manda, sin barras al final ni blancos', () => {
    expect(A.origenKaze('https://kaze.ventosolutions.ca', 'http', 'otro.host')).toBe('https://kaze.ventosolutions.ca')
    expect(A.origenKaze('https://kaze.ventosolutions.ca/', null, null)).toBe('https://kaze.ventosolutions.ca')
    expect(A.origenKaze('  http://localhost:3100//  ', null, null)).toBe('http://localhost:3100')
  })

  it('sin KAZE_URL (o vacía), x-forwarded-proto + host; de una lista de protocolos, el primero', () => {
    expect(A.origenKaze(undefined, 'https', 'kaze.ventosolutions.ca')).toBe('https://kaze.ventosolutions.ca')
    expect(A.origenKaze('', 'https', 'kaze.ventosolutions.ca')).toBe('https://kaze.ventosolutions.ca')
    expect(A.origenKaze('   ', 'http', 'localhost:3100')).toBe('http://localhost:3100')
    expect(A.origenKaze(undefined, 'https, http', 'x.ejemplo.co')).toBe('https://x.ejemplo.co')
  })

  it('sin protocolo: http en una máquina local, https en las demás', () => {
    expect(A.origenKaze(undefined, null, 'localhost:3100')).toBe('http://localhost:3100')
    expect(A.origenKaze(undefined, '', '127.0.0.1:3000')).toBe('http://127.0.0.1:3000')
    expect(A.origenKaze(undefined, null, '[::1]:3000')).toBe('http://[::1]:3000')
    expect(A.origenKaze(undefined, null, 'kaze.ventosolutions.ca')).toBe('https://kaze.ventosolutions.ca')
    expect(A.origenKaze(undefined, null, 'localhost.ejemplo.co')).toBe('https://localhost.ejemplo.co')
  })

  it('sin nada de dónde sacarlo, vacío (el enlace queda relativo, no inventado)', () => {
    expect(A.origenKaze(undefined, 'https', null)).toBe('')
    expect(A.origenKaze(undefined, null, '  ')).toBe('')
  })
})

describe('correoDePersona: la invitación de una persona de la solicitud', () => {
  const solicitud = { version: 'asis' as const, numero: 2, enlace_token: 'tok_ABC-123' }
  const marta = { etapa: 'vobo' as const, nombre: 'Marta Ríos', correo: 'marta.rios@ejemplo.co', codigo: 'CBM-01-P3GM' }

  it('el enlace es el origen + /aprobar/ + el token de la solicitud; código, versión y número, los de la solicitud', () => {
    const c = A.correoDePersona({ proceso: 'Conciliación bancaria mensual', codigoDoc: 'PR-CON-01', solicitud, persona: marta,
      origen: 'https://kaze.ventosolutions.ca', remitente: 'Carmen Vidal' })
    expect(c).toEqual(A.correoInvitacion({ proceso: 'Conciliación bancaria mensual', codigoDoc: 'PR-CON-01', version: 'asis', numero: 2,
      etapa: 'vobo', persona: { nombre: 'Marta Ríos', correo: 'marta.rios@ejemplo.co', codigo: 'CBM-01-P3GM' },
      enlace: 'https://kaze.ventosolutions.ca/aprobar/tok_ABC-123', remitente: 'Carmen Vidal' }))
    expect(c.cuerpo).toContain('1. Abre este enlace: https://kaze.ventosolutions.ca/aprobar/tok_ABC-123')
    expect(c.cuerpo).toContain('2. Escribe tu código: CBM-01-P3GM')
    expect(c.asunto).toBe('Visto bueno: Conciliación bancaria mensual (As-Is v2)')
  })

  it('la etapa es la de la persona; sin correo guardado, el destinatario va vacío', () => {
    const c = A.correoDePersona({ proceso: 'P', codigoDoc: null, solicitud: { version: 'tobe', numero: 1, enlace_token: 't' },
      persona: { etapa: 'final', nombre: 'Rosa Álvarez', correo: null, codigo: 'CBM-03-R4TN' }, origen: 'http://localhost:3100', remitente: 'C' })
    expect(c.para).toBe('')
    expect(c.asunto).toBe('Aprobación: P (To-Be v1)')
    expect(c.cuerpo).toContain('1. Abre este enlace: http://localhost:3100/aprobar/t')
  })
})

describe('informadosDe', () => {
  const c = (id: string, papel: Contacto['papel'], correo: string): Contacto => ({ id, num: 1, verif: 'AAAA', nombre: id, rol: '', departamento: '', correo, papel })
  it('los contactos con papel «informado» y un correo válido, en su orden', () => {
    const xs = [c('a', 'informado', 'a@ejemplo.co'), c('b', 'aprueba', 'b@ejemplo.co'), c('d', 'informado', 'd@'), c('e', 'informado', ''),
      c('f', 'informado', ' f@ejemplo.co ')]
    expect(A.informadosDe(xs).map(x => x.id)).toEqual(['a', 'f'])
  })
})
