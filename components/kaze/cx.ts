/** Une clases CSS descartando los valores falsos (módulo interno: no se reexporta). */
export const cx = (...a: Array<string | false | null | undefined>): string => a.filter(Boolean).join(' ')
