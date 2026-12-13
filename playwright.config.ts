import { defineConfig, devices } from '@playwright/test'
import { config } from 'dotenv'
import { tmpdir } from 'node:os'
import path from 'node:path'
config({ path: '.env.local' })

// Task 7.6b · El buzón de prueba de los correos automáticos: el servidor escribe ahí (gana sobre RESEND_API_KEY: ningún
// correo real) y las pruebas lo leen. Un servidor levantado a mano tiene que llevar ESTA ruta en su entorno.
process.env.KAZE_CORREO_BUZON ||= path.join(tmpdir(), 'kaze-e2e-buzon.jsonl')

const PUERTO = 3100
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  use: { baseURL: `http://localhost:${PUERTO}`, trace: 'retain-on-failure' },
  webServer: {
    // Solo si no hay servidor: `next start` (hace falta `npm run build` antes; nunca `next dev` para e2e).
    command: `npx next start --port ${PUERTO}`,
    url: `http://localhost:${PUERTO}/login`,
    reuseExistingServer: true,
    timeout: 120_000,
    env: { KAZE_URL: `http://localhost:${PUERTO}`, KAZE_CORREO_BUZON: process.env.KAZE_CORREO_BUZON },
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    { name: 'escritorio', dependencies: ['setup'], testIgnore: /auth\.setup\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 }, storageState: 'e2e/.auth/carmen.json' } },
    { name: 'movil', dependencies: ['setup'], testIgnore: /auth\.setup\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 400, height: 860 }, storageState: 'e2e/.auth/carmen.json' } },
  ],
})
