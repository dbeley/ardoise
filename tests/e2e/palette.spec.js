import { test, expect } from '@playwright/test'
import { openDeck } from './helpers.js'

test('the first command is selected when the palette opens', async ({ page }) => {
  await openDeck(page, '# T\n\ntext\n')
  // Park the mouse where the list will appear: a list that moves under a
  // still pointer must not steal the selection.
  await page.mouse.move(640, 320)
  await page.keyboard.press(':')
  await expect(page.locator('.command-item.is-active code').first()).toHaveText('next')
})

test('typing narrows the list but keeps the first match selected', async ({ page }) => {
  await openDeck(page, '# T\n\ntext\n')
  await page.mouse.move(640, 320)
  await page.keyboard.press(':')
  await page.keyboard.type('w')
  await expect(page.locator('.command-item.is-active code').first()).toHaveText('save')
})

test('the arrow keys move the selection', async ({ page }) => {
  await openDeck(page, '# T\n\ntext\n')
  await page.mouse.move(640, 320)
  await page.keyboard.press(':')
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.command-item.is-active code').first()).toHaveText('prev')
})

test('hovering an item with a moving mouse selects it', async ({ page }) => {
  await openDeck(page, '# T\n\ntext\n')
  await page.keyboard.press(':')
  const second = page.locator('.command-item').nth(1)
  await second.hover()
  await expect(page.locator('.command-item.is-active code').first()).toHaveText('prev')
})
