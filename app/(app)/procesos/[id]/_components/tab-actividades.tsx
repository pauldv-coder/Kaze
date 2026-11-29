'use client'

/* La pestaña Actividades, de lo general a lo particular. Port de `TabActividades`
   (reference/captura/prototipo/src/actividades.jsx:80-110) sin cambiar textos, orden ni comportamiento:
   «1 · Listar y agrupar» (Task 4.9, `VistaListar`), «2 · Caracterizar» (Task 4.10) y «Tabla» (Task 4.11).
   La subvista vive en la URL y en el editor (`sub`): al volver a la pestaña sigue la que se usaba.
   Mientras llegan la 4.10 y la 4.11, Caracterizar y Tabla son marcadores: Caracterizar dice qué actividad está
   marcada (la que abrió la tarjeta o, si no hay, la primera de la secuencia), como hará la ficha. */
import { secuencia } from '@/lib/captura/modelo'
import { plural } from '@/lib/captura/fases'
import { datosDe, porcentaje } from '@/lib/captura/listar'
import type { Subvista } from '@/lib/captura/editor'
import type { ComunPestana } from '../editor'
import { VistaListar } from './vista-listar'

export function TabActividades(props: ComunPestana) {
  const { modelo, sub, ir } = props
  const vista: Subvista = sub === 'caracterizar' || sub === 'tabla' ? sub : 'listar'
  const acts = Object.values(modelo.actividades)
  const datos = datosDe(modelo)
  const a = (v: Subvista) => ir('actividades', v)
  return (
    <div className="actividades">
      <div className="pasos-barra">
        <div className="pasos" role="group" aria-label="Pasos para capturar las actividades">
          <button type="button" className="paso" aria-pressed={vista === 'listar'} onClick={() => a('listar')}>
            <span className="paso__n">1</span><span className="paso__t">Listar y agrupar</span>
            <span className="paso__m">{plural(acts.length, 'actividad', 'actividades')}</span>
          </button>
          <span className="pasos__flecha" aria-hidden="true">›</span>
          <button type="button" className="paso" aria-pressed={vista === 'caracterizar'} onClick={() => a('caracterizar')}>
            <span className="paso__n">2</span><span className="paso__t">Caracterizar</span>
            <span className="paso__m">{acts.length ? porcentaje(datos.resp, datos.total) + ' % de los datos' : 'una por una'}</span>
          </button>
        </div>
        <button type="button" className="ver-tabla" aria-pressed={vista === 'tabla'} onClick={() => a(vista === 'tabla' ? 'listar' : 'tabla')}>Tabla</button>
      </div>
      {vista === 'listar' && <VistaListar {...props} />}
      {vista === 'caracterizar' && <VistaCaracterizar {...props} />}
      {vista === 'tabla' && <VistaTabla />}
    </div>
  )
}

/* Marcador de la 4.10: la ficha la reemplaza. */
function VistaCaracterizar({ modelo, seleccion }: ComunPestana) {
  const seq = secuencia(modelo)
  const actual = seleccion && modelo.actividades[seleccion] ? seq.find(s => s.clave === seleccion) : seq[0]
  return (
    <section className="tarjeta" aria-label="Caracterizar">
      <h2 className="tarjeta__t">{actual ? (actual.codigo ? actual.codigo + ' · ' : '') + actual.nombre : 'Caracterizar'}</h2>
    </section>
  )
}

/* Marcador de la 4.11. */
function VistaTabla() {
  return <div className="tarjeta"><h2 className="tarjeta__t">Tabla</h2></div>
}
