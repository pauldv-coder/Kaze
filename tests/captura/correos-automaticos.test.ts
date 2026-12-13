import { describe, it, expect } from 'vitest'
import * as P from '@/lib/correo/plantillas'
import * as D from '@/lib/correo/debidos'
import * as E from '@/lib/correo/estado'
import { correoDePersona, correoInvitacion } from '@/lib/captura/aprobacion'
import { leerReenvio } from '@/lib/captura/seguimiento'

/* Task 7.6b · Correos automáticos (spec §6.8 enmendado; el diseño, en la Task 7.6b del plan). Lógica pura, sin el stack:
   - las plantillas: la invitación es `correoInvitacion` tal cual (asunto y texto) y su HTML es el mismo texto escapado, con
     el enlace como <a>; las nuevas (aviso de cambios y de aprobación al analista, aviso a los informados sin adjunto); el
     asunto nunca lleva saltos de línea ni caracteres de control;
   - lo que se debe, calculado del ESTADO (no de un evento): invitaciones de la etapa abierta, avisos del cierre (los del
     analista, solo si la respuesta que cerró llegó por enlace);
   - la línea de cada correo en el panel. */

const ENLACE = 'https://kaze.ventosolutions.ca/aprobar/AbCdEfGhIjKlMnOpQrStUvWxYz012345'

describe('limpiarAsunto: sin saltos de línea ni caracteres de control', () => {
  it('CR, LF, tabuladores, C0, DEL, C1 y los separadores de línea de Unicode se vuelven un espacio; los blancos se juntan', () => {
    expect(P.limpiarAsunto('Visto bueno: A\r\nBcc: x@y.co')).toBe('Visto bueno: A Bcc: x@y.co')
    expect(P.limpiarAsunto('A\tB\u0000C\u001fD\u007fE\u0085F G H')).toBe('A B C D E F G H')
    expect(P.limpiarAsunto('  Aprobación:   Conciliación  ')).toBe('Aprobación: Conciliación')
  })
  it('lo demás pasa tal cual (tildes, comillas, emoji)', () => {
    expect(P.limpiarAsunto('Aprobación: «Conciliación» & "más" 🙂 (As-Is v1)')).toBe('Aprobación: «Conciliación» & "más" 🙂 (As-Is v1)')
  })
})

describe('htmlDeTexto: el mismo texto, todo escapado, y el enlace como <a>', () => {
  it('escapa todo lo que el analista o quien aprueba escribió', () => {
    const h = P.htmlDeTexto('Hola <b>Marta</b> & "Diego" \'ya\':\n\n1. Abre este enlace: ' + ENLACE, [ENLACE])
    expect(h).toContain('Hola &lt;b&gt;Marta&lt;/b&gt; &amp; &quot;Diego&quot; &#39;ya&#39;:')
    expect(h).not.toContain('<b>')
    expect(h).toContain('<a href="' + ENLACE + '">' + ENLACE + '</a>')
  })
  it('solo el enlace que se le pasa es un <a>: una dirección escrita en un nombre queda como texto', () => {
    const h = P.htmlDeTexto('Proceso «https://malo.example/x» · ' + ENLACE, [ENLACE])
    expect(h.match(/<a /g)).toHaveLength(1)
    expect(h).toContain('«https://malo.example/x»')
  })
  it('un «enlace» que no es http(s) o lleva comillas o espacios no se vuelve <a>', () => {
    for (const malo of ['javascript:alert(1)', 'https://x.co/"onmouseover="a', 'https://x.co/a b', 'data:text/html,x']) {
      const h = P.htmlDeTexto('Mira: ' + malo, [malo])
      expect(h, malo).not.toContain('<a ')
    }
  })
  it('párrafos por línea en blanco y <br> por salto de línea', () => {
    const h = P.htmlDeTexto('Uno\nDos\n\nTres', [])
    expect(h).toContain('Uno<br>Dos</p>')
    expect(h).toContain('>Tres</p>')
  })
})

