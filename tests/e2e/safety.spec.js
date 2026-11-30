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
