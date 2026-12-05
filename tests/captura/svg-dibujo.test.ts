import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { bytesUtf8, soloElDibujo } from '@/lib/captura/svg-dibujo'
import { sanearSvg } from '@/lib/captura/svg'

/* Revisión de la 7.1 (I1, spec §6.5): el SVG que se envía a revisión lleva solo el dibujo. bpmn-js mete en cada forma
   y cada conector sus capas de interacción (las áreas de clic `djs-hit…`, el contorno de selección `djs-outline`, el
   `data-element-id` y el `display: block` que pone y quita al ocultar), transparentes y que pesan casi la mitad. */

/** saveSVG() real de bpmn-js 17 con las opciones de Kaze (el de tests/captura/svg.test.ts). */
const FIXTURE = readFileSync(path.resolve(__dirname, 'fixtures/diagrama-bpmnio.svg'), 'utf8').replace(/\r\n/g, '\n')
const contar = (s: string, re: RegExp): number => (s.match(re) ?? []).length

describe('soloElDibujo', () => {
  it('quita las áreas de clic y el contorno de selección (autocerrados), y deja lo que se ve', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><g class="djs-element djs-shape"><g class="djs-visual"><rect x="0" width="10"/><text class="djs-label">Hola</text></g>' +
      '<rect class="djs-hit djs-hit-all" x="0" style="fill: none; stroke-opacity: 0;"/><rect x="-5" class="djs-outline" style="fill: none;"/>' +
      '<path d="M1,1L2,2" class="djs-hit djs-hit-stroke"/></g></svg>'
    expect(soloElDibujo(svg)).toBe('<svg xmlns="http://www.w3.org/2000/svg"><g class="djs-element djs-shape"><g class="djs-visual"><rect x="0" width="10"/><text class="djs-label">Hola</text></g></g></svg>')
  })

  it('quita también uno con contenido, entero (con lo anidado y aunque anide otro del mismo nombre)', () => {
    const svg = '<svg><g class="djs-outline"><g><rect/></g><text>no</text></g><g class="x"><rect/></g><g class="djs-hit"></g></svg>'
    expect(soloElDibujo(svg)).toBe('<svg><g class="x"><rect/></g></svg>')
  })

  it('la clase cuenta por palabras: djs-hit, djs-hit-… y djs-outline; las demás de bpmn-js (y las parecidas) se quedan', () => {
    const svg = "<svg><rect class='  djs-hit-click-stroke '/><rect class=\"a\tdjs-outline\"/><rect class=\"djs-hitter\"/><rect class=\"mi-djs-hit\"/>" +
      '<g class="djs-group"><g class="djs-children"/></g><rect class="djs-outline-x"/></svg>'
    expect(soloElDibujo(svg)).toBe('<svg><rect class="djs-hitter"/><rect class="mi-djs-hit"/><g class="djs-group"><g class="djs-children"/></g><rect class="djs-outline-x"/></svg>')
  })

  it('quita los atributos data-* y el `display: block` de bpmn-js; un `display: none` y los demás estilos se quedan', () => {
    const svg = '<svg><g class="djs-element" data-element-id="Act_1" style="display: block;" transform="matrix(1 0 0 1 40 40)">' +
      '<path data-corner-radius="5" style="fill: none; stroke: rgb(17, 17, 17);" d="M0,0L1,1"/>' +
      '<g style="display:block"/><g style="display: none;"/><g DATA-X="1" style="fill: red; display: block;"/></g></svg>'
    expect(soloElDibujo(svg)).toBe('<svg><g class="djs-element" transform="matrix(1 0 0 1 40 40)">' +
      '<path style="fill: none; stroke: rgb(17, 17, 17);" d="M0,0L1,1"/>' +
      '<g/><g style="display: none;"/><g style="fill: red; display: block;"/></g></svg>')
  })

  it('no toca el texto, las entidades, las comillas ni un `>` dentro de un valor; el prólogo y los comentarios quedan', () => {
    const svg = '<?xml version="1.0" encoding="utf-8"?>\n<!-- created with bpmn-js / http://bpmn.io -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd">\n' +
      "<svg><text title='a > b \"c\"' class=\"djs-label\">Revisar &lt;soporte&gt; &amp; «firmar» ✓</text><!-- <rect class=\"djs-hit\"/> --><![CDATA[ <x class=\"djs-hit\"> ]]></svg>"
    expect(soloElDibujo(svg)).toBe(svg)
  })

  it('el saveSVG real: sin capas de interacción, con todo lo que se ve, y el saneador lo acepta', () => {
    const r = soloElDibujo(FIXTURE)
    expect(r).not.toMatch(/djs-hit|djs-outline|data-element-id|data-corner-radius|display: block/)
    // Cada clase de elemento, menos los de interacción (rect, path y, en los eventos, circle).
    for (const t of ['text', 'tspan', 'marker', 'polygon', 'polyline', 'circle', 'rect', 'path', 'g']) {
      const quitados = contar(FIXTURE, new RegExp('<' + t + '\\b[^>]*class="djs-(?:hit|outline)', 'g'))
      expect(contar(r, new RegExp('<' + t + '\\b', 'g')), t).toBe(contar(FIXTURE, new RegExp('<' + t + '\\b', 'g')) - quitados)
    }
    expect(contar(r, /<(?:rect|path|circle)\b/g)).toBeLessThan(contar(FIXTURE, /<(?:rect|path|circle)\b/g) - 100)
    for (const re of [/class="djs-visual"/g, /marker-end:/g]) expect(contar(r, re)).toBe(contar(FIXTURE, re))
    expect(bytesUtf8(r)).toBeLessThan(bytesUtf8(FIXTURE) * 0.75)
    expect(r.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true)
    const saneado = sanearSvg(r)
    expect(saneado).toContain('Conciliación bancaria mensual')
    expect(contar(saneado, /<tspan\b/g)).toBe(contar(sanearSvg(FIXTURE), /<tspan\b/g))
    // Lo que ya va sin capas no cambia.
    expect(soloElDibujo(r)).toBe(r)
  })

  it('lo mal formado no lanza (el saneador del servidor es el que falla cerrado)', () => {
    for (const s of ['', '<svg', '<svg><rect class="djs-hit"', '<svg><g class="djs-outline"><rect/>', '<svg><!-- sin cerrar', '<svg title="sin cerrar>', 'texto suelto < y >'])
      expect(() => soloElDibujo(s)).not.toThrow()
    expect(soloElDibujo('<svg><g class="djs-outline"><rect/>')).toBe('<svg>')
  })
})

describe('bytesUtf8', () => {
  it('cuenta bytes UTF-8, no caracteres (como el tope del servidor)', () => {
    expect(bytesUtf8('abc')).toBe(3)
    expect(bytesUtf8('ñ')).toBe(2)
    expect(bytesUtf8('✓')).toBe(3)
    expect(bytesUtf8('😀')).toBe(4)
    expect(bytesUtf8('\ud800')).toBe(3)        // suelto: U+FFFD, como TextEncoder
    expect(bytesUtf8('')).toBe(0)
  })
})
