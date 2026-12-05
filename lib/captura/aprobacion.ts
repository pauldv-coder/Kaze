/* Aprobación por enlace y código (§6). En producción ya no hay fotografía HTML adjunta ni
   código de respuesta pegado a mano: quien aprueba abre /aprobar/[token] y se identifica con
   su código PREFIJO-NN-VERIF (el `verif` es fijo por contacto, guardado en el documento).

   Porta tal cual de reference/captura/prototipo/src/aprobacion.js: PAPELES, NOMBRE_PAPEL,
   ETAPAS, prefijoProceso (con la corrección de abajo), normalizarCodigo, correoValido,
   iniciales, correoInformados (firma adaptada, mismo texto), enlacesCorreo, textoCorreo.
   No se portan (dependían de la fotografía o del código de respuesta pegado): hash53,
   codificarRespuesta, leerRespuesta, interpretarRespuesta, nombreFotografia, b64u*,
   nuevaSolicitud, registrarRespuesta, ni el `codigoContacto` viejo (usaba hash53; el nuevo
   usa el `verif` ya guardado en el contacto). */
import type { Contacto, EstadoVersion, ProcesoDoc, Version, VersionId } from './tipos'
import { tieneValor } from './modelo'

export const PAPELES: [string, string][] = [
  ['', 'Sin papel'],
  ['elabora', 'Elabora (R)'],
  ['vobo', 'Da visto bueno (C)'],
  ['aprueba', 'Aprueba (A)'],
  ['informado', 'Informado (I)'],
]
export const NOMBRE_PAPEL: Record<string, string> = { elabora: 'Elabora', vobo: 'Da visto bueno', aprueba: 'Aprueba', informado: 'Informado' }
export const ETAPAS = {
  vobo: { titulo: 'Visto bueno de las áreas', corto: 'Visto bueno', verbo: 'da su visto bueno', si: 'vobo' },
  final: { titulo: 'Aprobación final', corto: 'Aprobación', verbo: 'aprueba', si: 'aprobado' },
} as const

/* ---------- topes (§6.5) ---------- */
/** Largo máximo de un código de identificación (el tope de aprobacion_enviar). */
export const MAX_CODIGO = 40
/** Largo máximo del comentario de una respuesta (el `check` de aprobacion_personas y el tope de
 *  aprobacion_registrar). Cuidado al compararlo: Postgres cuenta CARACTERES, no unidades UTF-16. */
export const MAX_COMENTARIO = 4000
/** Personas por solicitud (`jsonb_array_length(p_personas) not between 1 and 100` en aprobacion_enviar). Vive aquí
 *  y no en lib/data/aprobaciones.ts (que lo reexporta) porque la pestaña Aprobación lo usa en el navegador (Task 7.1)
 *  y aquella arrastra `node:crypto`. */
export const MAX_PERSONAS = 100

/* ---------- códigos ---------- */
const PALABRAS_VACIAS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'a', 'al', 'en', 'para', 'por', 'con', 'un', 'una', 'o', 'u'])
export function prefijoProceso(nombre: string | null | undefined): string {
  const ps = String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ')
    .split(/\s+/).filter(w => w && !PALABRAS_VACIAS.has(w.toLowerCase()))
  if (!ps.length) return 'PRC'
  const r = ps.length === 1 ? ps[0].slice(0, 3) : ps.slice(0, 4).map(w => w[0]).join('')
  // Corrección §5.6 frente al prototipo: un resultado de menos de 2 caracteres no sirve de prefijo.
  return r.length < 2 ? 'PRC' : r
}
export const normalizarCodigo = (t: string | null | undefined): string => String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export const correoValido = (c: string | null | undefined): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(c || '').trim())
export const iniciales = (n: string | null | undefined): string => String(n || '?').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase()

/** Código de un contacto para identificarse al aprobar: prefijo del proceso + su número + su `verif`. */
export const codigoContacto = (prefijo: string, c: Pick<Contacto, 'num' | 'verif'>): string =>
  prefijo + '-' + String(c.num || 0).padStart(2, '0') + '-' + c.verif

