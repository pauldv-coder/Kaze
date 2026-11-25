// tests/captura/_corpus-hostil.ts  (no termina en .test.ts: Vitest no lo corre)
/* Corpus de documentos hostiles DENTRO de los topes (spec §5.3, Task 4.6c): cada uno tiene 0 descartes en
   leerDocumento y combina las formas que ya dieron problemas (textos al tope, nombres casi iguales que
   solo difieren al final, muchos elementos, mensajes externos, decisiones con salidas lejanas). Todo lo
   que consume el documento tiene que procesar cada uno en menos de 1 s (corpus-tiempo.test.ts). */
import * as M from '@/lib/captura/modelo'
import type { Contacto, ProcesoDoc, TipoEvento } from '@/lib/captura/tipos'
import { TOPES } from '@/lib/captura/documento'
import { procesoHostil, procesoRealista } from './_procesos-grandes'

/** Un texto de `largo` caracteres que solo se distingue de sus hermanos al final (prefijo común). */
export function casiIgual(base: string, largo: number, i: number | string): string {
  const fin = ' ' + i
  return (base + ' ').repeat(Math.ceil(largo / (base.length + 1))).slice(0, largo - fin.length) + fin
}
const papeles: Contacto['papel'][] = ['', 'elabora', 'vobo', 'aprueba', 'informado']

