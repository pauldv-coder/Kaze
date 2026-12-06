/* Qué hace la página de /aprobar/[token] con cada resultado de sus acciones (Task 7.6), y sus textos. Lógica
   pura, sin React ni Next: la usan los componentes de cliente y la prueba tests/data/aprobar-pagina.test.ts.
   Solo `import type` de la capa: el valor arrastraría node:crypto al navegador. Cada tabla cubre todos los
   códigos de la capa (`satisfies Record<…>`): uno nuevo no compila hasta que se decida qué hace aquí. */
import type { ErrorIdentificar, ResultadoRespuesta } from '@/lib/data/aprobacion-publica'

/** `foco`: tras recargar, el foco va a la primera opción de «Tu respuesta» (solo con un código válido: con
 *  `enlace` o `cerrada` la página recargada es un mensaje de estado, y el pedido de foco quedaría colgado). */
export type TrasIdentificar = { tipo: 'refrescar'; foco: boolean } | { tipo: 'error'; texto: string }

/** Lo que dice el campo del código. `enlace` y `cerrada` no tienen texto: la página, al recargarse, muestra
 *  el mensaje de estado que corresponda. */
const TRAS_IDENTIFICAR = {
  enlace: { tipo: 'refrescar', foco: false },
  cerrada: { tipo: 'refrescar', foco: false },
  codigo: { tipo: 'error', texto: 'Ese código no corresponde a esta solicitud.' },
  intentos: { tipo: 'error', texto: 'Demasiados intentos; vuelve a intentarlo en unos minutos.' },
  ocupado: { tipo: 'error', texto: 'No se pudo comprobar el código ahora mismo; inténtalo de nuevo en unos segundos.' },
  invalido: { tipo: 'error', texto: 'No se pudo comprobar el código. Inténtalo de nuevo.' },
} as const satisfies Record<ErrorIdentificar, TrasIdentificar>

/** Tras identificarAction: con un código válido (ya puso la cookie) se recarga la página, que se abre. */
export function trasIdentificar(r: { ok: true } | { ok: false; error: ErrorIdentificar }): TrasIdentificar {
  return r.ok ? { tipo: 'refrescar', foco: true } : TRAS_IDENTIFICAR[r.error]
}

/** `sesion`: un aviso con un botón que recarga la página (`boton`); hasta pulsarlo, el comentario sigue ahí. */
export type TrasResponder =
  | { tipo: 'resumen' } | { tipo: 'refrescar' } | { tipo: 'sesion'; texto: string; boton: string } | { tipo: 'error'; texto: string }

const TRAS_RESPONDER = {
  // La cookie venció (dura 8 h): no se recarga ni se borra el comentario, para que lo pueda copiar.
  sesion: { tipo: 'sesion', texto: 'Tu acceso venció. Copia tu comentario si lo necesitas y vuelve a escribir tu código.', boton: 'Escribir mi código' },
  // Fix round 1: en este navegador se escribió otro código (otra pestaña) y la cookie ya es de otra persona. No se
  // registró nada; al recargar, la página dice quién responde de verdad.
  otro_codigo: {
    tipo: 'sesion', boton: 'Volver a cargar',
    texto: 'En este navegador se escribió otro código (quizá en otra pestaña), así que tu respuesta no se envió. Copia tu comentario si lo necesitas y vuelve a cargar la página.',
  },
  // La página, al recargarse, muestra el estado que corresponda (enlace retirado, ronda cerrada, ya
  // respondiste, etapa no abierta).
  enlace: { tipo: 'refrescar' },
  cerrada: { tipo: 'refrescar' },
  ya_respondio: { tipo: 'refrescar' },
  etapa: { tipo: 'refrescar' },
  comentario: { tipo: 'error', texto: 'Escribe qué hay que cambiar.' },
  comentario_largo: { tipo: 'error', texto: 'Máximo 4.000 caracteres.' },
  ocupado: { tipo: 'error', texto: 'No se pudo enviar tu respuesta ahora mismo; inténtalo de nuevo en unos segundos.' },
  invalido: { tipo: 'error', texto: 'No se pudo enviar tu respuesta. Inténtalo de nuevo.' },
} as const satisfies Record<Exclude<ResultadoRespuesta, 'ok'>, TrasResponder>

/** Tras responderAction. Con `ok` se muestra lo enviado y NO se recarga: si esa respuesta cerró la ronda
 *  (pidió cambios, o era la última aprobación), la página recargada cambiaría el resumen por el mensaje de
 *  estado. Al volver a la página se ve «Ya respondiste» o el estado. */
export function trasResponder(r: { ok: true } | { ok: false; error: Exclude<ResultadoRespuesta, 'ok'> }): TrasResponder {
  return r.ok ? { tipo: 'resumen' } : TRAS_RESPONDER[r.error]
}
