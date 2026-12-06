'use client'

/* La pestaña Resumen. Port de `TabResumen` (reference/captura/prototipo/src/tabs.jsx:23-176) con los
   cambios de la Task 4.7a:
   - La columna Código usa `codigoContacto(prefijo, c)`: el prefijo es una columna del proceso.
   - «+ Contacto» usa `nuevoContacto(doc)` y sube `numSiguiente` en el mismo `cambiar` (solo crece).
   - Fuera los botones de la IA (`abrirModal`, `iaDisponible`) y los campos del remitente.
   - Secciones nuevas: **Vínculos** (cliente y A3, columnas: fuera de `cambiar` y del deshacer) y el
     **Prefijo del código**, que sube el rev y va por `cola.exclusivo` (lo hace el editor).
   - Topes del documento (spec §5.3, `TOPES`): cada campo lleva `maxLength` (Entrada lo pone por defecto)
     y cada «agregar» se apaga al llegar al tope de cantidad. Una lista escrita en un campo (resultados,
     proveedores, departamentos) se queda en el tope y lo avisa.
   - Los campos de texto de la ficha guardan '' y no null al vaciarse: el documento (tipos.ts y el lector
     de documento.ts) los tiene como `string`, y un null daba `estructura` al guardar.
   - Los cambios a un contacto, una referencia, una sesión o una pregunta buscan su elemento por id, no por
     la posición del render: si la lista cambió entre medias (un conflicto), no se escribe en otro.
   - El correo inválido lleva `aria-invalid` y `aria-describedby`; la nueva pregunta, un nombre accesible.
   - La fecha de una sesión nueva es la de hoy en Bogotá, no en UTC.
   - Vínculos y Prefijo no sueltan el foco mientras viaja la acción (aria-disabled/readOnly, no `disabled`),
     su error queda ligado al control (aria-invalid + aria-describedby) y, con el teclado, el selector se
     confirma con Enter o al salir (las flechas no escriben valores intermedios).
   Task 7.4 (spec §6.9): con la versión en cambios, la sección «Cambios pedidos en la aprobación» enseña los
   comentarios de la última solicitud (quién, cuándo y qué; solo lectura). «Copiar a preguntas» los pasa a `preguntas`
   con el texto del prototipo (aprobacion.js:85), en un `cambiar` normal (se guarda y se deshace), sin repetir los que
   ya estén; ya copiados, o sin sitio para todos, se apaga con su motivo (aria-disabled, sin soltar el foco). Se llega
   a ella desde el aviso de la pestaña Aprobación (`ir('resumen', null, { ancla })`), con el foco en su título.
   Task 7.4b (§6.9 enmendado): la sección es el historial. Cada ronda de la versión que terminó en cambios es un grupo
   (`role="group"` con su título «Ronda N · fecha»), la más reciente primero, con su propio «Copiar a preguntas»; se ve
   en cualquier estado de la versión, también reenviada o aprobada. */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Boton } from '@/components/kaze'
import { ahora, avisos, fechaCorta, nuevoContacto, porPreguntar, tieneValor, uid, TIPOS_INICIO, TIPOS_REFERENCIA } from '@/lib/captura/modelo'
import { copiarAPreguntas, motivoCopiar, porCopiar, rondasConCambios, type RondaCambios } from '@/lib/captura/cambios-pedidos'
import { PAPELES, codigoContacto, correoValido } from '@/lib/captura/aprobacion'
import { TOPES } from '@/lib/captura/documento'
import { listaDeTexto, topesResumen } from '@/lib/captura/editor'
import { diaDelNegocio } from '@/lib/data/metrics'
import type { Contacto, Papel, ProcesoVista, Referencia } from '@/lib/captura/tipos'
import type { ComunPestana, Vinculos } from '../editor'
import { apagadoPorTope, BotonTope, cx, Campo, Entrada, NotaTope } from './ui'

const NIVEL: Record<string, string> = { alerta: 'Revisar', info: 'Falta', ia: 'IA' }

type TextoFicha = 'nombre' | 'dueno' | 'objetivo' | 'disparador' | 'alcance' | 'exclusiones' | 'cliente'
type ListaFicha = 'resultados' | 'proveedores' | 'departamentos'
const texto = (v: unknown): string => (v == null ? '' : String(v))
const textoONulo = (v: unknown): string | null => (v == null ? null : String(v))
const TOPE_LISTA = 'Hasta ' + TOPES.lista
const TOPE_PARTICIPANTES = 'Hasta ' + TOPES.listaInterna + ' participantes por sesión'