export function corpusHostil(): [string, ProcesoDoc][] {
  const corpus: [string, ProcesoDoc][] = []

  // 1. Mensajes externos con nombres que solo difieren después del carácter 40 (C1 de la 2.ª re-revisión).
  {
    const d = procesoRealista(40)
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      a.eventos = Array.from({ length: TOPES.eventosPorActividad }, (_, j) => ({ ...M.nuevoEvento('mensaje', j % 2 ? 'antes' : 'despues'),
        id: 'e_' + i + '_' + j, externo: true, quien: 'Proveedor externo de servicios generales ' + (i * 50 + j), texto: casiIgual('Solicitud de cotización', 300, i * 50 + j) }))
    })
    corpus.push(['2000 mensajes a pools externos casi iguales', d])
  }
  // 2. Textos al tope (49 000) en todo lo que el narrador y el SIPOC comparan o deduplican.
  {
    const d = procesoRealista(80)
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      for (const c of ['receptor', 'entregable', 'entradas', 'apoyo', 'herramientas', 'documentos', 'responsable', 'departamento'] as const) a[c] = casiIgual(c, 49_000, i)
      a.frecuencia = casiIgual('Cada mes', 49_000, i % 3)
    })
    d.proveedores = Array.from({ length: 20 }, (_, i) => casiIgual('Proveedor', 49_000, i))
    d.resultados = Array.from({ length: 20 }, (_, i) => casiIgual('Resultado', 49_000, i))
    corpus.push(['80 actividades con textos de 49 000 casi iguales', d])
  }
  // 3. 500 actividades (el tope) con receptores, entregables y entradas de 8000 casi iguales.
  {
    const d = procesoRealista(TOPES.actividades)
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      a.receptor = casiIgual('Receptor', 8000, i); a.entregable = casiIgual('Entregable', 8000, i); a.entradas = casiIgual('Entrada', 8000, i)
    })
    corpus.push(['500 actividades con receptores de 8000', d])
  }
  // 4. 500 actividades con nombre, responsable (500 carriles), departamento y fases de nombres casi iguales.
  {
    const d = procesoRealista(TOPES.actividades)
    const m = d.versiones.asis
    Object.values(m.actividades).forEach((a, i) => {
      a.nombre = casiIgual('Revisar la conciliación', 1000, i); a.responsable = casiIgual('Analista contable senior', 1000, i)
      a.departamento = casiIgual('Contabilidad general', 1000, i)
    })
    m.fases.forEach((f, i) => { f.nombre = casiIgual('Fase de cierre contable', 1000, i) })
    corpus.push(['500 actividades con nombres y responsables casi iguales', d])
  }
  // 5. La ficha al tope: 1000 contactos, departamentos, proveedores, resultados, referencias, sesiones y preguntas.
  {
    const d = procesoRealista(35)
    const n = TOPES.lista
    d.participantes = Array.from({ length: n }, (_, i) => ({ id: 'u_' + i, num: i + 1, nombre: casiIgual('Persona', 2000, i), rol: casiIgual('Cargo', 2000, i),
      departamento: casiIgual('Área', 2000, i), correo: 'p' + i + '@ejemplo.co', papel: papeles[i % papeles.length], verif: 'ABCD' }))
    d.numSiguiente = n + 1
    d.departamentos = Array.from({ length: n }, (_, i) => casiIgual('Departamento', 2000, i))
    d.proveedores = Array.from({ length: n }, (_, i) => casiIgual('Proveedor', 2000, i))
    d.resultados = Array.from({ length: n }, (_, i) => casiIgual('Resultado', 2000, i))
    d.referencias = Array.from({ length: n }, (_, i) => ({ id: 'r_' + i, codigo: casiIgual('PR', 200, i), nombre: casiIgual('Referencia', 2000, i), tipo: 'interna', enlace: null }))
    d.sesiones = Array.from({ length: n }, (_, i) => ({ id: 's_' + i, fecha: '2026-11-01', participantes: ['u_' + i], notas: casiIgual('Notas', 2000, i) }))
    d.preguntas = Array.from({ length: n }, (_, i) => ({ id: 'q_' + i, texto: casiIgual('Pregunta', 2000, i), origen: 'a_0001', resuelta: i % 2 === 0, fecha: '2026-11-01' }))
    corpus.push(['ficha al tope (1000 de cada lista)', d])
  }
  // 6. Formatos al tope: 500 actividades × 50 formatos de nombres y códigos casi iguales.
  {
    const d = procesoRealista(TOPES.actividades)
    Object.values(d.versiones.asis.actividades).forEach((a, i) => {
      a.formatos = Array.from({ length: TOPES.formatosPorActividad }, (_, j) => M.nuevoFormato({ id: 'fm_' + i + '_' + j,
        nombre: casiIgual('Formato de conciliación', 200, (i * 7 + j) % 3000), codigo: casiIgual('FT-CON', 60, (i * 7 + j) % 3000), version: '1' }))
    })
    corpus.push(['25 000 formatos casi iguales', d])
  }
  // 7. Todo al tope para el diagrama: 500 carriles, 2000 eventos, 500 decisiones de 20 salidas lejanas.
  corpus.push(['diagrama al tope', procesoHostil({ actividades: TOPES.actividades, eventosPorActividad: 4, decisiones: TOPES.decisiones, salidasPorDecision: TOPES.salidasPorDecision, roles: TOPES.actividades, actividadesPorFase: 1 })])
  // 8. Decisiones con preguntas y condiciones largas casi iguales, y eventos con textos al tope.
  {
    const d = procesoHostil({ actividades: TOPES.actividades, eventosPorActividad: 4, decisiones: TOPES.decisiones, salidasPorDecision: TOPES.salidasPorDecision, roles: 50 })
    const m = d.versiones.asis
    m.decisiones.forEach((x, i) => { x.pregunta = casiIgual('¿Cuadra el saldo?', 2000, i); x.salidas.forEach((s, j) => { s.condicion = casiIgual('Sí, cuadra', 1000, i * 20 + j) }) })
    const tipos: TipoEvento[] = ['condicion', 'fecha', 'hito', 'aviso']
    Object.values(m.actividades).forEach((a, i) => a.eventos.forEach((e, j) => { e.tipo = tipos[j % 4]; e.texto = casiIgual('Espera', 4000, i * 4 + j); e.quien = casiIgual('Externo', 2000, i) }))
    corpus.push(['decisiones y eventos con textos largos casi iguales', d])
  }
  // 9. Todo usa todo: cada actividad usa (en sus entradas) lo que entregan todas las demás.
  corpus.push(['500 actividades que usan lo que entregan todas', todoUsaTodo()])
  return corpus
}

/** 500 actividades: cada una entrega «Informe i» y en sus entradas usa los informes de todas. */
export function todoUsaTodo(): ProcesoDoc {
  const d = procesoRealista(TOPES.actividades)
  const acts = Object.values(d.versiones.asis.actividades)
  const todos = acts.map((_, i) => 'Informe ' + i).join(', ')
  acts.forEach((a, i) => { a.entregable = 'Informe ' + i; a.entradas = todos })
  return d
}
