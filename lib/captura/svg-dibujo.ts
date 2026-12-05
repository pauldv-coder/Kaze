/* El SVG que se envía a revisión lleva solo el dibujo (revisión de la 7.1, I1; spec §6.5).

   `saveSVG()` de bpmn-js copia el lienzo tal cual, y el lienzo es editable: cada forma y cada conector llevan, además de
   lo que se ve, sus capas de interacción. Son transparentes (`stroke-opacity: 0`, `fill: none`) y en un proceso grande
   pesan casi la mitad del SVG:
   - las áreas de clic (`class="djs-hit …"`: `djs-hit-all`, `djs-hit-stroke`, `djs-hit-click-stroke`, `djs-hit-no-move`),
     un `<rect>` o un `<path>` por forma o conector, el conector con su trazo entero repetido;
   - el contorno de selección (`class="djs-outline"`), otro `<rect>` por elemento;
   - los atributos `data-*` (`data-element-id`, el id del elemento para los eventos; `data-corner-radius`);
   - el `style="display: block;"` con que bpmn-js muestra cada elemento (lo cambia a `none` para ocultarlo; `block` en
     un `<g>` se ve igual que sin nada).
   Esto los quita y deja todo lo demás byte a byte. NO es el saneador (lib/captura/svg.ts, la frontera de seguridad, que
   corre en el servidor sobre lo que llegue): aquí se confía en lo que dibujó bpmn-js en esta misma página. Así que no
   valida nada y nunca lanza: lo mal formado pasa como está (el saneador lo rechaza).

   Un escáner lineal (un índice que solo avanza; `indexOf` desde donde quedó), con las comillas en cuenta: un `>` dentro
   de un valor no cierra la etiqueta. Comentarios, CDATA, `<?…?>` y `<!…>` se copian sin mirarlos por dentro. Lógica
   pura: sin `window` ni `document`. */

const esBlanco = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r'
const esInicioDeNombre = (c: string): boolean => /[A-Za-z_:]/.test(c)

/** Una clase de interacción de bpmn-js: el área de clic (`djs-hit`, `djs-hit-…`) o el contorno de selección. */
const esClaseDeInteraccion = (k: string): boolean => k === 'djs-hit' || k.startsWith('djs-hit-') || k === 'djs-outline'

/** `desde`/`hasta`: lo que ocupa en el texto, con el blanco de delante. */
interface Atributo { nombre: string; valor: string; desde: number; hasta: number }
interface Etiqueta { nombre: string; atributos: Atributo[]; autocierre: boolean; fin: number }

/** La etiqueta de apertura que empieza en `i` (en `<`), o null si no cierra antes del final. */
function leerEtiqueta(s: string, i: number): Etiqueta | null {
  const n = s.length
  let j = i + 1
  while (j < n && !esBlanco(s[j]) && s[j] !== '>' && s[j] !== '/') j++
  const nombre = s.slice(i + 1, j)
  const atributos: Atributo[] = []
  while (j < n) {
    const inicio = j
    while (j < n && esBlanco(s[j])) j++
    if (j >= n) return null
    if (s[j] === '>') return { nombre, atributos, autocierre: false, fin: j + 1 }
    if (s[j] === '/' && s[j + 1] === '>') return { nombre, atributos, autocierre: true, fin: j + 2 }
    if (s[j] === '/') { j++; continue }
    const iNombre = j
    while (j < n && !esBlanco(s[j]) && s[j] !== '=' && s[j] !== '>' && s[j] !== '/') j++
    const nombreAt = s.slice(iNombre, j)
    let k = j
    while (k < n && esBlanco(s[k])) k++
    let valor = ''
    if (s[k] === '=') {
      k++
      while (k < n && esBlanco(s[k])) k++
      const q = s[k]
      if (q === '"' || q === "'") {
        const cierre = s.indexOf(q, k + 1)
        if (cierre < 0) return null
        valor = s.slice(k + 1, cierre)
        j = cierre + 1
      } else {
        const iValor = k
        while (k < n && !esBlanco(s[k]) && s[k] !== '>') k++
        valor = s.slice(iValor, k)
        j = k
      }
    }
    atributos.push({ nombre: nombreAt, valor, desde: inicio, hasta: j })
  }
  return null
}

/** Un atributo que solo sirve para interactuar: los `data-*` y el `display: block` de bpmn-js. */
function sobra(a: Atributo): boolean {
  const nombre = a.nombre.toLowerCase()
  if (nombre.startsWith('data-')) return true
  return nombre === 'style' && a.valor.replace(/[\s;]/g, '').toLowerCase() === 'display:block'
}

const deInteraccion = (e: Etiqueta): boolean =>
  e.atributos.some(a => a.nombre.toLowerCase() === 'class' && a.valor.split(/[ \t\n\r]+/).some(esClaseDeInteraccion))

/** Hasta dónde copiar sin mirar dentro un bloque que empieza en `i` (`<!--`, `<![CDATA[`, `<?`, `<!`). */
function finDeBloque(s: string, i: number): number {
  const hasta = (cierre: string, desde: number) => { const f = s.indexOf(cierre, desde); return f < 0 ? s.length : f + cierre.length }
  if (s.startsWith('<!--', i)) return hasta('-->', i + 4)
  if (s.startsWith('<![CDATA[', i)) return hasta(']]>', i + 9)
  if (s.startsWith('<?', i)) return hasta('?>', i + 2)
  return hasta('>', i + 2)
}

/** El SVG de `saveSVG()` sin las capas de interacción de bpmn-js (ver arriba). Lo demás, igual. */
export function soloElDibujo(svg: string): string {
  const out: string[] = []
  const n = svg.length
  let i = 0
  // > 0: dentro de un elemento de interacción con contenido (su profundidad): no se copia nada hasta cerrarlo.
  let saltando = 0
  const copiar = (desde: number, hasta: number) => { if (saltando === 0 && hasta > desde) out.push(svg.slice(desde, hasta)) }
  while (i < n) {
    const lt = svg.indexOf('<', i)
    if (lt < 0) { copiar(i, n); break }
    copiar(i, lt)
    const c = svg[lt + 1] ?? ''
    if (c === '!' || c === '?') {
      const fin = finDeBloque(svg, lt)
      copiar(lt, fin)
      i = fin
      continue
    }
    if (c === '/') {
      const f = svg.indexOf('>', lt)
      const fin = f < 0 ? n : f + 1
      if (saltando > 0) saltando--
      else copiar(lt, fin)
      i = fin
      continue
    }
    if (!esInicioDeNombre(c)) { copiar(lt, lt + 1); i = lt + 1; continue }      // un `<` suelto: texto
    const e = leerEtiqueta(svg, lt)
    if (!e) { copiar(lt, n); break }                                            // sin cerrar: tal cual
    i = e.fin
    if (saltando > 0) { if (!e.autocierre) saltando++; continue }
    if (deInteraccion(e)) { if (!e.autocierre) saltando = 1; continue }
    // La etiqueta tal cual, sin los atributos que sobran (cada uno con su blanco de delante).
    let desde = lt
    for (const a of e.atributos) if (sobra(a)) { copiar(desde, a.desde); desde = a.hasta }
    copiar(desde, e.fin)
  }
  return out.join('')
}

/** Bytes del texto en UTF-8 (como el tope del servidor, `MAX_SVG`). */
export function bytesUtf8(s: string): number {
  return new TextEncoder().encode(s).byteLength
}
