import { test, expect } from '@playwright/test'
import { openDeck } from './helpers.js'

test('enter on a link opens it in a new tab', async ({ page, context }) => {
  await openDeck(page, '# T\n\nsee [the docs](https://example.com/x) here\n')
  await page.keyboard.press('}') // the paragraph
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('l') // inside the link

  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.keyboard.press('Enter'),
  ])
  expect(tab.url()).toBe('https://example.com/x')
  await tab.close()
})

test('a click on a link opens it in a new tab', async ({ page, context }) => {
  await openDeck(page, '# T\n\nsee [the docs](https://example.com/click) here\n')

  const [tab] = await Promise.all([
    context.waitForEvent('page'),
    page.locator('.cm-link').first().click(),
  ])
  expect(tab.url()).toBe('https://example.com/click')
  await tab.close()
})

test('while typing, a plain click places the cursor instead', async ({ page, context }) => {
  await openDeck(page, '# T\n\nsee [the docs](https://example.com/click) here\n')
  await page.keyboard.press('}') // the paragraph
  await page.keyboard.press('i') // insert mode: the label is editable

  let opened = false
  context.on('page', () => (opened = true))
  await page.locator('.cm-link').first().click()
  await page.waitForTimeout(300)
  expect(opened).toBe(false)
})

test('enter off a link opens nothing', async ({ page, context }) => {
  await openDeck(page, '# T\n\nplain text\n')
  await page.keyboard.press('}')

  let opened = false
  context.on('page', () => (opened = true))
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  expect(opened).toBe(false)
})
