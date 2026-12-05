/* Formas que comparten varios módulos de la captura: una sola definición de cada una (fix round 1 de la 7.2–7.4, C-m5;
   antes, copias en lib/captura/envio.ts, lib/captura/seguimiento.ts, el editor y las acciones). Lógica pura: sin
   window ni código de servidor. */

/** Un mensaje con su punto final: el de una acción o de la capa de datos puede venir sin él («Datos inválidos»). */
export const conPunto = (t: string): string => (/[.!?]$/.test(t) ? t : t + '.')

/** La forma de un día, 'AAAA-MM-DD' (la del `<input type="date">` y la de `diaDelNegocio`). Solo la forma: si el día
 *  existe y cae en su ventana lo dicen quien lo usa y la base. */
export const DIA = /^\d{4}-\d{2}-\d{2}$/
