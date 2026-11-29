'use client'

/* Actividades · 1 · Listar y agrupar. Port de `VistaListar` (reference/captura/prototipo/src/actividades.jsx:111-158)
   sin cambiar textos, orden ni comportamiento. Cambios:
   - Fuera «Desde notas · IA» (`iaDisponible`): la IA no está en esta fase.
   - Abrir una tarjeta es `ir('actividades', 'caracterizar', { clave })`, que marca la actividad y cambia de
     subvista (el prototipo hacía `setSeleccion` + `ir`: lo mismo).
   - Topes del documento (spec §5.3, Task 4.9): con `TOPES.actividades` actividades, «+ Agregar actividad» se
     apaga; con `TOPES.lista` fases, «+ Nueva fase» (lo dicen en su `title`). Si lo pegado en una columna no
     cabe entero, se agregan las primeras y se avisa nombrando la lista. Los textos del tablero llevan
     `maxLength` (lo pone el propio tablero). */
import { useMemo } from 'react'
import { Boton, TableroFases } from '@/components/kaze'
import { agregarActividades, aplicarTablero, eliminarActividad, fasesTablero, nuevaFase, secuencia } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { fasesLlenas, plural } from '@/lib/captura/fases'
import { actividadesLlenas, AVISO_TOPE_ACTIVIDADES, nombresQueCaben, TITULO_TOPE_ACTIVIDADES, usosDe } from '@/lib/captura/listar'
import type { ComunPestana } from '../editor'
import { Aviso } from './ui'

export function VistaListar({ modelo, version, bloq, cambiar, seleccion, setSeleccion, ir, abrirModal, avisar }: ComunPestana) {
  const fases = useMemo(() => fasesTablero(modelo), [modelo])
  const seq = secuencia(modelo)
  const n = seq.length
  const abrir = (clave: string) => ir('actividades', 'caracterizar', { clave })
  const primera = seleccion && modelo.actividades[seleccion] ? seleccion : n ? seq[0].clave : null
  const nombreDe = (clave: string) => modelo.actividades[clave]?.nombre || ''
  const nombreFase = (id: string) => (id === '__sin' ? 'Sin fase' : modelo.fases.find(f => f.id === id)?.nombre || '')
  const llenas = fasesLlenas(modelo.fases)
  return (
    <>
      <div className="barra">
        <p className="nota nota--barra">Primero todas, sin detalle: escribe cada actividad en su fase y ordénalas arrastrando. El orden —fases de izquierda a derecha, actividades de arriba abajo— es la secuencia y da el número.</p>
        <Boton tamano="sm" disabled={bloq} onClick={() => abrirModal({ tipo: 'pegar', destino: '__sin' })}>Pegar lista</Boton>
        <Boton tamano="sm" variante="primario" disabled={!primera} onClick={() => { if (primera) abrir(primera) }}>Caracterizar una por una →</Boton>
      </div>
      {n === 0 && !bloq && (
        <Aviso tono="info">
          {modelo.fases.length
            ? 'Escribe en «+ Agregar actividad» de cada fase y pulsa Enter: el cursor queda listo para la siguiente. Si pegas una lista, se crea una actividad por línea.'
            : '¿Ya conoces las etapas del proceso? Créalas con «+ Nueva fase». Si todavía no, escribe todo en «Sin fase» y agrúpalo después.'}
        </Aviso>
      )}
      <div className="tablero">
        <TableroFases key={version} fases={fases} compacto soloLectura={bloq} seleccionada={seleccion ?? undefined}
          llenoActividades={actividadesLlenas(modelo) ? TITULO_TOPE_ACTIVIDADES : null}
          llenoFases={llenas ? 'Hasta ' + TOPES.lista + ' fases' : null}
          onSeleccionar={abrir}
          onCambio={f => cambiar('Movió actividades en el tablero', (_p, m) => aplicarTablero(m, f), { tablero: true })}
          onAgregar={(faseId, todos) => {
            const { nombres, recortada } = nombresQueCaben(modelo, todos)
            if (recortada) avisar(AVISO_TOPE_ACTIVIDADES)
            if (!nombres.length) return
            cambiar(nombres.length === 1 ? 'Agregó «' + nombres[0] + '» en ' + nombreFase(faseId) : 'Agregó ' + nombres.length + ' actividades en ' + nombreFase(faseId),
              (_p, m) => { agregarActividades(m, faseId, nombres) }, { tablero: true })
          }}
          onRenombrar={(clave, nombre) => cambiar('Renombró «' + nombreDe(clave) + '»', (_p, m) => { const a = m.actividades[clave]; if (a) a.nombre = nombre }, { tablero: true })}
          onEliminar={clave => {
            const nombre = nombreDe(clave), usos = usosDe(modelo, clave)
            cambiar('Eliminó «' + nombre + '»', (_p, m) => eliminarActividad(m, clave), { tablero: true })
            if (seleccion === clave) setSeleccion(null)
            avisar('Eliminada «' + nombre + '»' + (usos ? '; ' + plural(usos, 'decisión pasa', 'decisiones pasan') + ' a Revisar' : '') + '. Ctrl+Z la recupera.')
          }}
          onNuevaFase={nombre => { if (!llenas) cambiar('Agregó la fase «' + nombre + '»', (_p, m) => { nuevaFase(m, nombre) }, { tablero: true }) }}
          onRenombrarFase={(id, nombre) => cambiar('Renombró la fase «' + nombreFase(id) + '»', (_p, m) => { const f = m.fases.find(x => x.id === id); if (f) f.nombre = nombre }, { tablero: true })}
          onEditarFase={id => ir('fases', null, { fase: id })} />
      </div>
      {!bloq && n > 0 && <p className="nota">Clic en un nombre para corregirlo · clic en el resto de la tarjeta o «Ficha» para caracterizarla · con el teclado: Enter abre, F2 corrige, Suprimir elimina, Alt+flechas mueve.</p>}
    </>
  )
}
