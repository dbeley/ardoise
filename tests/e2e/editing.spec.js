import { test, expect } from '@playwright/test'
import { openDeck, content } from './helpers.js'

test('o opens a line below and types on it', async ({ page }) => {
  await openDeck(page, '# T\n\nalpha\nbeta\n')

  await page.keyboard.press('j') // alpha
  await page.keyboard.press('o')
  await page.keyboard.type('new')

  const text = await content(page).innerText()
  expect(text.indexOf('alpha')).toBeLessThan(text.indexOf('new'))
  expect(text.indexOf('new')).toBeLessThan(text.indexOf('beta'))
})

test('O opens a line above and types on it', async ({ page }) => {
  await openDeck(page, '# T\n\nalpha\nbeta\n')

  await page.keyboard.press('j') // alpha
  await page.keyboard.press('j') // beta
  await page.keyboard.press('O')
  await page.keyboard.type('new')

  const text = await content(page).innerText()
  expect(text.indexOf('alpha')).toBeLessThan(text.indexOf('new'))
  expect(text.indexOf('new')).toBeLessThan(text.indexOf('beta'))
})

test('o in a list item keeps the bullet', async ({ page }) => {
  await openDeck(page, '# T\n\n- one\n- two\n')

  await page.keyboard.press('j') // one
  await page.keyboard.press('j') // two
  await page.keyboard.press('o')
  await page.keyboard.type('three')
  await page.keyboard.press('Escape')

  // The marker is hidden on the stage: the list reads as three items.
  const text = await content(page).innerText()
  expect(text.indexOf('two')).toBeLessThan(text.indexOf('three'))
  await expect(page.locator('.cm-line.cm-bullet')).toHaveCount(3)
})

test('o does not open the overview anymore', async ({ page }) => {
  await openDeck(page, '# T\n\nalpha\n')

  await page.keyboard.press('o')
  await expect(page.locator('.overview-grid')).toHaveCount(0)
  await expect(page.locator('.cm-content')).toBeVisible()
})
