/* Hash de códigos y de IPs para /aprobar/[token] (§6.5). `codigo_hash` es la clave de búsqueda
   normalizada (mayúsculas, sin separadores) de PREFIJO-NN-VERIF: el código en sí SÍ se guarda en
   claro en `aprobacion_personas.codigo`, para que el analista pueda reenviar el correo de
   invitación. Lo que nunca se guarda en claro es la IP de quien intenta acceder — de ahí
   `hashIp`, que además usa una subclave derivada del secreto (ver lib/aprobar/firma.ts) en vez
   del secreto crudo, por separación de dominio con la firma de la cookie de acceso. */
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { normalizarCodigo } from '@/lib/captura/aprobacion'
import { subclave } from './firma'

export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/
export const nuevoToken = () => randomBytes(24).toString('base64url')          // 192 bits (§6.5 pide ≥128)
export const hashCodigo = (codigo: string) => createHash('sha256').update(normalizarCodigo(codigo)).digest('hex')
export const hashIp = (ip: string, sal: string) => createHmac('sha256', subclave(sal, 'ip')).update(ip).digest('hex')
