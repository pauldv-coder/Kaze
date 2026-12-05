import { describe, it, expect } from 'vitest'
import * as A from '@/lib/captura/aprobacion'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { semillaPrototipo } from './_fixtures'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const VERIF = { u_marta: 'P3GM', u_diego: 'D7KX', u_rosa: 'R4TN', u_carlos: 'C8WQ', u_laura: 'L5HZ' }
const doc = () => documentoDesdePrototipo(semillaPrototipo(), VERIF)

describe('prefijo y códigos', () => {
  it('prefijoProceso', () => {
    expect(A.prefijoProceso('Conciliación bancaria mensual')).toBe('CBM')
    expect(A.prefijoProceso('Radicación de facturas')).toBe('RF')
    expect(A.prefijoProceso('Nómina')).toBe('NOM')
    expect(A.prefijoProceso('X')).toBe('PRC')      // corrección §5.6
    expect(A.prefijoProceso('')).toBe('PRC')
    expect(A.prefijoProceso('de la y')).toBe('PRC')
  })
  it('codigoContacto = prefijo-NN-verif', () => {
    const d = doc()
    expect(A.codigoContacto('CBM', d.participantes[0])).toBe('CBM-01-P3GM')
    expect(d.participantes.map(c => A.codigoContacto('CBM', c)).every(c => /^CBM-0\d-[A-Z2-9]{4}$/.test(c))).toBe(true)
  })
  it('normalizarCodigo tolera minúsculas, espacios y guiones', () => {
    expect(A.normalizarCodigo(' cbm-01-p3gm ')).toBe('CBM01P3GM')
  })
  it('normalizarCodigo y correoValido en casos límite', () => {
    expect(A.normalizarCodigo(null)).toBe('')
    expect(A.normalizarCodigo(undefined)).toBe('')
    expect(A.normalizarCodigo('c!b#m·01@p3gm')).toBe('CBM01P3GM')
    expect(A.correoValido('marta.rios@ejemplo.co')).toBe(true)
    expect(A.correoValido('malo')).toBe(false)
    expect(A.correoValido('sin-arroba.co')).toBe(false)
    expect(A.correoValido('a@b.c')).toBe(false)  // el TLD debe tener 2+ caracteres
    expect(A.correoValido('a@b.co')).toBe(true)
    expect(A.correoValido(null)).toBe(false)
    expect(A.correoValido('  ')).toBe(false)
  })
})

describe('estado derivado (§6.2)', () => {
  const s = (numero: number, ronda: number, estado: A.EstadoSolicitud) => ({ version: 'asis' as const, numero, ronda, estado })
  it.each([
    [[], 'borrador'],
    [[s(1, 1, 'revision')], 'revision'],
    [[s(1, 1, 'cambios')], 'cambios'],
    [[s(1, 1, 'aprobada')], 'aprobado'],
    [[s(1, 1, 'retirada')], 'borrador'],
    [[s(1, 1, 'cambios'), s(1, 2, 'revision')], 'revision'],
  ])('%j → %s', (sols, esperado) => expect(A.estadoVersion(sols, 'asis', 1)).toBe(esperado))
  it('solo cuentan las solicitudes del número actual', () => {
    expect(A.estadoVersion([s(1, 1, 'aprobada')], 'asis', 2)).toBe('borrador')
  })
})

describe('etapas', () => {
  const p = (etapa: 'vobo' | 'final', decision: A.Decision) => ({ etapa, decision })
  it('la final se abre cuando todos los vistos buenos aprobaron', () => {
    expect(A.etapaAbierta([p('vobo', 'aprobado'), p('vobo', 'pendiente'), p('final', 'pendiente')], 'final')).toBe(false)
    expect(A.etapaAbierta([p('vobo', 'aprobado'), p('vobo', 'aprobado'), p('final', 'pendiente')], 'final')).toBe(true)
    expect(A.etapaAbierta([p('final', 'pendiente')], 'final')).toBe(true)
  })
})

