import { describe, it, expect } from 'vitest'
import { armarFotografia, contenidoPublico, leerFotografia, ANCLA_FORMATOS } from '@/lib/captura/fotografia'
import type { Fotografia } from '@/lib/captura/fotografia'
import { documentoDesdePrototipo } from '@/lib/captura/importar'
import { narrarProceso, plano } from '@/lib/captura/narrador'
import { anexosDe } from '@/lib/captura/anexos'
import { crearTobe } from '@/lib/captura/modelo'
import { semillaPrototipo, leerEjemplo } from './_fixtures'

const semilla = () => documentoDesdePrototipo(semillaPrototipo(), {})

describe('fotografía §6.4', () => {
  const d = semilla()
  const f = armarFotografia(d, 'asis', 1)

  it('lleva el resumen y la versión, sin contactos ni correos', () => {
    expect(f.nombre).toBe('Conciliación bancaria mensual')
    expect(f.version).toEqual(expect.objectContaining({ id: 'asis', numero: 1 }))
    const json = JSON.stringify(f)
    expect(json).not.toMatch(/@ejemplo\.co/)
    expect(json).not.toMatch(/participantes|verif/)
  })

  it('lleva los campos del Resumen que salen en el documento', () => {
    expect(Object.keys(f)).toEqual(['nombre', 'codigoDoc', 'objetivo', 'alcance', 'exclusiones', 'inicio', 'disparador',
      'resultados', 'cliente', 'clienteExterno', 'dueno', 'departamentos', 'proveedores', 'referencias', 'version', 'formatos'])
    expect(f.codigoDoc).toBe('PR-CON-01')
    expect(f.dueno).toBe('Rosa Álvarez')
    expect(f.referencias).toEqual(d.referencias)
    expect(Object.keys(f.version)).toEqual(['id', 'numero', 'fases', 'sinFase', 'actividades', 'decisiones'])
    expect(f.version.fases).toEqual(d.versiones.asis.fases)
    expect(f.version.sinFase).toEqual(d.versiones.asis.sinFase)
    expect(f.version.decisiones).toEqual(d.versiones.asis.decisiones)
    expect(Object.keys(f.version.actividades)).toEqual(Object.keys(d.versiones.asis.actividades))
  })

  it('no lleva sesiones, preguntas, notas, evidencias ni nombres de contactos', () => {
    const json = JSON.stringify(f)
    expect(json).not.toMatch(/"sesiones"|"preguntas"|"notas"|"evidencia"|"diagrama"|"numSiguiente"/)
    // Texto de las notas de sesión, de la pregunta abierta y de la evidencia de la semilla.
    expect(json).not.toMatch(/tercer día hábil\. Lo sube|extracto a tiempo para el cierre|primero le preguntamos/)
    // Rosa Álvarez es la dueña del proceso (campo `dueno`, que sí sale en el documento): no cuenta.
    for (const n of ['Marta Ríos', 'Diego López', 'Carlos Méndez', 'Laura Gómez', 'Marta', 'Diego', 'Carlos', 'Laura']) {
      expect(json).not.toContain(n)
    }
  })

  it('los formatos van sin archivo', () => {
    expect(JSON.stringify(f.formatos)).not.toMatch(/"path"|"archivo"/)
    expect(f.formatos).toEqual([
      { nombre: 'Registro de partidas conciliatorias', codigo: 'FT-CON-02', version: '1', actividades: ['a_registrar'] },
      { nombre: 'Formato de conciliación bancaria', codigo: 'FT-CON-01', version: '3', actividades: ['a_revisar'] },
    ])
  })

  it('ningún formato conserva archivo ni path, ni en la lista ni en las actividades', () => {
    const doc = semilla()
    const fm = doc.versiones.asis.actividades.a_registrar.formatos[0]
    fm.archivo = { id: 'ar_1', path: 'procesos/p1/secreto.xlsx', nombre: 'secreto.xlsx', tipo: 'application/vnd.ms-excel', tamano: 10 }
    fm.enlace = 'https://intranet.ejemplo.co/formatos/secreto'
    const g = armarFotografia(doc, 'asis', 1)
    const json = JSON.stringify(g)
    expect(json).not.toMatch(/"archivo"|"path"|secreto/)
    // Las referencias sí llevan su enlace (salen en el documento); los formatos no.
    expect(JSON.stringify([g.formatos, g.version.actividades])).not.toMatch(/"enlace"/)
    expect(g.version.actividades.a_registrar.formatos).toEqual([{ id: fm.id, nombre: fm.nombre, codigo: 'FT-CON-02', version: '1' }])
  })

  it('es JSON puro: ida y vuelta sin pérdida', () => {
    expect(JSON.parse(JSON.stringify(f))).toStrictEqual(f)
  })

  it('no comparte referencias con el documento', () => {
    const doc = semilla()
    const g = armarFotografia(doc, 'asis', 1)
    doc.versiones.asis.fases[0].nombre = 'Cambiada'
    doc.resultados.push('Otro')
    expect(g.version.fases[0].nombre).toBe('Preparación')
    expect(g.resultados).not.toContain('Otro')
  })

  it('To-Be: toma esa versión; si no existe, lanza', () => {
    const doc = semilla()
    expect(() => armarFotografia(doc, 'tobe', 1)).toThrow()
    doc.versiones.tobe = crearTobe(doc.versiones.asis)
    const g = armarFotografia(doc, 'tobe', 2)
    expect(g.version).toEqual(expect.objectContaining({ id: 'tobe', numero: 2 }))
    expect(contenidoPublico(g).cabecera.etiqueta).toBe('To-Be v2')
  })

  it('contenidoPublico calcula relato y SIPOC en el orden de fotografia.js', () => {
    const c = contenidoPublico(f)
    // fotografia.js: cabecera · índice · En pocas palabras (resumen + Alcance) · SIPOC · Diagrama ·
    // El proceso paso a paso (Cómo leerlo + fases) · Formatos. El índice sale de lo demás y el
    // diagrama (SVG) no va en la fotografía: tiene su propia columna.
    expect(Object.keys(c)).toEqual(['cabecera', 'resumen', 'alcance', 'sipoc', 'comoLeer', 'fases', 'formatos'])
    expect(c.fases).toHaveLength(3)
    expect(c.cabecera).toEqual({ nombre: 'Conciliación bancaria mensual', codigoDoc: 'PR-CON-01', etiqueta: 'As-Is v1',
      objetivo: 'Cuadrar cada mes los extractos bancarios con la contabilidad y explicar toda diferencia antes del cierre.' })
    expect(c.formatos).toEqual([
      { n: 1, codigo: 'FT-CON-02', nombre: 'Registro de partidas conciliatorias', version: '1', usos: ['ACT-05'] },
      { n: 2, codigo: 'FT-CON-01', nombre: 'Formato de conciliación bancaria', version: '3', usos: ['ACT-06'] },
    ])
  })

  it('entrega solo datos para pintar: sin flujo, claves internas ni texto automático', () => {
    const c = contenidoPublico(f)
    expect(Object.keys(c.fases[0])).toEqual(['indice', 'nombre', 'intro', 'pasos'])
    expect(Object.keys(c.fases[0].pasos[0])).toEqual(['numero', 'codigo', 'nombre', 'ancla', 'parrafos'])
    const json = JSON.stringify(c)
    expect(json).not.toMatch(/"flujo"|"automatico"|"fichaAncla"|"clave"|"llave"|"archivo"/)
    expect(JSON.parse(json)).toStrictEqual(c)
  })

  it('el relato de los pasos es el mismo que narrarProceso sobre el documento original', () => {
    const m = d.versiones.asis
    const r = narrarProceso(d, m, { anexos: anexosDe(m), textoFicha: 'Cada paso lleva el número que tiene en el diagrama.' })
    const c = contenidoPublico(f)
    const pasos = (fs: { pasos: { parrafos: { runs: { t: string }[] }[] }[] }[]) => fs.map(x => x.pasos.map(p => p.parrafos.map(plano)))
    expect(pasos(c.fases)).toEqual(pasos(r.fases))
    expect(c.fases.map(x => x.intro.map(plano))).toEqual(r.fases.map(x => x.intro.map(plano)))
    expect(c.resumen.map(plano)).toEqual(r.resumen.map(plano))
    expect(c.alcance.map(plano)).toEqual(r.alcance.map(plano))
    expect(c.comoLeer.map(plano)).toEqual(r.comoLeer.map(plano))
    expect(c.sipoc).toEqual(r.sipoc)
  })

  it('las remisiones a un anexo apuntan a la sección de formatos', () => {
    const c = contenidoPublico(f)
    const refs = c.fases.flatMap(x => x.pasos.flatMap(p => p.parrafos.flatMap(q => q.runs))).filter(t => t.anexo)
    expect(refs.length).toBeGreaterThan(0)
    for (const t of refs) expect(t.ref).toEqual({ ancla: ANCLA_FORMATOS })
  })

  it('mismo contenido y orden que la fotografía del prototipo (ejemplos/fotografia-aprobacion.html)', () => {
    const html = leerEjemplo('fotografia-aprobacion.html')
    const main = html.slice(html.indexOf('<main'), html.indexOf('</main>')).replace(/<svg[\s\S]*<\/svg>/, '')
    const txt = main.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    const c = contenidoPublico(f)
    const esperado: string[] = [
      c.cabecera.codigoDoc + ' · ' + c.cabecera.etiqueta, c.cabecera.nombre, c.cabecera.objetivo,
      ...c.resumen.map(plano), 'Alcance', ...c.alcance.map(plano),
      ...[c.sipoc.proveedores, c.sipoc.entradas].flatMap(xs => xs.map(x => x.t)),
      ...c.sipoc.proceso.flatMap((x, i) => [(i + 1) + '. ' + x.t, x.pasos]),
      ...[c.sipoc.salidas, c.sipoc.clientes].flatMap(xs => xs.map(x => x.t)),
      ...c.comoLeer.map(plano),
      ...c.fases.flatMap(x => ['Fase ' + x.indice + ': ' + x.nombre, ...x.intro.map(plano),
        ...x.pasos.flatMap(p => [p.numero + '. ' + p.nombre + ' ' + p.codigo, ...p.parrafos.map(plano)])]),
      ...c.formatos.map(x => 'Anexo ' + x.n + ' · ' + [x.codigo, x.nombre].filter(Boolean).join(' · ') + (x.version ? ' (v' + x.version + ')' : '') + ' · se usa en ' + x.usos.join(', ')),
    ]
    let desde = 0
    for (const s of esperado) {
      const i = txt.indexOf(s, desde)
      expect(i, s).toBeGreaterThanOrEqual(0)
      desde = i + s.length
    }
    // Cada paso lleva su ancla, igual que los <article id> de la fotografía.
    for (const p of c.fases.flatMap(x => x.pasos)) expect(main).toContain('id="' + p.ancla + '"')
  })
})

