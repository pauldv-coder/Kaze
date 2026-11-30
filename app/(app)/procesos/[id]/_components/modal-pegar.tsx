'use client'

/* «Pegar lista». Port de `ModalPegar` (reference/captura/prototipo/src/tabs.jsx:412-424) sin cambiar textos,
   orden ni comportamiento; `usarIA` (426-447) se queda fuera (la IA no está en esta fase). Lo nuevo es de los
   topes del documento (spec §5.3, como en Resumen y Fases):
   - La lista lleva `maxLength` (`TOPES.texto`).
   - Con la versión llena (`TOPES.actividades`), «Agregar» se apaga y lo dice en su `title`.
   - Si las líneas no caben enteras, se agregan las primeras y se avisa nombrando la lista (`avisar`). Por eso la
     etiqueta del historial cuenta las que se agregaron, no las pegadas.
   - La explicación queda ligada a la lista (`aria-describedby`): el prototipo no la asociaba.
   El foco lo maneja `Modal`: al abrir va a la lista (lo primero del cuerpo); Esc, «Cerrar» y «Cancelar» lo
   devuelven al botón que lo abrió. */
import { useState } from 'react'
import { Boton } from '@/components/kaze'
import { nuevaActividad, ponerEnFase } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { actividadesLlenas, AVISO_TOPE_ACTIVIDADES, lineasDe, nombresQueCaben, TITULO_TOPE_ACTIVIDADES } from '@/lib/captura/listar'
import type { VersionVista } from '@/lib/captura/tipos'
import type { Cambiar } from '../editor'
import { BotonTope, Modal } from './ui'

export function ModalPegar({ modelo, destinoInicial, cambiar, onCerrar, avisar }: {
  modelo: VersionVista
  destinoInicial?: string
  cambiar: Cambiar
  onCerrar: () => void
  avisar: (texto: string) => void
}) {
  const [texto, setTexto] = useState('')
  const [destino, setDestino] = useState(destinoInicial || '__sin')
  const lineas = lineasDe(texto)
  const llenas = actividadesLlenas(modelo)
  const agregar = () => {
    const { nombres, recortada } = nombresQueCaben(modelo, lineas)
    if (recortada) avisar(AVISO_TOPE_ACTIVIDADES)
    if (nombres.length) {
      cambiar('Agregó ' + nombres.length + ' actividades', (_p, m) => {
        nombres.forEach(n => { const a = nuevaActividad(n); m.actividades[a.clave] = a; ponerEnFase(m, a.clave, destino) })
      })
    }
    onCerrar()
  }
  return (
    <Modal titulo="Pegar una lista de actividades" onCerrar={onCerrar} pie={<>
      <BotonTope variante="primario" disabled={!lineas.length && !llenas} tope={llenas ? TITULO_TOPE_ACTIVIDADES : null} onClick={agregar}>Agregar {lineas.length || ''} actividades</BotonTope>
      <Boton onClick={onCerrar}>Cancelar</Boton>
    </>}>
      <p className="texto" id="pegar-lista-ayuda">Una actividad por línea. Se quitan viñetas y numeración.</p>
      <textarea id="pegar-lista" className="kz-input kz-input--area" rows={10} value={texto} maxLength={TOPES.texto} aria-describedby="pegar-lista-ayuda"
        onChange={e => setTexto(e.target.value)} placeholder={'Recibir solicitud\nValidar documentos\nRegistrar en el sistema'} />
      <label className="barra__f">Agregar a <select id="pegar-destino" className="kz-input" value={destino} onChange={e => setDestino(e.target.value)}>
        <option value="__sin">Sin fase</option>
        {modelo.fases.map(f => <option key={f.id} value={f.id}>{f.nombre} (al final)</option>)}
      </select></label>
    </Modal>
  )
}
