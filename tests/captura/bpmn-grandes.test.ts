import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { generarBPMN } from '@/lib/captura/bpmn/generar'
import { revisarDiagrama } from '@/lib/captura/bpmn/validar'
import { procesoHostil, procesoRealista } from './_procesos-grandes'

/* El tiempo del diagrama está acotado por el algoritmo (spec §5.3, Task 4.6c). Los procesos realistas de
   las medidas de la ronda 3 dan EXACTAMENTE el mismo XML que antes de acotar el enrutado (huellas tomadas
   con el código de be0219d/e1b9b32), en menos de 1 s y sin agotar el presupuesto. */

const TOPE_MS = 1000
const huella = (xml: string | null) => createHash('sha256').update(xml ?? '').digest('hex').slice(0, 16)
const ANTES: [number, string][] = [
  [35, 'aa9eb421adac7c99'], [50, '7b4d470820d40100'], [75, 'e0b3003b41299a90'],
  [100, '5b9c6bacb3391414'], [150, '91d8f06df21bc5fb'], [200, 'e052f6cc2f05acb5'],
]

describe('procesos realistas grandes', () => {
  it.each(ANTES)('%i actividades: mismo XML que antes, sin agotar el presupuesto y en menos de 1 s', (n, esperada) => {
    const d = procesoRealista(n)
    const t0 = performance.now()
    const g = generarBPMN(d, d.versiones.asis)
    const r = revisarDiagrama(d, d.versiones.asis, g)
    const ms = performance.now() - t0
    console.log('[tiempo] realista ' + n + ': ' + Math.round(ms) + ' ms')
    expect(huella(g.xml)).toBe(esperada)
    expect(r.errores).toEqual([])
    expect(g.avisos.map(a => a.texto).join(' ')).not.toMatch(/sin esquivar/)
    expect(ms).toBeLessThan(TOPE_MS)
  }, 60_000)
})

describe('el enrutado tiene un presupuesto de trabajo determinista por generación', () => {
  const hostil = () => procesoHostil({ actividades: 300, eventosPorActividad: 5, decisiones: 150, salidasPorDecision: 5, roles: 100 })
  it('un proceso hostil genera en menos de 1 s, siempre igual, y lo que no se pudo esquivar queda marcado', () => {
    const d = hostil()
    const t0 = performance.now()
    const g = generarBPMN(d, d.versiones.asis)
    const r = revisarDiagrama(d, d.versiones.asis, g)
    const ms = performance.now() - t0
    console.log('[tiempo] hostil 300×5, 150 decisiones de 5 salidas, 100 roles: ' + Math.round(ms) + ' ms')
    expect(ms).toBeLessThan(TOPE_MS)
    expect(g.avisos.map(a => a.texto).join(' ')).toMatch(/sin esquivar/)
    expect(r.avisos.map(a => a.texto).join(' ')).toMatch(/sin esquivar/)
    // Determinista: nada depende del reloj.
    expect(huella(generarBPMN(hostil(), hostil().versiones.asis).xml)).toBe(huella(g.xml))
  }, 120_000)
})
