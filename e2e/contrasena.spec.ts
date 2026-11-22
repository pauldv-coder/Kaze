import { test, expect } from '@playwright/test'

/* Task 4.6b (revisión adversarial) · /cuenta/contrasena solo enseña mensajes de su lista cerrada, en
   español, y nunca el texto de GoTrue. Los códigos y la traducción los fija
   tests/data/contrasena-mensajes.test.ts; esto comprueba la pantalla y la acción de verdad. */

test('un ?error= inventado no se pinta; uno de la lista, sí', async ({ page }) => {
  const inventado = 'Tu cuenta fue bloqueada: llama al 555-0100'
  await page.goto(`/cuenta/contrasena?error=${encodeURIComponent(inventado)}`)
  await expect(page.getByRole('heading', { name: 'Cambiar contraseña' })).toBeVisible()
  await expect(page.getByText(inventado)).toHaveCount(0)

  await page.goto('/cuenta/contrasena?error=distintas')
  await expect(page.getByText('Las contraseñas no coinciden')).toBeVisible()
})

test('repetir la contraseña actual da el genérico en español, sin el mensaje de GoTrue', async ({ page }) => {
  // La de carmen en el seed. GoTrue la rechaza (same_password), así que no cambia nada.
  await page.goto('/cuenta/contrasena')
  await page.getByPlaceholder('Nueva contraseña').fill('cota-demo-2026')
  await page.getByPlaceholder('Confirmar contraseña').fill('cota-demo-2026')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page).toHaveURL(/\/cuenta\/contrasena\?error=fallo$/)
  await expect(page.getByText('No se pudo cambiar la contraseña. Prueba con otra.')).toBeVisible()
  await expect(page.getByText(/password/i)).toHaveCount(0)
})