describe('selección y reglas de envío', () => {
  it('prellena por papel de la RACI', () => {
    expect(A.seleccionInicial(doc().participantes, null)).toEqual({ conVobo: true, vobo: ['u_marta', 'u_carlos'], final: ['u_rosa', 'u_laura'] })
  })
  // Fix round 1 de la 7.2–7.4 (I1): el reenvío prellena las personas de la solicitud anterior por su número de contacto.
  // Si el contacto ya no existe (se borró y se volvió a agregar: otro número), su lugar queda vacío y BLOQUEA; la etapa
  // de visto bueno no desaparece en silencio (aprobar.jsx:107-112: `conVobo: !!v`).
  it('reenvío: con la solicitud anterior, sus personas por número de contacto; la etapa de visto bueno es la de la solicitud', () => {
    const d = doc()
    const num = (id: string) => d.participantes.find(c => c.id === id)!.num
    const anterior = [{ etapa: 'vobo' as const, contacto_num: num('u_marta') }, { etapa: 'final' as const, contacto_num: num('u_rosa') }]
    expect(A.seleccionInicial(d.participantes, anterior)).toEqual({ conVobo: true, vobo: ['u_marta'], final: ['u_rosa'] })
    expect(A.seleccionInicial(d.participantes, anterior.filter(p => p.etapa === 'final'))).toEqual({ conVobo: false, vobo: [], final: ['u_rosa'] })
  })
  it('reenvío: si un contacto de la solicitud anterior ya no existe, su etapa queda vacía y bloquea (vobo_vacio, sin_final)', () => {
    const d = doc(); const m = d.versiones.asis
    const num = (id: string) => d.participantes.find(c => c.id === id)!.num
    const otro = Math.max(...d.participantes.map(c => c.num)) + 1
    const sinVobo = A.seleccionInicial(d.participantes, [{ etapa: 'vobo', contacto_num: otro }, { etapa: 'final', contacto_num: num('u_rosa') }])
    expect(sinVobo).toEqual({ conVobo: true, vobo: [], final: ['u_rosa'] })
    expect(A.reglasEnvio(d, m, sinVobo, 0).bloqueos).toEqual(['vobo_vacio'])
    const sinFinal = A.seleccionInicial(d.participantes, [{ etapa: 'vobo', contacto_num: num('u_marta') }, { etapa: 'final', contacto_num: otro }])
    expect(sinFinal).toEqual({ conVobo: true, vobo: ['u_marta'], final: [] })
    expect(A.reglasEnvio(d, m, sinFinal, 0).bloqueos).toEqual(['sin_final'])
  })
  it('bloqueos y avisos', () => {
    const d = doc(); const m = d.versiones.asis
    const sel = A.seleccionInicial(d.participantes, null)
    expect(A.reglasEnvio(d, m, sel, 0).bloqueos).toEqual([])
    expect(A.reglasEnvio(d, m, { ...sel, final: [] }, 0).bloqueos).toContain('sin_final')
    expect(A.reglasEnvio(d, m, { ...sel, vobo: [] }, 0).bloqueos).toContain('vobo_vacio')
    expect(A.reglasEnvio(d, m, { ...sel, vobo: ['u_rosa'] }, 0).bloqueos).toContain('repetidos')
    expect(A.reglasEnvio(d, m, sel, 2).bloqueos).toContain('errores_diagrama')
    expect(A.reglasEnvio(d, { ...m, actividades: {} }, sel, 0).bloqueos).toContain('sin_actividades')
    d.participantes[0].correo = 'malo'
    expect(A.reglasEnvio(d, m, sel, 0).sinCorreo).toEqual(['u_marta'])
  })
  it('personasDeSeleccion arma filas con código, en orden y por etapa', () => {
    const d = doc()
    const filas = A.personasDeSeleccion(d, 'CBM', A.seleccionInicial(d.participantes, null))
    expect(filas.map(f => [f.etapa, f.orden, f.nombre, f.codigo])).toEqual([
      ['vobo', 1, 'Marta Ríos', 'CBM-01-P3GM'], ['vobo', 2, 'Carlos Méndez', 'CBM-04-C8WQ'],
      ['final', 1, 'Rosa Álvarez', 'CBM-03-R4TN'], ['final', 2, 'Laura Gómez', 'CBM-05-L5HZ'],
    ])
  })
})

