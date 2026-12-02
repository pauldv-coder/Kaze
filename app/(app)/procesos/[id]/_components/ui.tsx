'use client'

/* Piezas de interfaz del prototipo que no están en el sistema de diseño.
   Port de reference/captura/prototipo/src/ui.jsx. */
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FocusEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Boton, type BotonProps } from '@/components/kaze'
import { cx } from '@/components/kaze/cx'
import { DESCONOCIDO, NA } from '@/lib/captura/modelo'
import { TOPES } from '@/lib/captura/documento'
import { avisoPegadoRecortado, borradorCambiado, borradorSigueAlValor, leerEntrada, pegadoSeRecorta, textoDeEntrada, type ModoEntrada, type VistoEntrada } from '@/lib/captura/editor'

export { cx }

/** Sube cada vez que el editor reemplaza el documento por el del servidor (conflicto, bloqueo, conciliación).
 *  Con él, el borrador de un campo con el foco pasa al valor nuevo (spec §5.2, Task 4.7b). Fuera del editor
 *  vale 0 y no cambia nunca. */
export const DocumentoAjeno = createContext(0)

/** Dónde anota cada `Entrada` si tiene texto sin guardar (escrito, aún sin commit), para que `beforeunload`
 *  avise (ESCENARIOS N5). `marca` identifica al campo. Fuera del editor, null: nadie escucha. */
export type RegistrarBorrador = (marca: object, sucio: boolean) => void
export const BorradoresSinGuardar = createContext<RegistrarBorrador | null>(null)

/** El aviso (brindis) del editor, para lo que un campo tiene que decir por su cuenta: un pegado que el `maxLength`
 *  recortó (Task 4.13). Fuera del editor, null: no se avisa. */
export const AvisarCampo = createContext<((texto: string) => void) | null>(null)

/** El id del proceso que se edita: la ficha lo necesita para subir los adjuntos de un formato (Task 6.2). Fuera
 *  del editor, '' (y `urlSubidaAction` responde «Datos inválidos»). */
export const ProcesoActual = createContext('')

type ComoEntrada = 'input' | 'textarea'

/** El nombre de un campo para un aviso: su `aria-label` o el texto de su rótulo. */
const nombreDeCampo = (el: HTMLInputElement | HTMLTextAreaElement): string =>
  (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || '').trim()
type ElementoEntrada = HTMLInputElement | HTMLTextAreaElement

/** Lo demás va al input/textarea tal cual, como el `...rest` del prototipo (ui.jsx:11): los `aria-label`
 *  de las tablas, los `data-f`/`data-c` de su navegación con teclado (actividades.jsx:710-764), el
 *  `autoFocus` (decisiones.jsx:42)… Fuera lo que maneja Entrada. */
type AtributosReenviados = Omit<HTMLAttributes<ElementoEntrada>,
  'onChange' | 'onBlur' | 'onKeyDown' | 'onFocus' | 'onPaste' | 'defaultValue' | 'className' | 'children' | 'id' | 'placeholder' | 'dangerouslySetInnerHTML'>
  & { [atributo: `data-${string}`]: string | number | boolean | undefined }

interface EntradaProps extends AtributosReenviados {
  valor: unknown
  onCommit: (v: unknown) => void
  modo?: ModoEntrada
  como?: ComoEntrada
  className?: string
  onTecla?: (e: KeyboardEvent<ElementoEntrada>, commit: () => void) => void
  disabled?: boolean
  id?: string
  rows?: number
  list?: string
  placeholder?: string
  onFocus?: (e: FocusEvent<ElementoEntrada>) => void
  /** Por defecto el tope de texto del documento (`TOPES.texto`, Task 4.7a): todo lo que se escribe aquí va
   *  a un campo del documento, y uno más largo daba `estructura` y paraba TODOS los guardados siguientes. */
  maxLength?: number
}

/* Campo de texto con borrador local: se guarda al salir o con Enter, Esc deshace.
   modo: 'texto' (vacío = null), 'especial' («?» y «n/a» se entienden), 'numero'. */
