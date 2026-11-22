'use client'

/* Descarga y portapapeles del editor. Port de `bajarDirecto` y `copiarTexto` de
   reference/captura/prototipo/src/util.js (sin la rama del visor de artefactos). */

export type ResultadoBajar = { ok: true; nombre: string } | { ok: false; msg: string }

/* Descarga normal del navegador: Blob + <a download>. */
export function bajar(nombre: string, datos: Blob): ResultadoBajar {
  try {
    const url = URL.createObjectURL(datos)
    const a = document.createElement('a')
    a.href = url
    a.download = nombre
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 30000)
    return { ok: true, nombre }
  } catch {
    return { ok: false, msg: 'No se pudo descargar. Vuelve a intentarlo.' }
  }
}

/* Copiar al portapapeles; si el navegador no deja (vista incrustada), con una selección. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(texto)
      return true
    }
  } catch {
    /* sigue */
  }
  try {
    const t = document.createElement('textarea')
    t.value = texto
    t.setAttribute('readonly', '')
    t.style.cssText = 'position:fixed;left:-9999px;top:0'
    document.body.appendChild(t)
    t.select()
    const ok = document.execCommand && document.execCommand('copy')
    t.remove()
    return !!ok
  } catch {
    return false
  }
}