/* ---------- estado derivado de las solicitudes (§6.2) ---------- */
export type EstadoSolicitud = 'revision' | 'aprobada' | 'cambios' | 'retirada'
export type Decision = 'pendiente' | 'aprobado' | 'cambios'
export type Etapa = 'vobo' | 'final'
export interface Seleccion { conVobo: boolean; vobo: string[]; final: string[] }

const ESTADO_DE: Record<EstadoSolicitud, EstadoVersion> = { revision: 'revision', cambios: 'cambios', aprobada: 'aprobado', retirada: 'borrador' }
/** §6.2: de las solicitudes del número actual, manda la de ronda más alta. Ninguna → borrador. */
export function estadoVersion(sols: { version: VersionId; numero: number; ronda: number; estado: EstadoSolicitud }[], version: VersionId, numero: number): EstadoVersion {
  const ult = sols.filter(s => s.version === version && s.numero === numero).sort((a, b) => b.ronda - a.ronda)[0]
  return ult ? ESTADO_DE[ult.estado] : 'borrador'
}
/** Cómo va una etapa (`EtapaAprobacion` del DS): en espera, en curso, completa o con cambios pedidos. */
export type EstadoEtapa = 'espera' | 'activa' | 'completa' | 'cambios'
/** Las etapas de una solicitud con sus personas y cómo va cada una: `etapaEnCurso` y `estadoEtapa` del prototipo
 *  (aprobacion.js:60-71) sobre las filas de `aprobacion_personas`. Con visto bueno, dos etapas (visto bueno y
 *  final); sin él, solo la final. La etapa en curso es la primera que no está aprobada entera. */
export function etapasDeSolicitud<P extends { etapa: Etapa; decision: Decision }>(s: { con_vobo: boolean; personas: P[] }): { tipo: Etapa; personas: P[]; estado: EstadoEtapa }[] {
  const tipos: Etapa[] = s.con_vobo ? ['vobo', 'final'] : ['final']
  const etapas = tipos.map(tipo => ({ tipo, personas: s.personas.filter(p => p.etapa === tipo) }))
  const completa = (ps: P[]) => ps.length > 0 && ps.every(p => p.decision === 'aprobado')
  const actual = etapas.findIndex(e => !completa(e.personas))
  return etapas.map((e, i) => ({
    ...e,
    estado: e.personas.some(p => p.decision === 'cambios') ? 'cambios'
      : completa(e.personas) ? 'completa'
      : i === actual ? 'activa' : actual >= 0 && i < actual ? 'completa' : 'espera',
  }))
}
export function etapaAbierta(personas: { etapa: Etapa; decision: Decision }[], etapa: Etapa): boolean {
  return etapa === 'vobo' || personas.filter(p => p.etapa === 'vobo').every(p => p.decision === 'aprobado')
}

/* ---------- selección y reglas de envío ---------- */
/** Prototipo aprobar.jsx:107-115. `anterior` = personas de la última solicitud (reenvío tras cambios), por su número de
 *  contacto. La etapa de visto bueno es la de la solicitud (`conVobo: !!v` del prototipo): si sus contactos ya no
 *  existen (se borraron, o se volvieron a agregar con otro número), queda vacía y bloquea (`vobo_vacio`), en vez de
 *  desaparecer en silencio (fix round 1 de la 7.2–7.4, I1). Lo mismo la final, con `sin_final`. */