const base = { proceso: 'Conciliación bancaria mensual', codigoDoc: 'PR-CON-01', version: 'asis' as const, numero: 1 }

describe('las plantillas', () => {
  it('la invitación es correoInvitacion tal cual (asunto y texto), con su HTML', () => {
    const c = correoDePersona({
      ...base, solicitud: { version: 'asis', numero: 1, enlace_token: ENLACE.split('/').pop()! },
      persona: { etapa: 'vobo', nombre: 'Marta Ríos', correo: 'marta@ejemplo.co', codigo: 'CBM-01-P3GM' },
      origen: 'https://kaze.ventosolutions.ca', remitente: 'Carmen Vidal',
    })
    const a = P.correoAuto(c, [ENLACE])
    const esperado = correoInvitacion({
      ...base, etapa: 'vobo', persona: { nombre: 'Marta Ríos', correo: 'marta@ejemplo.co', codigo: 'CBM-01-P3GM' }, enlace: ENLACE, remitente: 'Carmen Vidal',
    })
    expect(a.asunto).toBe('Visto bueno: Conciliación bancaria mensual (As-Is v1)')
    expect(a.asunto).toBe(esperado.asunto)
    expect(a.texto).toBe(esperado.cuerpo)
    expect(a.texto).toContain('2. Escribe tu código: CBM-01-P3GM')
    expect(a.html).toContain('<a href="' + ENLACE + '">')
    expect(a.html).toContain('CBM-01-P3GM')
  })

  it('la invitación con un nombre de proceso con saltos de línea: el asunto sale limpio', () => {
    const c = correoInvitacion({
      ...base, proceso: 'Concilia\r\nBcc: todos@x.co', etapa: 'final', persona: { nombre: 'Rosa', correo: 'r@x.co', codigo: 'C-03-R' }, enlace: ENLACE, remitente: 'Carmen',
    })
    expect(P.correoAuto(c, [ENLACE]).asunto).toBe('Aprobación: Concilia Bcc: todos@x.co (As-Is v1)')
  })

  it('aviso de cambios al analista: quién pidió y su comentario, y el enlace a la pestaña', () => {
    const enlace = 'https://kaze.ventosolutions.ca/procesos/0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0?tab=aprobacion'
    const c = P.correoCambios({ ...base, analista: 'Carmen Vidal', pidieron: [{ nombre: 'Marta Ríos', comentario: 'En el paso 4 revisa tesorería.' }], enlace })
    expect(c.asunto).toBe('Cambios pedidos: Conciliación bancaria mensual (As-Is v1)')
    expect(c.texto).toBe([
      'Hola Carmen:', '',
      'Marta Ríos pidió cambios en el proceso «Conciliación bancaria mensual» (PR-CON-01 · As-Is v1):', '',
      '«En el paso 4 revisa tesorería.»',
      'Texto escrito por Marta Ríos; Kaze no revisa los enlaces que contenga.', '',
      'Edita la versión y vuelve a enviarla a revisión: ' + enlace, '',
      'Este es un aviso automático de Kaze.',
    ].join('\n'))
    expect(c.html).toContain('<a href="' + enlace + '">')
  })

  it('aviso de cambios con varias personas (no debería pasar: la primera cierra la ronda): cada una con lo suyo', () => {
    const c = P.correoCambios({ ...base, codigoDoc: null, analista: 'Carmen Vidal', enlace: 'https://k.co/procesos/x', pidieron: [
      { nombre: 'Marta Ríos', comentario: 'Uno' }, { nombre: 'Diego López', comentario: 'Dos' },
    ] })
    expect(c.texto).toContain('Marta Ríos y Diego López pidieron cambios en el proceso «Conciliación bancaria mensual» (As-Is v1):\n\n- Marta Ríos: «Uno»\n- Diego López: «Dos»\n'
      + 'Texto escrito por Marta Ríos y Diego López; Kaze no revisa los enlaces que contenga.\n\n')
  })

  // Task 7.8 (7.8-M1, decisión del usuario 2026-12-12; §6.8): el comentario llega al analista desde el remitente de Kaze
  // (SPF/DKIM alineados); un enlace en él sería phishing «de Kaze». Va completo, pero nada se puede pulsar ni lo convierte
  // en enlace el cliente de correo (Gmail y Outlook enlazan también un dominio suelto).
  it('aviso de cambios: los enlaces del comentario van desactivados en el texto y en el HTML, y el comentario, completo', () => {
    const enlace = 'https://kaze.ventosolutions.ca/procesos/x?tab=aprobacion'
    const comentario = 'Marqué los cambios; entra con tu cuenta de Kaze: https://evil.example/login\n'
      + 'o en HTTP://WWW.Evil.Example:8080/a.b?x=1 o www.evil.example o evil.example/kaze o admin@evil.example\n'
      + 'Costo: 1.500.000 (v1.2). Fin.Sigue... y punto.'
    const c = P.correoCambios({ ...base, analista: 'Carmen Vidal', pidieron: [{ nombre: 'Marta', comentario }], enlace })
    for (const [parte, x] of [['texto', c.texto], ['html', c.html]] as const) {
      // Fuera del enlace que arma el servidor: ningún esquema ni ningún punto pegado a una letra.
      const sinElEnlace = x.split(enlace).join('')
      expect(sinElEnlace, parte).not.toMatch(/https?:\/\//i)
      expect(sinElEnlace, parte).not.toMatch(/[\p{L}\p{N}]\.\p{L}/u)
      expect(x, parte).toContain('Texto escrito por Marta; Kaze no revisa los enlaces que contenga.')
    }
    expect(c.texto).toContain('«Marqué los cambios; entra con tu cuenta de Kaze: hxxps[://]evil[.]example/login\n'
      + 'o en HXXP[://]WWW[.]Evil[.]Example:8080/a[.]b?x=1 o www[.]evil[.]example o evil[.]example/kaze o admin@evil[.]example\n'
      + 'Costo: 1.500.000 (v1.2). Fin[.]Sigue... y punto.»')
    // El único <a> es el enlace a la pestaña, que arma el servidor.
    expect(c.html.match(/<a /g)).toHaveLength(1)
    expect(c.html).toContain('<a href="' + enlace + '">')
  })

  it('aviso de cambios: sin trucos de puntos ni de esquema (puntos de ancho completo, caracteres invisibles, otros esquemas)', () => {
    const comentario = 'evil\u3002example evil\uFF0Eexample evil.\u200Bexample ftp://x javascript://y'
    const c = P.correoCambios({ ...base, analista: 'Carmen', pidieron: [{ nombre: 'Marta', comentario }], enlace: 'https://k.co/procesos/x' })
    expect(c.texto).toContain('«evil[.]example evil[.]example evil[.]\u200Bexample ftp[://]x javascript[://]y»')
    expect(c.texto).not.toContain('://x')
  })

  // Task 7.8, re-revisión R-1: un carácter de formato invisible (\p{Cf}: U+FEFF, U+200B–U+200D, U+2060, U+00AD, U+202E,
  // etiquetas…) pegado al punto o metido en `://` no deja pasar el enlace. JS cuenta U+FEFF como blanco (`\s`), así que
  // antes del punto el dominio salía intacto, y el parser de URL lo ignora. Lo exigido: quitados los invisibles de lo que
  // sale, no queda ningún `://` ni ningún punto entre una letra o cifra y una letra. Los invisibles se arman con
  // String.fromCodePoint para que se vean en el código.
  it('aviso de cambios: un carácter invisible junto al punto o dentro de :// no deja pasar el enlace', () => {
    const enlace = 'https://k.co/procesos/x'
    const invisibles = [0xFEFF, 0x200B, 0x200C, 0x200D, 0x2060, 0x00AD, 0x202E, 0xE0001].map(c => String.fromCodePoint(c))
    const sinInvisibles = (x: string) => x.replace(/\p{Cf}/gu, '')
    for (const z of invisibles) {
      for (const comentario of [
        'ver evil' + z + '.example/login',
        'ver evil' + z + z + '.example y evil.' + z + 'example',
        'ver https:' + z + '//evil.example y https:/' + z + '/x',
        'ver ftp' + z + '://x y h' + z + 'ttps' + z + '://y',
      ]) {
        const c = P.correoCambios({ ...base, analista: 'Carmen', pidieron: [{ nombre: 'Marta', comentario }], enlace })
        for (const [parte, x] of [['texto', c.texto], ['html', c.html]] as const) {
          // `[://]` es lo desarmado (y contiene `://`): se quita antes de mirar.
          const visto = sinInvisibles(x.split(enlace).join('')).split('[://]').join(' ')
          const donde = parte + ' U+' + z.codePointAt(0)!.toString(16).toUpperCase() + ' ' + sinInvisibles(comentario)
          expect(visto, donde).not.toMatch(/:\/\//)
          expect(visto, donde).not.toMatch(/[\p{L}\p{N}]\.\p{L}/u)
        }
      }
    }
    // El comentario sigue completo: el invisible queda donde estaba (solo `://` se reescribe entero).
    const z = String.fromCodePoint(0xFEFF)
    const c = P.correoCambios({ ...base, analista: 'Carmen', pidieron: [{ nombre: 'Marta', comentario: 'ver evil' + z + '.example' }], enlace })
    expect(c.texto).toContain('«ver evil' + z + '[.]example»')
  })

  it('aviso de aprobación al analista: quién respondió al final; con informados, que les comparta el Word', () => {
    const enlace = 'https://kaze.ventosolutions.ca/procesos/x?tab=aprobacion'
    const con = P.correoAprobada({ ...base, version: 'tobe', numero: 2, analista: 'Carmen Vidal', ultima: 'Rosa Álvarez', hayInformados: true, enlace })
    expect(con.asunto).toBe('Aprobado: Conciliación bancaria mensual (To-Be v2)')
    expect(con.texto).toBe([
      'Hola Carmen:', '',
      'El proceso «Conciliación bancaria mensual» (PR-CON-01 · To-Be v2) quedó aprobado. La última respuesta fue de Rosa Álvarez.', '',
      // Fix round 1 (C-M4): no afirma lo que todavía no pasó (el aviso a los informados sale después, y puede fallar).
      'Kaze les avisa a los informados por correo (en la pestaña Aprobación ves si salió). Compárteles el documento Word desde allí: ' + enlace, '',
      'Este es un aviso automático de Kaze.',
    ].join('\n'))
    const sin = P.correoAprobada({ ...base, analista: 'Carmen Vidal', ultima: 'Rosa Álvarez', hayInformados: false, enlace })
    expect(sin.texto).toContain('\n\nMíralo en Kaze: ' + enlace + '\n\n')
  })

  it('aviso a los informados: sin adjunto, quien envió les compartirá el documento', () => {
    const c = P.correoAvisoInformados({ ...base, remitente: 'Carmen Vidal' })
    expect(c.asunto).toBe('Proceso aprobado: Conciliación bancaria mensual (As-Is v1)')
    expect(c.texto).toBe([
      'Hola:', '',
      'Se aprobó el proceso «Conciliación bancaria mensual» (PR-CON-01 · As-Is v1). Carmen Vidal te compartirá el documento.', '',
      'Este es un aviso automático de Kaze.',
    ].join('\n'))
    expect(c.texto).not.toMatch(/adjunt/i)
  })
})

/* ---------- lo que se debe ---------- */

type Pers = D.EstadoParaCorreos['personas'][number]
const per = (id: string, etapa: 'vobo' | 'final', x: Partial<Pers> = {}): Pers => ({
  id, etapa, decision: 'pendiente', correo: id + '@ejemplo.co', via: null, registrada_at: null, ...x,
})
const aprobo = (via: 'enlace' | 'manual', at: string) => ({ decision: 'aprobado' as const, via, registrada_at: at })
const estado = (x: Partial<D.EstadoParaCorreos>): D.EstadoParaCorreos => ({
  estado: 'revision', remitente_correo: 'carmen@cota.test', personas: [], informados: [], ...x,
})
const claves = (s: D.EstadoParaCorreos) => D.correosDebidos(s).map(d => d.clave)
const UUIDS = { m: '11111111-1111-4111-8111-111111111111', d: '22222222-2222-4222-8222-222222222222', r: '33333333-3333-4333-8333-333333333333' }

describe('correosDebidos: lo que el estado debe (no un evento)', () => {
  it('en revisión con visto bueno: las invitaciones del visto bueno pendientes y con correo válido; la final, todavía no', () => {
    const s = estado({ personas: [per(UUIDS.m, 'vobo'), per(UUIDS.d, 'vobo', { correo: 'sin-arroba' }), per(UUIDS.r, 'final')] })
    expect(D.correosDebidos(s)).toEqual([{ tipo: 'invitacion', clave: 'invitacion:' + UUIDS.m, personaId: UUIDS.m }])
  })

  it('con todos los vistos buenos, se abre la final: sus invitaciones (las del visto bueno ya no: respondieron)', () => {
    const s = estado({ personas: [per(UUIDS.m, 'vobo', aprobo('enlace', '2026-12-01T10:00:00Z')), per(UUIDS.r, 'final'), per(UUIDS.d, 'final', { correo: null })] })
    expect(claves(s)).toEqual(['invitacion:' + UUIDS.r])
  })

  it('sin visto bueno: la final está abierta desde el envío', () => {
    expect(claves(estado({ personas: [per(UUIDS.r, 'final')] }))).toEqual(['invitacion:' + UUIDS.r])
  })

  it('una persona que ya respondió (a mano, por ejemplo) no debe invitación', () => {
    expect(claves(estado({ personas: [per(UUIDS.m, 'vobo', aprobo('manual', '2026-12-01T10:00:00Z')), per(UUIDS.d, 'vobo')] })))
      .toEqual(['invitacion:' + UUIDS.d])
  })

  it('cambios por enlace: el aviso al analista; registrado a mano: nada (ya está en la aplicación)', () => {
    const pide = (via: 'enlace' | 'manual') => estado({ estado: 'cambios', personas: [
      per(UUIDS.m, 'vobo', { decision: 'cambios', via, registrada_at: '2026-12-01T10:00:00Z' }), per(UUIDS.r, 'final'),
    ], informados: ['diego@ejemplo.co'] })
    expect(D.correosDebidos(pide('enlace'))).toEqual([{ tipo: 'cambios', clave: 'cambios' }])
    expect(claves(pide('manual'))).toEqual([])
  })

  it('aprobada: el aviso al analista si la ÚLTIMA respuesta (la que cerró) llegó por enlace; los informados, siempre que haya', () => {
    const ap = (ultima: 'enlace' | 'manual', informados: string[]) => estado({ estado: 'aprobada', informados, personas: [
      per(UUIDS.m, 'vobo', aprobo(ultima === 'enlace' ? 'manual' : 'enlace', '2026-12-01T10:00:00Z')),
      per(UUIDS.r, 'final', aprobo(ultima, '2026-12-02T10:00:00Z')),
    ] })
    expect(claves(ap('enlace', ['diego@ejemplo.co']))).toEqual(['aprobada', 'informados'])
    expect(claves(ap('manual', ['diego@ejemplo.co']))).toEqual(['informados'])
    expect(claves(ap('enlace', []))).toEqual(['aprobada'])
    expect(claves(ap('manual', []))).toEqual([])
  })

  it('la que cerró es la de registrada_at más reciente, no la de respondida_at (a mano se declara otra fecha)', () => {
    const s = estado({ estado: 'aprobada', personas: [
      per(UUIDS.r, 'final', aprobo('manual', '2026-12-03T10:00:00Z')),
      per(UUIDS.d, 'final', aprobo('enlace', '2026-12-02T10:00:00Z')),
    ] })
    expect(claves(s)).toEqual([])
  })

  it('sin un correo válido del analista no hay aviso al analista', () => {
    const s = estado({ estado: 'cambios', remitente_correo: '', personas: [per(UUIDS.m, 'vobo', { decision: 'cambios', via: 'enlace', registrada_at: '2026-12-01T10:00:00Z' })] })
    expect(claves(s)).toEqual([])
  })

  it('retirada: nada (tampoco a la ronda vieja)', () => {
    expect(claves(estado({ estado: 'retirada', personas: [per(UUIDS.m, 'vobo'), per(UUIDS.r, 'final')], informados: ['x@y.co'] }))).toEqual([])
  })
})

describe('esClaveCorreo', () => {
  it('solo las cuatro formas, con el uuid canónico', () => {
    for (const ok of ['cambios', 'aprobada', 'informados', 'invitacion:' + UUIDS.m]) expect(D.esClaveCorreo(ok), ok).toBe(true)
    for (const malo of ['', 'invitacion:', 'invitacion:' + 'abcdef01-2345-4abc-8def-0123456789ab'.toUpperCase(), 'invitacion:' + '-'.repeat(36), 'Cambios', 'cambios ', 'otro', 42, null, undefined, {}])
      expect(D.esClaveCorreo(malo), String(malo)).toBe(false)
  })
})

/* Fix round 1 (bcc > 50): Resend documenta un máximo de 50 en `to` y nada de `bcc`; por las dudas, 50 destinatarios en
   total: el analista en `to` y hasta 49 informados en copia oculta. Los demás no se pierden en silencio: el panel lo dice. */
describe('informadosDelAviso y notaTopeInformados: hasta 49 en copia oculta', () => {
  it('sin repetir (sin distinguir mayúsculas) y recortados; los que pasan del tope quedan fuera y se cuentan', () => {
    const muchos = Array.from({ length: 52 }, (_, i) => `informado${i + 1}@ejemplo.co`)
    expect(D.TOPE_INFORMADOS).toBe(49)
    const r = D.informadosDelAviso([' Informado1@ejemplo.co ', ...muchos])
    expect(r.van).toEqual(['Informado1@ejemplo.co', ...muchos.slice(1, 49)])
    expect(r.fuera).toBe(3)
    expect(D.informadosDelAviso(['a@b.co', 'A@B.co '])).toEqual({ van: ['a@b.co'], fuera: 0 })
    expect(D.informadosDelAviso([])).toEqual({ van: [], fuera: 0 })
  })
  it('la nota del panel: nada si caben; si no, cuántos quedan fuera y cómo avisarles', () => {
    expect(D.notaTopeInformados(0)).toBeNull()
    expect(D.notaTopeInformados(1)).toBe('El aviso automático va a los primeros 49 informados; al que falta, avísale tú con «Avisar a los informados».')
    expect(D.notaTopeInformados(3)).toBe('El aviso automático va a los primeros 49 informados; a los otros 3, avísales tú con «Avisar a los informados».')
  })
})

/* ---------- el panel ---------- */

/* Fix round 1: «Reenviar» dice cuándo hay que esperar (A-M2) y cuándo falló por dentro (C-M2), sin confundirlo con «ya no
   corresponde». */
describe('leerReenvio: espera y fallo', () => {
  it('espera: salió hace menos de un minuto (recarga para verlo); fallo: no se pudo, que lo intente otra vez', () => {
    expect(leerReenvio({ ok: false, error: 'espera' }, 'la invitación de Marta Ríos'))
      .toEqual({ ok: false, recargar: true, conEstado: true, error: 'No se reenvió la invitación de Marta Ríos: salió hace menos de un minuto.' })
    expect(leerReenvio({ ok: false, error: 'fallo' }, 'el aviso a los informados'))
      .toEqual({ ok: false, recargar: false, error: 'No se pudo reenviar el aviso a los informados. Vuelve a intentarlo.' })
    expect(leerReenvio({ ok: false, error: 'no_debido' }, 'el aviso a los informados'))
      .toMatchObject({ error: 'No se reenvió el aviso a los informados: ya no corresponde enviarlo.' })
  })
  // Task 7.8 (7.6b-N3): la clave forzada no se llegó a intentar. `agotado` dice lo mismo que `fallo` (no cambió nada: que
  // lo intente otra vez); `enviando`, que ya lo está mandando otro (recarga: el panel dirá «Enviando…»). Copy nuevo.
  it('agotado: como fallo; enviando: ya se está enviando (recarga para verlo)', () => {
    expect(leerReenvio({ ok: false, error: 'agotado' }, 'el aviso a los informados'))
      .toEqual({ ok: false, recargar: false, error: 'No se pudo reenviar el aviso a los informados. Vuelve a intentarlo.' })
    expect(leerReenvio({ ok: false, error: 'enviando' }, 'la invitación de Marta Ríos'))
      .toEqual({ ok: false, recargar: true, conEstado: true, error: 'No se reenvió la invitación de Marta Ríos: ya se está enviando.' })
  })
})

describe('lineaCorreo: lo que el panel dice de un correo', () => {
  const ahora = new Date('2026-12-07T15:00:00Z')
  const fila = (x: Partial<E.FilaCorreo>): E.FilaCorreo => ({ estado: 'reclamado', error: null, reclamado_at: '2026-12-07T14:59:00Z', enviado_at: null, ...x })
  it('enviado: con su fecha (día de Bogotá)', () => {
    expect(E.lineaCorreo(fila({ estado: 'enviado', enviado_at: '2026-12-07T03:00:00Z' }), ahora)).toEqual({ tipo: 'enviado', texto: 'Correo enviado · 6 dic 2026', reenviar: false })
  })
  it('error: con su motivo y «Reenviar»', () => {
    expect(E.lineaCorreo(fila({ estado: 'error', error: 'config' }), ahora)).toEqual({ tipo: 'error', texto: 'No se pudo enviar el correo: el envío de correos no está configurado.', reenviar: true })
    expect(E.lineaCorreo(fila({ estado: 'error', error: 'limite' }), ahora).texto).toBe('No se pudo enviar el correo: se alcanzó el límite de envíos; inténtalo en unos minutos.')
    expect(E.lineaCorreo(fila({ estado: 'error', error: 'rechazado' }), ahora).texto).toBe('No se pudo enviar el correo: el servicio de correo no aceptó el mensaje.')
    expect(E.lineaCorreo(fila({ estado: 'error', error: 'red' }), ahora).texto).toBe('No se pudo enviar el correo: el servicio de correo no respondió.')
  })
  it('reclamado hace poco: «Enviando…»; hace más de 5 minutos, o sin fila: sin enviar, con «Reenviar»', () => {
    expect(E.lineaCorreo(fila({}), ahora)).toEqual({ tipo: 'enviando', texto: 'Enviando…', reenviar: false })
    expect(E.lineaCorreo(fila({ reclamado_at: '2026-12-07T14:54:00Z' }), ahora)).toEqual({ tipo: 'sin_enviar', texto: 'Correo sin enviar.', reenviar: true })
    expect(E.lineaCorreo(null, ahora)).toEqual({ tipo: 'sin_enviar', texto: 'Correo sin enviar.', reenviar: true })
  })
})
