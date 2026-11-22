import { describe, it, expect } from 'vitest'
import { MENSAJES, codigoDeErrorAuth, mensajeDe } from '@/app/(app)/cuenta/contrasena/mensajes'

/* Task 4.6b (revisión adversarial) · La pantalla de contraseña no enseña textos que lleguen de fuera.
   Antes, updatePassword ponía `error.message` de GoTrue en la URL (?error=New password should be different
   from the old password.): en inglés, contra «nunca muestres el mensaje de la base de datos», y un oráculo
   de la contraseña actual. Y la página pintaba cualquier `?error=`: suplantación de contenido. */

describe('codigoDeErrorAuth', () => {
  it('traduce los códigos de GoTrue que se pueden dar al cambiar la contraseña', () => {
    expect(codigoDeErrorAuth({ code: 'weak_password' })).toBe('debil')
    expect(codigoDeErrorAuth({ code: 'over_request_rate_limit' })).toBe('limite')
    expect(codigoDeErrorAuth({ code: 'over_email_send_rate_limit' })).toBe('limite')
    expect(codigoDeErrorAuth({ code: 'session_not_found' })).toBe('sesion')
    expect(codigoDeErrorAuth({ code: 'session_expired' })).toBe('sesion')
  })

  it('«es la misma contraseña» NO se distingue: sería un oráculo de la contraseña actual', () => {
    expect(codigoDeErrorAuth({ code: 'same_password' })).toBe('fallo')
  })

  it('lo que no conoce, o sin código, cae en el genérico', () => {
    expect(codigoDeErrorAuth({ code: 'reauthentication_needed' })).toBe('fallo')
    expect(codigoDeErrorAuth({ code: 'lo_que_sea' })).toBe('fallo')
    expect(codigoDeErrorAuth({})).toBe('fallo')
    expect(codigoDeErrorAuth({ code: undefined })).toBe('fallo')
  })
})

describe('mensajeDe: solo una lista cerrada', () => {
  it('cada código de la página tiene su texto en español', () => {
    for (const c of ['corta', 'distintas', 'debil', 'limite', 'fallo'] as const) {
      expect(mensajeDe(c), c).toBe(MENSAJES[c])
      expect(MENSAJES[c], c).not.toMatch(/password|session|should|error/i)
    }
    expect(mensajeDe('corta')).toBe('Mínimo 8 caracteres')
    expect(mensajeDe('distintas')).toBe('Las contraseñas no coinciden')
  })

  it('un texto cualquiera de la URL no se pinta', () => {
    expect(mensajeDe('Tu cuenta fue bloqueada: llama al 555-0100')).toBeNull()
    expect(mensajeDe('New password should be different from the old password.')).toBeNull()
    expect(mensajeDe('sesion')).toBeNull()                     // no es de la página: la acción manda a /login
    expect(mensajeDe('')).toBeNull()
    expect(mensajeDe(undefined)).toBeNull()
    // Ni lo que hereda cualquier objeto.
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) expect(mensajeDe(k), k).toBeNull()
  })
})
