import { expect, type Browser } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'

/* Lo que comparten los e2e de la aprobación que miran el buzón de prueba o responden por el enlace (Tasks 7.6b y 7.7).
   El buzón es el mismo archivo en el servidor y aquí (KAZE_CORREO_BUZON: playwright.config.ts): una línea JSON por
   correo. Se leen solo las líneas de una solicitud (su clave de idempotencia empieza por su id). */

export const BUZON = process.env.KAZE_CORREO_BUZON!

export type Linea = { idempotencia: string; para: string[]; cco?: string[]; responderA?: string; asunto: string; texto: string; html: string; en: string }

/** Las líneas del buzón de esa solicitud, en el orden en que se escribieron. */
export const lineasDe = (sol: string): Linea[] => (existsSync(BUZON) ? readFileSync(BUZON, 'utf8') : '').split('\n').filter(Boolean)
  .map(l => JSON.parse(l) as Linea).filter(l => l.idempotencia.startsWith(sol + '/'))

/** Lo que ya salió de esa solicitud, como «asunto → destinatarios». */
export const salidas = (sol: string) => lineasDe(sol).map(l => l.asunto.split(':')[0] + ' → ' + l.para.join(','))

/** Quien aprueba, en un navegador sin la sesión de Kaze: escribe su código y responde. */
export async function responderPorEnlace(browser: Browser, token: string, codigo: string, respuesta: 'vobo' | 'aprueba' | { cambios: string }) {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] } })
  try {
    const page = await ctx.newPage()
    await page.goto('/aprobar/' + token)
    await page.getByRole('textbox', { name: 'Tu código' }).fill(codigo)
    await page.getByRole('button', { name: 'Continuar' }).click()
    if (respuesta === 'vobo') await page.getByRole('radio', { name: 'Estoy de acuerdo: doy mi visto bueno' }).check()
    else if (respuesta === 'aprueba') await page.getByRole('radio', { name: 'Estoy de acuerdo: apruebo el proceso' }).check()
    else {
      await page.getByRole('radio', { name: 'Pido cambios' }).check()
      await page.getByRole('textbox', { name: '¿Qué hay que cambiar?' }).fill(respuesta.cambios)
    }
    await page.getByRole('button', { name: 'Enviar mi respuesta' }).click()
    await expect(page.locator('aside.apr-responder .apr-listo')).toContainText('Tu respuesta quedó registrada el ')
  } finally {
    await ctx.close()
  }
}
