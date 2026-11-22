/* Los únicos textos que enseña /cuenta/contrasena. La acción manda un CÓDIGO en `?error=` y la página lo
   traduce aquí: nada que llegue por la URL se pinta tal cual (si no, cualquiera podría mandar un enlace con
   el texto que quisiera dentro de la pantalla de Kaze), y el mensaje de GoTrue va solo al log.
   Archivo aparte, no en actions.ts: un módulo 'use server' solo puede exportar funciones async. */

export const MENSAJES = {
  corta: 'Mínimo 8 caracteres',
  distintas: 'Las contraseñas no coinciden',
  debil: 'La contraseña es demasiado débil. Prueba con una más larga.',
  limite: 'Demasiados intentos. Espera unos minutos y vuelve a intentarlo.',
  fallo: 'No se pudo cambiar la contraseña. Prueba con otra.',
} as const

export type CodigoError = keyof typeof MENSAJES

/** El código de la página para un error de `auth.updateUser`, por `error.code` (nunca por el mensaje).
 *  `sesion`: la sesión ya no vale; no es un mensaje, la acción redirige a /login.
 *  `same_password` cae en el genérico a propósito: distinguirlo diría cuál es la contraseña actual. */
export function codigoDeErrorAuth(error: { code?: string }): CodigoError | 'sesion' {
  switch (error.code) {
    case 'weak_password': return 'debil'
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit': return 'limite'
    case 'session_not_found':
    case 'session_expired': return 'sesion'
    default: return 'fallo'
  }
}

/** El texto de un código de la lista, o null para cualquier otra cosa (incluido lo heredado de Object). */
export function mensajeDe(codigo: string | undefined): string | null {
  return codigo !== undefined && Object.hasOwn(MENSAJES, codigo) ? MENSAJES[codigo as CodigoError] : null
}
