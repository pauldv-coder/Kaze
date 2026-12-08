import { defineConfig } from 'vitest/config'
import path from 'node:path'
import { tmpdir } from 'node:os'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname) } },
  test: {
    environment: 'node',
    fileParallelism: false,
    include: ['tests/**/*.test.ts'],
    // Task 7.6b: el buzón de prueba de los correos automáticos gana siempre sobre RESEND_API_KEY, así que ninguna
    // prueba llega a Resend aunque la clave esté en el entorno. Uno por corrida (las pruebas que lo leen se fijan el suyo).
    env: { ...process.env, KAZE_CORREO_BUZON: process.env.KAZE_CORREO_BUZON || path.join(tmpdir(), `kaze-vitest-buzon-${process.pid}.jsonl`) },
    testTimeout: 20000,
  },
})