describe('correos (§6.8)', () => {
  it('invitación con enlace y código', () => {
    const c = A.correoInvitacion({ proceso: 'Conciliación bancaria mensual', codigoDoc: 'PR-CON-01', version: 'asis', numero: 1,
      etapa: 'vobo', persona: { nombre: 'Marta Ríos', correo: 'marta.rios@ejemplo.co', codigo: 'CBM-01-P3GM' },
      enlace: 'https://kaze.ventosolutions.ca/aprobar/TOKEN', remitente: 'Carmen Vega' })
    expect(c.asunto).toBe('Visto bueno: Conciliación bancaria mensual (As-Is v1)')
    expect(c.cuerpo).toContain('Hola Marta:')
    expect(c.cuerpo).toContain('«Conciliación bancaria mensual» (PR-CON-01 · As-Is v1) para tu visto bueno.')
    expect(c.cuerpo).toContain('1. Abre este enlace: https://kaze.ventosolutions.ca/aprobar/TOKEN')
    expect(c.cuerpo).toContain('2. Escribe tu código: CBM-01-P3GM')
    expect(c.cuerpo.endsWith('Gracias,\nCarmen Vega')).toBe(true)
    const l = A.enlacesCorreo(c)
    expect(l.mailto.startsWith('mailto:marta.rios@ejemplo.co?subject=')).toBe(true)
    expect(l.gmail).toContain('to=marta.rios%40ejemplo.co')
  })
  it('aprobación final dice «Aprobación:» y «apruébalo»', () => {
    const c = A.correoInvitacion({ proceso: 'P', codigoDoc: null, version: 'tobe', numero: 2, etapa: 'final',
      persona: { nombre: 'Rosa', correo: '', codigo: 'X-03-AAAA' }, enlace: 'u', remitente: 'C' })
    expect(c.asunto).toBe('Aprobación: P (To-Be v2)')
    expect(c.cuerpo).toContain('apruébalo')
  })
  it('correoInformados conserva el texto del prototipo con la firma adaptada', () => {
    const c = A.correoInformados('Conciliación bancaria mensual', 'PR-CON-01', 'asis', 1, ['rosa.alvarez@ejemplo.co', 'laura.gomez@ejemplo.co'], 'Carmen Vega')
    expect(c.para).toBe('')
    expect(c.cco).toBe('rosa.alvarez@ejemplo.co,laura.gomez@ejemplo.co')
    expect(c.asunto).toBe('Proceso aprobado: Conciliación bancaria mensual (As-Is v1)')
    expect(c.cuerpo).toBe([
      'Hola:', '',
      'El proceso «Conciliación bancaria mensual» (PR-CON-01 · As-Is v1) quedó aprobado. Te adjunto el procedimiento para que lo tengas en cuenta.', '',
      'Gracias,\nCarmen Vega',
    ].join('\n'))
  })
  it('correoInformados sin código de documento ni remitente', () => {
    const c = A.correoInformados('', null, 'tobe', 3, [], '')
    expect(c.asunto).toBe('Proceso aprobado: Proceso (To-Be v3)')
    expect(c.cuerpo).toContain('El proceso «Proceso» (To-Be v3) quedó aprobado.')
    expect(c.cuerpo.endsWith('Gracias.')).toBe(true)
  })
})

describe('topes del código y del comentario (§6.5)', () => {
  const migracion = () => readFileSync(path.resolve(__dirname, '../../supabase/migrations/20260924000002_kaze_captura_funciones.sql'), 'utf8')
  const tablas = () => readFileSync(path.resolve(__dirname, '../../supabase/migrations/20260924000001_kaze_captura.sql'), 'utf8')

  it('viven en este módulo puro, para que los use también la página sin arrastrar node:crypto', () => {
    expect(A.MAX_CODIGO).toBe(40)
    expect(A.MAX_COMENTARIO).toBe(4000)
    // Puro: ni node: ni server-only (lo importan componentes de cliente).
    const fuente = readFileSync(path.resolve(__dirname, '../../lib/captura/aprobacion.ts'), 'utf8')
    expect(fuente).not.toMatch(/from ['"](node:|server-only)/)
  })
  it('coinciden con lo que exige la base: el check de la tabla y los topes de las funciones', () => {
    expect(tablas()).toContain(`length(comentario) <= ${A.MAX_COMENTARIO}`)
    expect(migracion()).toContain(`length(coalesce(p_comentario, '')) > ${A.MAX_COMENTARIO}`)
    expect(migracion()).toContain(`length(x->>'codigo') <= ${A.MAX_CODIGO}`)
  })
})
