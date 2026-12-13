/* El encuadre de «ajustar a la ventana» del lienzo bpmn.io.
   `canvas.zoom('fit-viewport')` encaja el diagrama en el lienzo ENTERO, pero la paleta de herramientas flota encima
   de su borde izquierdo (≈ 50 px): lo más a la izquierda (el evento de inicio y su rótulo) quedaba debajo de ella,
   como cortado, al abrir (8.2, capturas 1280/400). Aquí se encuadra en el espacio que la paleta deja libre y con un
   margen, sin ampliar nunca más de 1:1 (como fit-viewport). */

export interface Vista { x: number; y: number; width: number; height: number }
export interface Medidas { inner: { x: number; y: number; width: number; height: number }; outer: { width: number; height: number } }
export interface LienzoAjustable {
  viewbox(vista?: Vista): Vista & Medidas
  zoom(nivel: number | 'fit-viewport', centro?: 'auto'): unknown
  getContainer?(): HTMLElement
}

/** Margen libre alrededor del diagrama, en px de pantalla. */
export const MARGEN_LIENZO = 16

/** El `viewbox` (coordenadas del diagrama) que deja `inner` centrado en el lienzo `outer`, a la escala que quepa
 *  (tope 1), con `izq` px de pantalla reservados a la izquierda (la paleta) y `MARGEN_LIENZO` por los otros lados. */
export function encuadre({ inner, outer }: Medidas, izq: number): Vista {
  const libreW = Math.max(1, outer.width - izq - MARGEN_LIENZO), libreH = Math.max(1, outer.height - 2 * MARGEN_LIENZO)
  const w = Math.max(inner.width, 1), h = Math.max(inner.height, 1)
  const escala = Math.min(1, libreW / w, libreH / h)
  const x0 = izq + (libreW - w * escala) / 2, y0 = MARGEN_LIENZO + (libreH - h * escala) / 2
  return { x: inner.x - x0 / escala, y: inner.y - y0 / escala, width: outer.width / escala, height: outer.height / escala }
}

/** Lo que la paleta tapa por la izquierda, más su margen. 0 si no hay paleta. */
function reservaIzquierda(canvas: LienzoAjustable): number {
  const paleta = canvas.getContainer?.().querySelector<HTMLElement>('.djs-palette')
  return paleta ? paleta.offsetLeft + paleta.offsetWidth + MARGEN_LIENZO : MARGEN_LIENZO
}

/** «Ajustar»: encuadra el diagrama completo sin que la paleta lo tape. */
export function ajustarLienzo(canvas: LienzoAjustable): void {
  const vb = canvas.viewbox()
  if (!vb.outer.width || !vb.outer.height || !vb.inner.width || !vb.inner.height) { canvas.zoom('fit-viewport', 'auto'); return }
  canvas.viewbox(encuadre(vb, reservaIzquierda(canvas)))
}
