import { test, expect } from '@playwright/test'
import { openDeck, runCommand, footer } from './helpers.js'

test(':slide with no number leaves the deck usable', async ({ page }) => {
  await openDeck(page, '# A\n\n---\n\n# B\n')

  await runCommand(page, 'slide')
  await expect(footer(page)).toContainText('1/2')

  await page.keyboard.press('>')
  await expect(footer(page)).toContainText('2/2')
})

test('u brings back a deleted slide', async ({ page }) => {
  await openDeck(page, '# A\n\n---\n\n# B\n')

  await page.keyboard.press('>')
  await expect(footer(page)).toContainText('2/2')

  await page.keyboard.press('D')
  await page.keyboard.press('y')
  await expect(footer(page)).toContainText('1/1')

  await page.keyboard.press('u')
  await expect(footer(page)).toContainText('2/2')
})

test('pagehide saves the pending edit', async ({ page }) => {
  await openDeck(page, '# A\n')

  await page.keyboard.press('i')
  await page.keyboard.type('x')
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('ardoise:v1:deck')))
  expect(saved).toContain('x')
})

test('opening another deck asks first', async ({ page }) => {
  await openDeck(page, '# A\n')

  await runCommand(page, 'tutor')
  await expect(page.locator('.dialog-message')).toContainText('replaces')

  await page.keyboard.press('n')
  await expect(page.locator('.dialog-message')).toHaveCount(0)
})

test(':theme with no name cycles once', async ({ page }) => {
  await openDeck(page, '# A\n')

  await runCommand(page, 'theme')
  await expect(page.locator('.toast')).toContainText('theme: paper')
})

test('u brings back the order after a move', async ({ page }) => {
  await openDeck(page, '# A\n\n---\n\n# B\n')

  await page.keyboard.press('t')
  await page.keyboard.press('L')
  await expect(page.locator('.thumb-caption')).toHaveText(['B', 'A'])

  await page.keyboard.press('t')
  await page.keyboard.press('u')
  await page.keyboard.press('t')
  await expect(page.locator('.thumb-caption')).toHaveText(['A', 'B'])
})