export function Entrada({
  valor,
  onCommit,
  modo = 'texto',
  como = 'input',
  className,
  onTecla,
  disabled,
  id,
  rows,
  list,
  placeholder,
  onFocus,
  maxLength = TOPES.texto,
  ...rest
}: EntradaProps) {
  const texto = textoDeEntrada(modo, valor)
  const [draft, setDraft] = useState(texto)
  const [foco, setFoco] = useState(false)
  const ajeno = useContext(DocumentoAjeno)
  const registrar = useContext(BorradoresSinGuardar)
  const avisar = useContext(AvisarCampo)
  const marca = useRef<object>({})
  /* Esc en curso: el blur que provoca no guarda (ver onKeyDown). */
  const descartando = useRef(false)
  /* Sin foco, el borrador sigue al valor guardado; con el foco, solo si llegó un documento ajeno que cambió
     este campo (`borradorSigueAlValor`, Task 4.7b): si no, al salir haría commit de lo viejo y pisaría sin
     aviso el cambio de la otra persona. Se ajusta durante el render (patrón de React para derivar estado de
     props) en vez de en un efecto: mismo resultado, sin render de más. */
  const [visto, setVisto] = useState<VistoEntrada>({ texto, foco, ajeno })
  if (visto.texto !== texto || visto.foco !== foco || visto.ajeno !== ajeno) {
    const ahora: VistoEntrada = { texto, foco, ajeno }
    if (borradorSigueAlValor(visto, ahora)) setDraft(texto)
    setVisto(ahora)
  }
  // Lo escrito y lo guardado pasan por la misma lectura (`borradorCambiado`): pasar por un campo sin escribir
  // no guarda nada ni deja «Editó…» en la historia.
  const commit = () => {
    if (borradorCambiado(modo, draft, valor)) onCommit(leerEntrada(modo, draft))
  }
  /* Texto sin guardar: con el foco y distinto de lo guardado (sin foco, el borrador es el valor). */
  const sucio = foco && borradorCambiado(modo, draft, valor)
  useEffect(() => {
    if (!registrar) return undefined
    const m = marca.current
    registrar(m, sucio)
    return () => registrar(m, false)
  }, [registrar, sucio])
  const props = {
    ...rest,
    id,
    placeholder,
    disabled,
    maxLength,
    value: draft,
    className: cx(
      className,
      modo !== 'texto' && draft.trim() === '?' && 'es-desc',
      modo !== 'texto' && /^n\s*\/?\s*a$/i.test(draft.trim()) && 'es-na',
    ),
    onChange: (e: { target: { value: string } }) => setDraft(e.target.value),
    onFocus: (e: FocusEvent<ElementoEntrada>) => {
      setFoco(true)
      if (onFocus) onFocus(e)
    },
    // `maxLength` recorta un pegado largo en silencio (Task 4.13): se avisa nombrando el campo. Lo pegado se deja
    // pasar tal cual; el recorte lo hace el navegador.
    onPaste: (e: ClipboardEvent<ElementoEntrada>) => {
      const el = e.currentTarget
      if (avisar && pegadoSeRecorta({ largo: el.value.length, desde: el.selectionStart, hasta: el.selectionEnd, pegado: e.clipboardData.getData('text'), unaLinea: el instanceof HTMLInputElement, tope: maxLength })) {
        avisar(avisoPegadoRecortado(nombreDeCampo(el), maxLength))
      }
    },
    onBlur: () => {
      setFoco(false)
      if (!descartando.current) commit()
    },
    onKeyDown: (e: KeyboardEvent<ElementoEntrada>) => {
      if (e.key === 'Escape') {
        setDraft(texto)
        /* `blur()` dispara onBlur EN EL ACTO, con el `draft` de este render (aún el editado): sin la
           marca, Esc guardaba lo que debía deshacer. Bug del prototipo (ui.jsx:25), visto en el
           navegador en la 4.6. La marca vive solo lo que dura el blur síncrono. */
        descartando.current = true
        try {
          e.currentTarget.blur()
        } finally {
          descartando.current = false
        }
        return
      }
      if (e.key === 'Enter' && como === 'input') {
        commit()
      }
      if (onTecla) onTecla(e, commit)
    },
  }
  return como === 'textarea' ? <textarea {...props} rows={rows} /> : <input {...props} list={list} />
}

interface CampoProps {
  etiqueta: string
  valor: unknown
  onCommit: (v: unknown) => void
  modo?: ModoEntrada
  como?: ComoEntrada
  ayuda?: ReactNode
  disabled?: boolean
  sufijo?: ReactNode
  id?: string
  rows?: number
  list?: string
  tri?: boolean
  extra?: ReactNode
  maxLength?: number
}

