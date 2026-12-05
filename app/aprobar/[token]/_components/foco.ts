/* El foco tras escribir un código válido (Task 7.6). La página se recarga y el formulario del código
   desaparece: el foco caería al <body>. El formulario lo pide aquí justo antes de recargar, y «Tu respuesta»
   lo toma al montarse (la primera opción, o el saludo si no hay opciones), como el prototipo
   (fotografia.js: `r.focus()` tras identificar). Solo entonces: en una carga normal de la página no roba el
   foco. Estado del módulo en el navegador; en el servidor no se toca (se escribe en un evento y se lee en
   un efecto). */
let pedido = false

export function pedirFoco(): void {
  pedido = true
}

/** true una sola vez tras `pedirFoco()`. */
export function tomarFoco(): boolean {
  const p = pedido
  pedido = false
  return p
}