describe('contenidoPublico con una fotografía vieja o parcial', () => {
  const parcial = (x: unknown) => x as Fotografia

  it('no lanza con campos ausentes o de otro tipo', () => {
    for (const x of [null, undefined, {}, [], 'x', { nombre: 7, version: null, formatos: 'x' },
      { version: { fases: 'x', actividades: [], decisiones: {} } },
      { version: { fases: [null, 3, { actividades: ['fantasma'] }], sinFase: [1, 'otro'], actividades: { a: null, b: 5 },
        decisiones: [null, { origen: 'a' }, { salidas: [null, {}] }] } }]) {
      expect(() => contenidoPublico(parcial(x))).not.toThrow()
    }
  })

  it('lo ausente queda vacío', () => {
    const c = contenidoPublico(parcial({}))
    expect(c.cabecera).toEqual({ nombre: 'Proceso', codigoDoc: '', etiqueta: 'As-Is v0', objetivo: '' })
    expect(c.fases).toEqual([])
    expect(c.formatos).toEqual([])
    expect(c.sipoc).toEqual({ proveedores: [], entradas: [], proceso: [], salidas: [], clientes: [] })
    expect(c.resumen).toHaveLength(1)
  })

  it('narra lo que haya, aunque falten campos de la actividad o de sus eventos', () => {
    const c = contenidoPublico(parcial({
      nombre: 'Pagar facturas',
      version: { id: 'tobe', numero: 3,
        fases: [{ id: 'f1', nombre: 'Pago', actividades: ['a1', 'fantasma', 'a2'] }],
        actividades: {
          a1: { nombre: 'Revisar la factura', responsable: 'Analista', formatos: [{ nombre: 'Planilla', codigo: 'FT-1' }, 'x'],
            eventos: [{ tipo: 'aviso', momento: 'despues' }, { tipo: 'raro' }, null], ciclo: { tipo: 'porCada' } },
          a2: { nombre: 'Pagar' },
        } },
    }))
    expect(c.cabecera.etiqueta).toBe('To-Be v3')
    expect(c.fases).toHaveLength(1)
    expect(c.fases[0].pasos.map(p => [p.numero, p.codigo, p.nombre])).toEqual([[1, 'ACT-01', 'Revisar la factura'], [2, 'ACT-02', 'Pagar']])
    expect(c.formatos).toEqual([{ n: 1, codigo: 'FT-1', nombre: 'Planilla', version: null, usos: ['ACT-01'] }])
  })

  it('leerFotografia de una fotografía completa la deja igual', () => {
    const f = armarFotografia(semilla(), 'asis', 1)
    expect(leerFotografia(JSON.parse(JSON.stringify(f)))).toStrictEqual(f)
  })
})
