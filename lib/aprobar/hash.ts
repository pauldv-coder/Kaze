/* Hash de códigos de acceso y de IPs para /aprobar/[token] (§6.5). Nunca se guarda el código en
   claro ni la IP en claro: solo sus hashes. Ver también lib/aprobar/firma.ts (cookie de acceso). */
import { createHash, randomBytes } from 'node:crypto'
import { normalizarCodigo } from '@/lib/captura/aprobacion'

export const TOKEN_RE = /^[A-Za-z0-9_-]{32}$/
export const nuevoToken = () => randomBytes(24).toString('base64url')          // 192 bits (§6.5 pide ≥128)
export const hashCodigo = (codigo: string) => createHash('sha256').update(normalizarCodigo(codigo)).digest('hex')
export const hashIp = (ip: string, sal: string) => createHash('sha256').update(ip + '|' + sal).digest('hex')