export function TabResumen({
  proc, modelo, version, cambiar, ir, revision, avisar, clientes, proyectos, solicitudes, focoAncla,
  prefijo, haySolicitudes, vinculos, cambiarVinculos, cambiarPrefijo,
}: ComunPestana) {
  const set = (campo: TextoFicha, etiqueta: string) => (v: unknown) => cambiar('Editó ' + etiqueta, p => { p[campo] = texto(v) }, { ficha: true })
  const setLista = (campo: ListaFicha, etiqueta: string, rotulo: string) => (v: unknown) => {
    const { items, recortada } = listaDeTexto(v)
    if (recortada) avisar('«' + rotulo + '» admite hasta ' + TOPES.lista + ': se guardaron los primeros.')
    cambiar('Editó ' + etiqueta, p => { p[campo] = items }, { ficha: true })
  }
  const av = avisos(proc, modelo)
  const faltan = porPreguntar(modelo)
  const [nuevaP, setNuevaP] = useState('')
  const abiertas = (proc.preguntas || []).filter(q => !q.resuelta)
  const lleno = topesResumen(proc)
  const errores = revision.tipo === 'lista' ? revision.resultado.errores : []

  // Cambios pedidos en la aprobación (Task 7.4): el historial de las rondas (Task 7.4b).
  const rondas = rondasConCambios(solicitudes, version, modelo.numero)
  const motivoDe = (r: RondaCambios) => motivoCopiar(porCopiar(r.cambios, proc.preguntas || []), (proc.preguntas || []).length)
  const tituloCambios = useRef<HTMLHeadingElement>(null)
  // Se llegó con `ir(…, { ancla })`: el foco, a su título; si la sección no está (la lista aún no la trae), a la pestaña.
  useEffect(() => {
    if (focoAncla !== 'cambios-pedidos') return
    ;(tituloCambios.current ?? document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]'))?.focus()
  }, [focoAncla])
  const copiarCambios = (r: RondaCambios) => {
    if (motivoDe(r)) return
    // Contra el documento de ahora (no el del render): todas o ninguna, sin repetir (fix round 1 de la 7.2–7.4, C-m3). Si
    // no copia, el cambio se rechaza con su motivo (ni paso en el deshacer, ni guardado) y no se dice que pasaron.
    let motivo: string | null = null
    const entro = cambiar('Copió los cambios pedidos a las preguntas', p => {
      motivo = copiarAPreguntas(p.preguntas, r.cambios, texto => ({ id: uid('q'), texto, origen: 'aprobacion', resuelta: false, fecha: ahora() }))
    }, { ficha: true, rechazar: () => motivo })
    if (entro) avisar('Los cambios pedidos pasaron a las preguntas.')
  }

  const contacto = (p: ProcesoVista, id: string): Contacto | undefined => p.participantes.find(x => x.id === id)
  const referencia = (p: ProcesoVista, id: string): Referencia | undefined => p.referencias.find(x => x.id === id)

  return (
    <div className="dos-col">
      <div className="col-main">
        <section className="tarjeta">
          <h2 className="tarjeta__t">Ficha del proceso</h2>
          <div className="rejilla-2">
            <Campo id="f-nombre" etiqueta="Nombre" modo="texto" tri={false} valor={proc.nombre} onCommit={set('nombre', 'el nombre')} />
            <Campo id="f-dueno" etiqueta="Dueño del proceso" valor={proc.dueno || null} onCommit={set('dueno', 'el dueño')} ayuda="Aprueba la versión final." />
            <Campo id="f-obj" etiqueta="Objetivo" como="textarea" rows={3} valor={proc.objetivo || null} onCommit={set('objetivo', 'el objetivo')} />
            <Campo id="f-disp" etiqueta="Evento que lo inicia" valor={proc.disparador || null} onCommit={set('disparador', 'el disparador')} ayuda="Será el evento de inicio del diagrama." />
            <div className="campo"><label className="campo__rot" htmlFor="f-ini">Cómo inicia</label>
              <select id="f-ini" className="kz-input" value={(proc.inicio && proc.inicio.tipo) || 'ninguno'}
                onChange={e => { const tipo = e.target.value as ProcesoVista['inicio']['tipo']; cambiar('Editó cómo inicia el proceso', p => { p.inicio = { ...p.inicio, tipo } }, { ficha: true }) }}>
                {TIPOS_INICIO.map(t => <option key={t[0]} value={t[0]}>{t[1]}</option>)}</select>
              <p className="campo__ayuda">Cambia el símbolo del inicio: programado lleva reloj; una solicitud, sobre.</p></div>
            {proc.inicio && proc.inicio.tipo && proc.inicio.tipo !== 'ninguno' && (
              <Campo id="f-inid" etiqueta={proc.inicio.tipo === 'tiempo' ? '¿Cada cuánto o cuándo?' : proc.inicio.tipo === 'mensaje' ? '¿Qué llega y de quién?' : '¿Qué condición?'} modo="texto" tri={false}
                valor={proc.inicio.detalle || null} onCommit={v => cambiar('Editó cómo inicia el proceso', p => { p.inicio = { ...p.inicio, detalle: textoONulo(v) } }, { ficha: true })}
                ayuda={proc.inicio.tipo === 'tiempo' ? '«Cada mes, el tercer día hábil».' : proc.inicio.tipo === 'mensaje' ? '«Solicitud del cliente por correo».' : '«El saldo supera el tope».'} />
            )}
            <Campo id="f-alc" etiqueta="Alcance" como="textarea" rows={2} valor={proc.alcance || null} onCommit={set('alcance', 'el alcance')} />
            <Campo id="f-exc" etiqueta="Exclusiones" como="textarea" rows={2} valor={proc.exclusiones || null} onCommit={set('exclusiones', 'las exclusiones')} />
            <Campo id="f-res" etiqueta="Resultados posibles" como="textarea" rows={2} modo="texto" tri={false} valor={(proc.resultados || []).join('\n') || null} onCommit={setLista('resultados', 'los resultados', 'Resultados posibles')} ayuda="Uno por línea: nombran los eventos de fin." />
            <div className="campo">
              <Campo id="f-cli" etiqueta="Cliente o receptor del resultado" valor={proc.cliente || null} onCommit={set('cliente', 'el cliente')} />
              <label className="check"><input id="f-cliext" type="checkbox" checked={!!proc.clienteExterno} onChange={e => { const externo = e.target.checked; cambiar('Editó el cliente', p => { p.clienteExterno = externo }, { ficha: true }) }} /> Es externo (otra organización)</label>
            </div>
            <Campo id="f-prov" etiqueta="Proveedores" modo="texto" tri={false} valor={(proc.proveedores || []).join(', ') || null} onCommit={setLista('proveedores', 'los proveedores', 'Proveedores')} ayuda="Quién entrega las entradas del proceso, separados por comas. Van en el SIPOC del documento." />
            <Campo id="f-dep" etiqueta="Departamentos" modo="texto" tri={false} valor={(proc.departamentos || []).join(', ') || null} onCommit={setLista('departamentos', 'los departamentos', 'Departamentos')} ayuda="Separados por comas." />
            <Campo id="f-cod" etiqueta="Código del documento" modo="texto" tri={false} valor={proc.codigoDoc || null} onCommit={v => cambiar('Editó el código del documento', p => { p.codigoDoc = textoONulo(v) }, { ficha: true })} ayuda="Va en la portada y el pie del documento Word." />
          </div>
        </section>

        <SeccionVinculos vinculos={vinculos} clientes={clientes} proyectos={proyectos} cambiarVinculos={cambiarVinculos} />

        <section className="tarjeta">
          <div className="tarjeta__cab"><h2 className="tarjeta__t">Referencias</h2>
            <BotonTope tamano="sm" tope={lleno.referencia ? TOPE_LISTA + ' referencias' : null}
              onClick={() => cambiar('Agregó una referencia', p => { p.referencias = (p.referencias || []).concat([{ id: uid('r'), codigo: null, nombre: '', tipo: 'interna', enlace: null }]) }, { ficha: true })}>+ Referencia</BotonTope></div>
          {(proc.referencias || []).length === 0 && <p className="vacio">Normas, políticas, procedimientos relacionados o leyes que aplican. Van en la tabla de referencias del documento.</p>}
          {(proc.referencias || []).length > 0 && (
            <div className="tabla-scroll"><table className="lista-simple refs">
              <thead><tr><th>Código</th><th>Referencia</th><th>Tipo</th><th>Enlace</th><th><span className="kz-sr">Acciones</span></th></tr></thead>
              <tbody>{proc.referencias.map(r => {
                const setR = (et: string, f: (x: Referencia) => void) => cambiar('Editó ' + et + ' de una referencia', p => { const x = referencia(p, r.id); if (x) f(x) }, { ficha: true })
                return (
                  <tr key={r.id}>
                    <td className="refs__cod"><Entrada id={'rf-c-' + r.id} aria-label="Código" className="kz-input" valor={r.codigo || null} onCommit={v => setR('el código', x => { x.codigo = textoONulo(v) })} placeholder="PO-CON-01" /></td>
                    <td><Entrada id={'rf-n-' + r.id} aria-label="Referencia" className="kz-input" valor={r.nombre || null} onCommit={v => setR('el nombre', x => { x.nombre = texto(v) })} placeholder="Política de conciliaciones" /></td>
                    <td><select id={'rf-t-' + r.id} aria-label="Tipo" className="kz-input" value={r.tipo || 'interna'} onChange={e => { const tipo = e.target.value as Referencia['tipo']; setR('el tipo', x => { x.tipo = tipo }) }}>{TIPOS_REFERENCIA.map(t => <option key={t[0]} value={t[0]}>{t[1]}</option>)}</select></td>
                    <td><Entrada id={'rf-e-' + r.id} aria-label="Enlace" className="kz-input" valor={r.enlace || null} onCommit={v => setR('el enlace', x => { x.enlace = textoONulo(v) })} placeholder="https://…" /></td>
                    <td><button type="button" className="kz-link" onClick={() => cambiar('Quitó una referencia', p => { p.referencias = p.referencias.filter(x => x.id !== r.id) }, { ficha: true })}>Quitar</button></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
        </section>

        <section className="tarjeta" aria-labelledby="t-contactos">
          <div className="tarjeta__cab"><h2 className="tarjeta__t" id="t-contactos">Contactos y RACI</h2>
            <BotonTope tamano="sm" tope={lleno.contacto ? TOPE_LISTA + ' contactos' : null}
              onClick={() => cambiar('Agregó un contacto', p => { p.participantes.push(nuevoContacto(p)); p.numSiguiente++ }, { ficha: true })}>+ Contacto</BotonTope></div>
          <p className="texto contactos__ayuda">Quienes participan en las entrevistas y en la aprobación. El papel arma el flujo: <b>da visto bueno</b> (C) revisa por su área, <b>aprueba</b> (A) firma al final, <b>informado</b> (I) recibe la versión aprobada y <b>elabora</b> (R) documenta el proceso. El código identifica a cada persona cuando responde.</p>
          <CampoPrefijo prefijo={prefijo} haySolicitudes={haySolicitudes} cambiarPrefijo={cambiarPrefijo} />
          {(proc.participantes || []).length === 0 && <p className="vacio">Aún no hay contactos. Agrega a quienes entrevistas y a quienes aprueban.</p>}
          {(proc.participantes || []).length > 0 && (
            <div className="tabla-scroll"><table className="lista-simple contactos">
              <thead><tr><th>Nombre</th><th>Cargo</th><th>Área</th><th>Correo</th><th>Papel</th><th>Código</th><th><span className="kz-sr">Acciones</span></th></tr></thead>
              <tbody>{proc.participantes.map(u => {
                const setC = (et: string, f: (x: Contacto) => void) => cambiar('Editó ' + et + ' de un contacto', p => { const x = contacto(p, u.id); if (x) f(x) }, { ficha: true })
                const malCorreo = tieneValor(u.correo) && !correoValido(u.correo)
                const idError = 'pt-' + u.id + '-correo-error'
                return (
                  <tr key={u.id}>
                    <td><Entrada id={'pt-' + u.id + '-nombre'} aria-label="Nombre" className="kz-input" valor={u.nombre || null} onCommit={v => setC('el nombre', x => { x.nombre = texto(v) })} placeholder="Nombre y apellido" /></td>
                    <td><Entrada id={'pt-' + u.id + '-rol'} aria-label="Cargo" className="kz-input" valor={u.rol || null} onCommit={v => setC('el cargo', x => { x.rol = texto(v) })} placeholder="Jefe de contabilidad" /></td>
                    <td><Entrada id={'pt-' + u.id + '-departamento'} aria-label="Área" className="kz-input" valor={u.departamento || null} onCommit={v => setC('el área', x => { x.departamento = texto(v) })} placeholder="Contabilidad" /></td>
                    <td><Entrada id={'pt-' + u.id + '-correo'} aria-label="Correo" className={cx('kz-input', malCorreo && 'kz-input--error')}
                      aria-invalid={malCorreo || undefined} aria-describedby={malCorreo ? idError : undefined}
                      valor={u.correo || null} onCommit={v => setC('el correo', x => { x.correo = v ? String(v).trim() : '' })} placeholder="nombre@empresa.co" />
                      {malCorreo && <span className="contactos__error" id={idError}>Revisa el correo</span>}</td>
                    <td><select id={'pt-' + u.id + '-papel'} aria-label="Papel en la aprobación" className="kz-input" value={u.papel || ''} onChange={e => { const papel = e.target.value as Papel; setC('el papel', x => { x.papel = papel }) }}>
                      {PAPELES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></td>
                    <td className="contactos__cod"><code>{codigoContacto(prefijo, u)}</code></td>
                    <td><button type="button" className="kz-link" onClick={() => cambiar('Quitó un contacto', p => { p.participantes = p.participantes.filter(x => x.id !== u.id) }, { ficha: true })}>Quitar</button></td>
                  </tr>
                )
              })}</tbody>
            </table></div>
          )}
        </section>

        <section className="tarjeta">
          <div className="tarjeta__cab"><h2 className="tarjeta__t">Sesiones de entrevista</h2>
            <BotonTope tamano="sm" tope={lleno.sesion ? TOPE_LISTA + ' sesiones' : null}
              onClick={() => { const fecha = diaDelNegocio(new Date()); cambiar('Agregó una sesión', p => { p.sesiones.push({ id: uid('s'), fecha, participantes: [], notas: '' }) }, { ficha: true }) }}>+ Sesión</BotonTope></div>
          {(proc.sesiones || []).length === 0 && <p className="vacio">Registra cada entrevista con su fecha, quién participó y tus notas.</p>}
          {(proc.sesiones || []).map(s => {
            const setS = (et: string, f: (x: ProcesoVista['sesiones'][number]) => void) => cambiar(et, p => { const x = p.sesiones.find(y => y.id === s.id); if (x) f(x) }, { ficha: true })
            const llenaS = (s.participantes || []).length >= TOPES.listaInterna
            return (
              <article key={s.id} className="sesion">
                <div className="sesion__cab">
                  <input id={'se-f-' + s.id} type="date" className="kz-input sesion__fecha" aria-label="Fecha de la sesión" value={s.fecha || ''} onChange={e => { const fecha = e.target.value; setS('Editó la fecha de una sesión', x => { x.fecha = fecha }) }} />
                  <div className="chips" role="group" aria-label="Participantes de la sesión">
                    {(proc.participantes || []).filter(u => u.nombre).map(u => {
                      const on = (s.participantes || []).indexOf(u.id) >= 0
                      const tope = !on && llenaS ? TOPE_PARTICIPANTES : null
                      return <button key={u.id} type="button" className="chip-sel" aria-pressed={on} {...apagadoPorTope(tope, 'se-tope-' + s.id)}
                        onClick={() => { if (!tope) setS('Editó los participantes de una sesión', x => { const l = x.participantes; const j = l.indexOf(u.id); if (j >= 0) l.splice(j, 1); else l.push(u.id) }) }}>{u.nombre}</button>
                    })}
                    <NotaTope id={'se-tope-' + s.id} motivo={llenaS ? TOPE_PARTICIPANTES : null} />
                  </div>
                </div>
                <Entrada id={'se-n-' + s.id} como="textarea" rows={5} className="kz-input kz-input--area" aria-label="Notas de la sesión" placeholder="Notas de la entrevista: qué se hace, quién, con qué, qué se entrega, qué pasa cuando algo falla…" valor={s.notas || null} onCommit={v => setS('Editó las notas de una sesión', x => { x.notas = texto(v) })} />
                <div className="kz-row">
                  <button type="button" className="kz-link" onClick={() => cambiar('Quitó una sesión', p => { p.sesiones = p.sesiones.filter(x => x.id !== s.id) }, { ficha: true })}>Quitar sesión</button>
                </div>
              </article>
            )
          })}
        </section>
      </div>

      <aside className="col-lado">
        {rondas.length > 0 && (
          <section className="tarjeta" aria-labelledby="t-cambios">
            <h2 className="tarjeta__t" id="t-cambios" tabIndex={-1} ref={tituloCambios}>Cambios pedidos en la aprobación</h2>
            {rondas.map(r => {
              const motivo = motivoDe(r)
              const idMotivo = 'f-cambios-motivo-' + r.id
              return (
                <div key={r.id} className="cambios-ronda" role="group" aria-labelledby={'t-ronda-' + r.id}>
                  <h3 className="cambios-ronda__t" id={'t-ronda-' + r.id}>Ronda {r.ronda}{r.dia && ' · ' + fechaCorta(r.dia)}</h3>
                  <ul className="cambios-ped">
                    {r.cambios.map(c => (
                      <li key={c.id}>
                        <b>{c.nombre}</b>{c.cargo ? ' (' + c.cargo + ')' : ''}{c.dia && <span className="preguntas__o"> · {fechaCorta(c.dia)}</span>}
                        <p className="cambios-ped__c">{c.comentario?.trim() ? c.comentario : 'Cambios sin detallar.'}</p>
                      </li>
                    ))}
                  </ul>
                  <div className="kz-row">
                    <Boton tamano="sm" {...apagadoPorTope(motivo, idMotivo)} onClick={() => copiarCambios(r)}>Copiar a preguntas</Boton>
                    {motivo && <span className="nota" id={idMotivo}>{motivo}</span>}
                  </div>
                </div>
              )
            })}
          </section>
        )}
        <section className="tarjeta">
          <h2 className="tarjeta__t">Revisión</h2>
          {errores.length > 0 && (
            <p className="revd-res"><button type="button" className="avisos__t" onClick={() => ir('diagrama')}><b>El diagrama tiene {errores.length === 1 ? 'un error' : errores.length + ' errores'}:</b> mientras no se corrijan, el proceso no se puede exportar.</button></p>
          )}
          {/* Un fallo del cálculo no es «nada pendiente» (revisión de la 4.7b). Copy nuevo, sin prototipo. */}
          {revision.tipo === 'fallo' && <p className="revd-res"><b>No se pudo revisar el diagrama.</b></p>}
          {av.length === 0 && revision.tipo !== 'fallo' && errores.length === 0 ? <p className="vacio">Nada pendiente en esta versión.</p> : av.length === 0 ? null : (
            <ul className="avisos">{av.map((a, i) => (
              <li key={i} className={'avisos__i avisos__i--' + a.nivel}><span className="avisos__n">{NIVEL[a.nivel]}</span><button type="button" className="avisos__t" onClick={() => ir(a.tab, a.sub, { clave: a.clave, fase: a.fase })}>{a.texto}</button></li>
            ))}</ul>
          )}
        </section>
        <section className="tarjeta">
          <h2 className="tarjeta__t">Preguntas para la próxima sesión</h2>
          {abiertas.length === 0 && faltan.length === 0 && <p className="vacio">No hay preguntas abiertas.</p>}
          <ul className="preguntas">
            {(proc.preguntas || []).map(q => q.resuelta ? null : (
              <li key={q.id}><label className="check"><input type="checkbox" onChange={() => cambiar('Resolvió una pregunta', p => { const x = p.preguntas.find(y => y.id === q.id); if (x) x.resuelta = true }, { ficha: true })} /> <span>{q.texto}</span></label>{q.origen && <span className="preguntas__o">{q.origen === 'aprobacion' ? 'Aprobación' : q.origen === 'ia' ? 'IA' : ''}</span>}</li>
            ))}
            {faltan.map(f => (
              <li key={f.clave} className="preguntas__dato"><button type="button" className="avisos__t" onClick={() => ir('actividades', 'caracterizar', { clave: f.clave })}><b className="cod">{f.codigo || 'Sin número'}</b> {f.nombre}{f.faltan.length ? ': falta ' + f.faltan.join(', ') : ': marcada como pregunta abierta'}</button></li>
            ))}
          </ul>
          <form className="kz-row" onSubmit={e => { e.preventDefault(); const t = nuevaP.trim(); if (!t || lleno.pregunta) return; cambiar('Agregó una pregunta', p => { p.preguntas.push({ id: uid('q'), texto: t, origen: 'manual', resuelta: false, fecha: ahora() }) }, { ficha: true }); setNuevaP('') }}>
            <input id="nueva-pregunta" className="kz-input" style={{ flex: 1, minWidth: 0 }} aria-label="Nueva pregunta" placeholder="Nueva pregunta…" maxLength={TOPES.texto} value={nuevaP} onChange={e => setNuevaP(e.target.value)} />
            <BotonTope tamano="sm" type="submit" tope={lleno.pregunta ? TOPE_LISTA + ' preguntas' : null}>Agregar</BotonTope>
          </form>
        </section>
      </aside>
    </div>
  )
}

/* ---------- Vínculos (§5.5): columnas del proceso, no documento ---------- */

type CampoVinculo = 'cliente' | 'a3'
const ID_ERROR_VINCULOS = 'f-vinculos-error'

function SeccionVinculos({ vinculos, clientes, proyectos, cambiarVinculos }: Pick<ComunPestana, 'vinculos' | 'clientes' | 'proyectos' | 'cambiarVinculos'>) {
  // Lo elegido y aún sin confirmar, o lo que está viajando; null = lo guardado. Si la acción falla, vuelve
  // a lo guardado y se dice por qué, ligado al selector que se cambió.
  const [borrador, setBorrador] = useState<Vinculos | null>(null)
  const [enVuelo, setEnVuelo] = useState(false)
  const [error, setError] = useState<{ texto: string; campo: CampoVinculo } | null>(null)
  const vuelo = useRef(false)
  // Con el teclado (las flechas de un selector cerrado disparan `change` en cada pulsación en Windows), lo
  // elegido se confirma con Enter o al salir; con el ratón o el dedo, al elegir. Así recorrer la lista no
  // escribe un cliente intermedio, que además vaciaría el A3.
  const conTeclado = useRef(false)
  const v = borrador ?? vinculos
  // Solo los A3 del cliente: cambiar de cliente vacía el A3 (el par se escribe entero, §5.5).
  const delCliente = proyectos.filter(p => p.clientId === v.clientId)
  const confirmar = (campo: CampoVinculo, nuevo: Vinculos | null) => {
    if (vuelo.current || !nuevo) return
    if (nuevo.clientId === vinculos.clientId && nuevo.projectId === vinculos.projectId) { setBorrador(null); return }
    vuelo.current = true
    setBorrador(nuevo); setEnVuelo(true); setError(null)
    // Sin try/catch: lo esperable vuelve como texto; la navegación de una sesión caducada (o cualquier otro
    // rechazo) se propaga, y el `finally` solo libera los selectores.
    void cambiarVinculos(nuevo)
      .then(e => { if (e) setError({ texto: e, campo }) })
      .finally(() => { vuelo.current = false; setEnVuelo(false); setBorrador(null) })
  }
  const elegir = (campo: CampoVinculo, nuevo: Vinculos) => {
    if (vuelo.current) return   // mientras viaja, los selectores no cambian (aria-disabled, sin perder el foco)
    if (conTeclado.current) setBorrador(nuevo)
    else confirmar(campo, nuevo)
  }
  // Manejadores de evento, no un objeto armado en el render: así nada lee las refs al pintar (react-hooks/refs).
  const alTecla = (campo: CampoVinculo, e: KeyboardEvent<HTMLSelectElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); confirmar(campo, borrador) } else conTeclado.current = true
  }
  const alPuntero = () => { conTeclado.current = false }
  const alSalir = (campo: CampoVinculo) => { conTeclado.current = false; confirmar(campo, borrador) }
  const ligado = (campo: CampoVinculo) => error?.campo === campo
  return (
    <section className="tarjeta" aria-labelledby="t-vinculos" aria-busy={enVuelo || undefined}>
      <h2 className="tarjeta__t" id="t-vinculos">Vínculos</h2>
      <div className="rejilla-2">
        <div className="campo"><label className="campo__rot" htmlFor="f-vcli">Cliente</label>
          <select id="f-vcli" className="kz-input" value={v.clientId} aria-disabled={enVuelo || undefined}
            aria-invalid={ligado('cliente') || undefined} aria-describedby={ligado('cliente') ? ID_ERROR_VINCULOS : undefined}
            onChange={e => { const clientId = e.target.value
              // Volver (con las flechas) al cliente guardado no es cambiarlo: conserva su A3.
              elegir('cliente', { clientId, projectId: clientId === vinculos.clientId ? vinculos.projectId : null }) }}
            onKeyDown={e => alTecla('cliente', e)} onPointerDown={alPuntero} onBlur={() => alSalir('cliente')}>
            {clientes.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select></div>
        <div className="campo"><label className="campo__rot" htmlFor="f-va3">Proyecto A3</label>
          <select id="f-va3" className="kz-input" value={v.projectId ?? ''} aria-disabled={enVuelo || undefined}
            aria-invalid={ligado('a3') || undefined} aria-describedby={'f-va3-ayuda' + (ligado('a3') ? ' ' + ID_ERROR_VINCULOS : '')}
            onChange={e => elegir('a3', { clientId: v.clientId, projectId: e.target.value || null })}
            onKeyDown={e => alTecla('a3', e)} onPointerDown={alPuntero} onBlur={() => alSalir('a3')}>
            <option value="">Sin proyecto A3</option>
            {delCliente.map(p => <option key={p.id} value={p.id}>{p.code} · {p.titulo}</option>)}
          </select>
          <p className="campo__ayuda" id="f-va3-ayuda">Solo los A3 del cliente. Cambiar el cliente quita el A3.</p></div>
      </div>
      {error && <p className="contactos__error" id={ID_ERROR_VINCULOS} role="alert">{error.texto}</p>}
    </section>
  )
}

/* ---------- Prefijo del código (§5.6) ---------- */

function CampoPrefijo({ prefijo, haySolicitudes, cambiarPrefijo }: Pick<ComunPestana, 'prefijo' | 'haySolicitudes' | 'cambiarPrefijo'>) {
  const [borrador, setBorrador] = useState(prefijo)
  const [enVuelo, setEnVuelo] = useState(false)
  const vuelo = useRef(false)
  const [error, setError] = useState('')
  // El borrador sigue al prefijo guardado cuando este cambia (el propio cambio, una recarga).
  const [visto, setVisto] = useState(prefijo)
  if (visto !== prefijo) { setVisto(prefijo); setBorrador(prefijo) }
  const fijo = haySolicitudes
  const sinCambio = borrador.trim().toUpperCase() === prefijo
  const enviar = () => {
    if (fijo || vuelo.current || sinCambio) return
    vuelo.current = true
    setEnVuelo(true)
    setError('')
    // Sin try/catch: lo esperable vuelve como resultado; la navegación de una sesión caducada (o cualquier
    // otro rechazo) se propaga, y el `finally` solo libera el campo.
    void cambiarPrefijo(borrador)
      .then(r => { if (!r.ok) setError(r.error) })
      .finally(() => { vuelo.current = false; setEnVuelo(false) })
  }
  // Mientras viaja (o sin nada que cambiar), el campo y el botón se apagan sin `disabled`: no sueltan el
  // foco. Solo «fijo» los deshabilita de verdad.
  return (
    <div className="campo">
      <form className="kz-row" onSubmit={e => { e.preventDefault(); enviar() }}>
        <label className="campo__rot" htmlFor="f-prefijo">Prefijo del código</label>
        <input id="f-prefijo" className="kz-input" style={{ width: '6em' }} maxLength={4} autoComplete="off" spellCheck={false}
          value={borrador} disabled={fijo} readOnly={enVuelo} aria-disabled={enVuelo || undefined}
          aria-invalid={error ? true : undefined} aria-describedby={'f-prefijo-ayuda' + (error ? ' f-prefijo-error' : '')}
          onChange={e => { setBorrador(e.target.value); setError('') }} />
        <Boton tamano="sm" type="submit" disabled={fijo} aria-disabled={(!fijo && (enVuelo || sinCambio)) || undefined}>Cambiar prefijo</Boton>
      </form>
      <p className="campo__ayuda" id="f-prefijo-ayuda">{fijo ? 'Fijo desde el primer envío: los códigos ya salieron por correo.' : 'De 2 a 4 letras o números. Se puede cambiar hasta el primer envío a revisión.'}</p>
      {error && <p className="contactos__error" id="f-prefijo-error" role="alert">{error}</p>}
    </div>
  )
}