/* Campo de la ficha: rótulo, entrada y los botones «?» (desconocido) y «N/A». */
export function Campo({
  etiqueta,
  valor,
  onCommit,
  modo = 'especial',
  como = 'input',
  ayuda,
  disabled,
  sufijo,
  id,
  rows,
  list,
  tri = true,
  extra,
  maxLength,
}: CampoProps) {
  const set = (v: string) => onCommit(valor === v ? null : v)
  return (
    <div className="campo">
      <label className="campo__rot" htmlFor={id}>
        {etiqueta}
      </label>
      <div className="campo__ctl">
        <Entrada
          id={id}
          valor={valor}
          onCommit={onCommit}
          modo={modo}
          como={como}
          rows={rows}
          list={list}
          className={cx('kz-input', como === 'textarea' && 'kz-input--area')}
          disabled={disabled}
          maxLength={maxLength}
          placeholder={valor === DESCONOCIDO ? '' : ''}
        />
        {sufijo}
        {tri && modo !== 'texto' && (
          <span className="tri" role="group" aria-label={'Estado de ' + etiqueta}>
            <button
              type="button"
              className="tri__b"
              aria-pressed={valor === DESCONOCIDO}
              disabled={disabled}
              title="Desconocido: aún no se sabe"
              onClick={() => set(DESCONOCIDO)}
            >
              ?
            </button>
            <button
              type="button"
              className="tri__b"
              aria-pressed={valor === NA}
              disabled={disabled}
              title="No aplica"
              onClick={() => set(NA)}
            >
              N/A
            </button>
          </span>
        )}
      </div>
      {ayuda && <p className="campo__ayuda">{ayuda}</p>}
      {extra}
    </div>
  )
}

/* Lo que Tab puede alcanzar dentro de la caja: sin `disabled`, sin tabindex="-1", sin ocultos. */
const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function enfocables(caja: HTMLElement): HTMLElement[] {
  return Array.from(caja.querySelectorAll<HTMLElement>(ENFOCABLES)).filter(
    (el) => el.tabIndex >= 0 && el.getClientRects().length > 0,
  )
}

interface ModalProps {
  titulo: string
  onCerrar: () => void
  children?: ReactNode
  pie?: ReactNode
  ancho?: number
}

export function Modal({ titulo, onCerrar, children, pie, ancho = 720 }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null)
  /* Siempre el `onCerrar` del último render, sin volver a montar el efecto (que re-enfocaría). */
  const cerrarRef = useRef(onCerrar)
  useEffect(() => {
    cerrarRef.current = onCerrar
  })
  useEffect(() => {
    const prev = document.activeElement
    const caja = ref.current
    /* Foco inicial: lo primero que se puede usar del cuerpo, si no del pie, y si no «Cerrar». El
       prototipo tomaba el primero del DOM, que siempre era «Cerrar» (va en la cabecera). */
    const primeroEn = (sel: string) => {
      const zona = caja?.querySelector<HTMLElement>(sel)
      return zona ? enfocables(zona)[0] : undefined
    }
    const el = primeroEn('.modal__cuerpo') ?? primeroEn('.modal__pie') ?? (caja ? enfocables(caja)[0] : undefined)
    if (el) el.focus()
    const k = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        cerrarRef.current()
        return
      }
      if (e.key !== 'Tab' || !caja) return
      /* Se consulta en cada Tab: el contenido del modal puede cambiar mientras está abierto. */
      const lista = enfocables(caja)
      if (lista.length === 0) {
        e.preventDefault()
        return
      }
      const primero = lista[0]
      const ultimo = lista[lista.length - 1]
      const activo = document.activeElement
      if (!(activo instanceof Node) || !caja.contains(activo)) {
        e.preventDefault()
        ;(e.shiftKey ? ultimo : primero).focus()
      } else if (e.shiftKey && activo === primero) {
        e.preventDefault()
        ultimo.focus()
      } else if (!e.shiftKey && activo === ultimo) {
        e.preventDefault()
        primero.focus()
      }
    }
    window.addEventListener('keydown', k)
    return () => {
      window.removeEventListener('keydown', k)
      if (prev instanceof HTMLElement) prev.focus()
    }
  }, [])
  return (
    <div
      className="modal"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCerrar()
      }}
    >
      <div className="modal__caja" style={{ maxWidth: ancho }} ref={ref}>
        <header className="modal__cab">
          <h2 className="modal__t">{titulo}</h2>
          <button type="button" className="kz-icon-btn" aria-label="Cerrar" onClick={onCerrar}>
            ×
          </button>
        </header>
        <div className="modal__cuerpo">{children}</div>
        {pie && <footer className="modal__pie">{pie}</footer>}
      </div>
    </div>
  )
}

interface ItemPestana {
  id: string
  label: ReactNode
  n?: number | null
  alerta?: boolean
}

export function Pestanas({
  items,
  activa,
  onCambiar,
}: {
  items: ItemPestana[]
  activa: string
  onCambiar: (id: string) => void
}) {
  return (
    <nav className="tabs" role="tablist" aria-label="Vistas del proceso">
      {items.map((it) => (
        <button
          key={it.id}
          type="button"
          role="tab"
          aria-selected={it.id === activa}
          className="tab"
          onClick={() => onCambiar(it.id)}
        >
          {it.label}
          {/* El espacio separa el contador en el nombre accesible («Actividades 9», no «Actividades9»).
              Chromium ya separa los hijos de un flex al calcular el nombre; otros motores y lectores no
              siempre. En el inline-flex de .tab no se pinta. */}
          {it.n != null && <>{' '}<span className="tab__n">{it.n}</span></>}
          {it.alerta && (
            <span className="tab__alerta" title="Hay algo por revisar">
              <span aria-hidden="true">!</span>
              <span className="kz-sr"> (hay algo por revisar)</span>
            </span>
          )}
        </button>
      ))}
    </nav>
  )
}