export function seleccionInicial(contactos: Contacto[], anterior: { etapa: Etapa; contacto_num: number }[] | null): Seleccion {
  if (anterior && anterior.length) {
    const ids = (e: Etapa) => anterior.filter(p => p.etapa === e).map(p => contactos.find(c => c.num === p.contacto_num)?.id).filter((x): x is string => !!x)
    return { conVobo: anterior.some(p => p.etapa === 'vobo'), vobo: ids('vobo'), final: ids('final') }
  }
  const vobo = contactos.filter(c => c.papel === 'vobo').map(c => c.id)
  return { conVobo: vobo.length > 0, vobo, final: contactos.filter(c => c.papel === 'aprueba').map(c => c.id) }
}
export type Bloqueo = 'sin_actividades' | 'sin_final' | 'vobo_vacio' | 'repetidos' | 'errores_diagrama'
export interface ReglasEnvio { bloqueos: Bloqueo[]; sinCorreo: string[] }
/** Las reglas de aprobar.jsx:117-121 menos el remitente (ahora es el usuario de la sesión). */
export function reglasEnvio(doc: Pick<ProcesoDoc, 'participantes'>, m: Pick<Version, 'actividades'>, sel: Seleccion, erroresDiagrama: number): ReglasEnvio {
  const bloqueos: Bloqueo[] = []
  if (!Object.keys(m.actividades).length) bloqueos.push('sin_actividades')
  if (!sel.final.length) bloqueos.push('sin_final')
  if (sel.conVobo && !sel.vobo.length) bloqueos.push('vobo_vacio')
  if (sel.conVobo && sel.vobo.some(id => sel.final.includes(id))) bloqueos.push('repetidos')
  if (erroresDiagrama > 0) bloqueos.push('errores_diagrama')
  const elegidos = sel.final.concat(sel.conVobo ? sel.vobo : [])
  const sinCorreo = elegidos.filter(id => { const c = doc.participantes.find(x => x.id === id); return c && !correoValido(c.correo) })
  return { bloqueos, sinCorreo }
}
export interface PersonaEnvio {
  etapa: Etapa; orden: number; contacto_num: number; nombre: string; cargo: string
  area: string; correo: string; codigo: string
}
export function personasDeSeleccion(doc: ProcesoDoc, prefijo: string, sel: Seleccion): PersonaEnvio[] {
  const fila = (etapa: Etapa) => (id: string, i: number): PersonaEnvio | null => {
    const c = doc.participantes.find(x => x.id === id); if (!c) return null
    return {
      etapa, orden: i + 1, contacto_num: c.num, nombre: tieneValor(c.nombre) ? c.nombre : 'Sin nombre',
      cargo: c.rol || '', area: c.departamento || '', correo: (c.correo || '').trim(), codigo: codigoContacto(prefijo, c),
    }
  }
  const vobo = sel.conVobo ? sel.vobo.map(fila('vobo')) : []
  return vobo.concat(sel.final.map(fila('final'))).filter((x): x is PersonaEnvio => !!x)
}

/* ---------- correos (§6.8) ---------- */
export const etiquetaVersion = (v: VersionId, numero: number): string => (v === 'tobe' ? 'To-Be' : 'As-Is') + ' v' + numero

export interface Correo { para: string; cco?: string; asunto: string; cuerpo: string }

export function correoInvitacion(a: {
  proceso: string; codigoDoc: string | null; version: VersionId; numero: number; etapa: Etapa
  persona: { nombre: string; correo: string; codigo: string }; enlace: string; remitente: string
}): Correo {
  const et = ETAPAS[a.etapa]
  const ev = etiquetaVersion(a.version, a.numero)
  const ref = '«' + (a.proceso || 'Proceso') + '» (' + [tieneValor(a.codigoDoc) ? a.codigoDoc : null, ev].filter(Boolean).join(' · ') + ')'
  const nombre = String(a.persona.nombre || '').split(/\s+/)[0] || ''
  const cuerpo = [
    'Hola' + (nombre ? ' ' + nombre : '') + ':', '',
    'Te comparto el proceso ' + ref + ' para tu ' + (a.etapa === 'vobo' ? 'visto bueno' : 'aprobación') + '.', '',
    '1. Abre este enlace: ' + a.enlace,
    '2. Escribe tu código: ' + a.persona.codigo,
    '3. Revisa el proceso. Si estás de acuerdo, ' + (a.etapa === 'vobo' ? 'da tu visto bueno' : 'apruébalo') + '; si no, escribe los cambios que pides y envía tu respuesta.', '',
    'Gracias' + (a.remitente ? ',\n' + a.remitente : '.'),
  ].join('\n')
  return { para: a.persona.correo || '', asunto: et.corto + ': ' + (a.proceso || 'Proceso') + ' (' + ev + ')', cuerpo }
}
/** correoInformados del prototipo (mismo texto), con la firma que pide la tarea: sin objetos
 *  `proc`/`m`/`remitente`, porque ya no son del documento ni de la sesión de aprobación. */
