import { once } from 'node:events'
import { test, expect } from '@playwright/test'
import { openDemo } from '../server/demo.ts'
import { createHttpServer } from '../server/http.ts'
import type { Workbench } from '../server/workspace.ts'

let app: Workbench
let server: ReturnType<typeof createHttpServer>

test.beforeEach(async ({ page }) => {
  app = await openDemo(':memory:')
  server = createHttpServer(app).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test port')
  await page.goto(`http://127.0.0.1:${address.port}`)
})

test.afterEach(() => {
  server.closeAllConnections()
  server.close()
  app.close()
})

test('a reviewed bet changes the live endpoint and can be rolled back', async ({ page }) => {
  await page.getByText('Let guests book without an account').click()
  const drawer = page.getByRole('dialog')
  await drawer.getByText('Code & checks').click()
  await expect(drawer.getByText('Members skip account creation')).toBeVisible()
  await drawer.getByText('Ship change').click()
  await expect(drawer.getByText('Measuring')).toBeVisible()
  await drawer.getByText('Live API').click()
  await expect(page.getByText('POST /api/product/checkout')).toBeVisible()
  await page.getByText('Send request').click()
  await expect(page.locator('.lab pre')).toContainText('payment')
  await expect(page.locator('.lab pre')).not.toContainText('account')
  await page.getByText('Let guests book without an account').click()
  await drawer.getByText('Roll back').click()
  await drawer.getByText('Restore previous version').click()
  await expect(drawer.getByText('Rolled back')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByText('Send request').click()
  await expect(page.locator('.lab pre')).toContainText('account')
})

test('on mobile, incoming feedback unlocks a discovery and sample traffic proves it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /Delivery policy/ }).click()
  await page.getByText('Autonomous', { exact: true }).click()
  await page.getByText('Enable & ship 1 bet').click()
  await page.getByText('Recognize airport codes in search').click()
  const drawer = page.getByRole('dialog')
  await drawer.getByText('Add signal').click()
  await drawer.getByText('Use example').click()
  await drawer.getByRole('button', { name: 'Add signal' }).click()
  await expect(drawer.getByText('Measuring')).toBeVisible()
  await drawer.getByText('Evidence', { exact: false }).first().click()
  await expect(drawer.getByText(/I searched for CDG/)).toBeVisible()
  for (let i = 0; i < 3; i++) {
    await drawer.getByText('Replay window').click()
    await expect(drawer.getByText('Sample replay')).toHaveCount(i + 1)
  }
  await expect(drawer.getByText('Verified')).toBeVisible()
  await drawer.getByText('Done').click()
  await page.getByRole('button', { name: 'View customer feedback' }).click()
  await expect(page.getByLabel('Signal source')).toHaveValue('feedback')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