export function Aviso({
  tono = 'info',
  children,
  acciones,
}: {
  tono?: string
  children?: ReactNode
  acciones?: ReactNode
}) {
  return (
    <div className={cx('aviso', 'aviso--' + tono)} role="status">
      <div className="aviso__txt">{children}</div>
      {acciones && <div className="kz-row">{acciones}</div>}
    </div>
  )
}

export function Pensando({ texto = 'Pensando…', onParar }: { texto?: string; onParar?: () => void }) {
  return (
    <div className="pensando" role="status">
      <span className="pensando__punto" aria-hidden="true" />
      {texto}
      {onParar && (
        <button type="button" className="kz-link" onClick={onParar}>
          Detener
        </button>
      )}
    </div>
  )
}

/* Confirmación en la propia página (el visor no muestra confirm()). Al aparecer toma el foco en «Cancelar» (fix round 1
   de la 4.13): el botón que la abrió suele desaparecer o quedar detrás, y el foco caía al `body`. Lo seguro es
   «Cancelar». A dónde va el foco al cerrarla lo decide quien la usa. */
export function Confirmar({
  texto,
  accion = 'Eliminar',
  onSi,
  onNo,
}: {
  texto: string
  accion?: string
  onSi: () => void
  onNo: () => void
}) {
  const cancelar = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancelar.current?.focus() }, [])
  return (
    <div className="confirmar" role="alertdialog" aria-label={texto}>
      <span>{texto}</span>
      <div className="kz-row">
        <button type="button" className="kz-btn kz-btn--sm kz-btn--destructivo" onClick={onSi}>
          {accion}
        </button>
        <button type="button" ref={cancelar} className="kz-btn kz-btn--sm" onClick={onNo}>
          Cancelar
        </button>
      </div>
    </div>
  )
}

/* Sugerencia sacada del propio proceso (no de la IA): un clic la usa. Port de `Sugerencia`
   (actividades.jsx:291-298). `tope` es de la Task 4.8 (la que agrega entregables se apaga en el tope de la lista y
   dice por qué); desde la 4.13 se apaga como los demás controles en un tope (`apagadoPorTope`). */
export function Sugerencia({
  texto,
  de,
  accion = 'Usar',
  onUsar,
  tope,
}: {
  texto: string
  de?: string
  accion?: string
  onUsar: () => void
  tope?: string | null
}) {
  const idTope = useId()
  return (
    <>
      <button type="button" className="sug" {...apagadoPorTope(tope, idTope)} onClick={() => { if (!tope) onUsar() }}>
        <span aria-hidden="true">↳</span>
        <span>
          {accion} «{texto}»{de && <span className="sug__de"> · {de}</span>}
        </span>
      </button>
      <NotaTope id={idTope} motivo={tope} />
    </>
  )
}

/* ---------- Controles apagados por un tope del documento (spec §5.3) ---------- */

/** Las props de un control apagado por un tope (Task 4.13). `aria-disabled` y no `disabled`: sigue enfocable, así que
 *  el que llena el tope no suelta el foco (como en la 4.9) y con el teclado se llega a él. El motivo va en `title`
 *  (para el ratón) y, para el lector de pantalla y el teclado, en `NotaTope`, ligada con `aria-describedby`. Quien
 *  lo usa no hace nada al pulsarlo si hay tope. Sin tope, nada. */
export function apagadoPorTope(tope: string | null | undefined, id: string): { 'aria-disabled'?: true; title?: string; 'aria-describedby'?: string } {
  return tope ? { 'aria-disabled': true, title: tope, 'aria-describedby': id } : {}
}

/** El motivo del tope, solo para lectores de pantalla (ver `apagadoPorTope`). */
export function NotaTope({ id, motivo }: { id: string; motivo: string | null | undefined }) {
  return motivo ? <span id={id} className="kz-sr">{motivo}</span> : null
}

/** Un `Boton` que en el tope no hace nada y dice por qué (`apagadoPorTope`). */
export function BotonTope({ tope, onClick, ...rest }: BotonProps & { tope: string | null | undefined }) {
  const id = useId()
  return (
    <>
      <Boton {...rest} {...apagadoPorTope(tope, id)} onClick={e => { if (!tope) onClick?.(e) }} />
      <NotaTope id={id} motivo={tope} />
    </>
  )
}