export function correoInformados(proceso: string, codigoDoc: string | null, version: VersionId, numero: number, correos: string[], remitente: string): Correo {
  const ev = etiquetaVersion(version, numero)
  const cuerpo = [
    'Hola:', '',
    'El proceso «' + (proceso || 'Proceso') + '» (' + [tieneValor(codigoDoc) ? codigoDoc : null, ev].filter(Boolean).join(' · ') + ') quedó aprobado. Te adjunto el procedimiento para que lo tengas en cuenta.', '',
    'Gracias' + (remitente ? ',\n' + remitente : '.'),
  ].join('\n')
  return { para: '', cco: correos.join(','), asunto: 'Proceso aprobado: ' + (proceso || 'Proceso') + ' (' + ev + ')', cuerpo }
}
export interface Enlaces { mailto: string; gmail: string; outlook: string }
export function enlacesCorreo(c: Correo): Enlaces {
  const q = (k: string, v: string | undefined | null): string | null => (v ? k + '=' + encodeURIComponent(v) : null)
  const mailto = 'mailto:' + encodeURIComponent(c.para || '').replace(/%40/g, '@').replace(/%2C/g, ',') + '?' + [q('subject', c.asunto), q('bcc', c.cco), q('body', c.cuerpo.replace(/\n/g, '\r\n'))].filter(Boolean).join('&')
  const gmail = 'https://mail.google.com/mail/?' + ['view=cm', 'fs=1', q('to', c.para), q('bcc', c.cco), q('su', c.asunto), q('body', c.cuerpo)].filter(Boolean).join('&')
  const outlook = 'https://outlook.office.com/mail/deeplink/compose?' + [q('to', c.para), q('bcc', c.cco), q('subject', c.asunto), q('body', c.cuerpo)].filter(Boolean).join('&')
  return { mailto, gmail, outlook }
}
export const textoCorreo = (c: Correo): string => [c.para ? 'Para: ' + c.para : null, c.cco ? 'CCO: ' + c.cco : null, 'Asunto: ' + c.asunto, '', c.cuerpo].filter(x => x !== null).join('\n')

/* ---------- lo que arma la pestaña Aprobación con los correos (Task 7.2) ---------- */

/** Una máquina local: allí no hay proxy que ponga `x-forwarded-proto`, y `https://localhost` no responde. */
const esLocal = (host: string): boolean => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)

/** El origen de los enlaces del correo (§6.8): `KAZE_URL` (configuración del servidor); si falta, el respaldo de las
 *  cabeceras `x-forwarded-proto` (de una lista, el primero) + `host`. Sin protocolo, http en una máquina local y https
 *  en las demás. Sin barra al final. Sin nada de dónde sacarlo, '' (el enlace queda relativo: no se inventa un host). */
export function origenKaze(kazeUrl: string | undefined, proto: string | null, host: string | null): string {
  const url = (kazeUrl ?? '').trim()
  if (url) return url.replace(/\/+$/, '')
  const h = (host ?? '').trim()
  if (!h) return ''
  const p = (proto ?? '').split(',')[0].trim()
  return (p || (esLocal(h) ? 'http' : 'https')) + '://' + h
}

/** La invitación de una persona de la solicitud (§6.8): el enlace es el de la solicitud y el código y el correo, los
 *  GUARDADOS en `aprobacion_personas` (no los del documento de ahora, que pudo cambiar después del envío). */
export function correoDePersona(a: {
  proceso: string; codigoDoc: string | null
  solicitud: { version: VersionId; numero: number; enlace_token: string }
  persona: { etapa: Etapa; nombre: string; correo: string | null; codigo: string }
  origen: string; remitente: string
}): Correo {
  return correoInvitacion({
    proceso: a.proceso, codigoDoc: a.codigoDoc, version: a.solicitud.version, numero: a.solicitud.numero, etapa: a.persona.etapa,
    persona: { nombre: a.persona.nombre, correo: a.persona.correo ?? '', codigo: a.persona.codigo },
    enlace: a.origen + '/aprobar/' + a.solicitud.enlace_token, remitente: a.remitente,
  })
}

/** Los informados que reciben «Avisar a los informados» (aprobar.jsx:276): papel informado y un correo válido. */
export const informadosDe = (contactos: Contacto[]): Contacto[] => contactos.filter(c => c.papel === 'informado' && correoValido(c.correo))
