import { test, expect } from '@playwright/test'
import { openDeck, runCommand, content, footer } from './helpers.js'

const fontSize = (locator) =>
  locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))

const captions = (page) => page.locator('.thumb-caption')

test('a thumbnail shows the whole slide, shrunk to its box', async ({ page }) => {
  await openDeck(page, '# A title that is long\n\nbody text\n\n---\n\n# B\n')
  await runCommand(page, 'overview')
  await expect(page.locator('.overview-grid')).toBeVisible()

  const thumb = page.locator('.thumb').first()
  const inner = thumb.locator('.thumb-inner')
  const box = await thumb.boundingBox()
  const heading = inner.locator('h1')
  const title = await heading.boundingBox()

  // The type follows the thumb's width instead of keeping the stage's size:
  // a 62px title in a 230px box was the bug.
  expect(await fontSize(heading)).toBeLessThan(box.width / 10)
  expect(await fontSize(heading)).toBeGreaterThan(4)

  // The title starts inside the box and ends inside it: the slide is a
  // miniature, not the top-left corner of a full-size one.
  expect(title.x).toBeGreaterThanOrEqual(box.x)
  expect(title.x + title.width).toBeLessThanOrEqual(box.x + box.width)
})

test('a thumbnail shows the caption under the image', async ({ page }) => {
  await openDeck(page, '# A\n\n![A cat](/favicon.svg)\n')
  await runCommand(page, 'overview')
  await expect(page.locator('.thumb figcaption')).toHaveText('A cat')
})

test('t opens the overview and t closes it', async ({ page }) => {
  await openDeck(page, '# A\n\n---\n\n# B\n')

  await page.keyboard.press('t')
  await expect(page.locator('.overview-grid')).toBeVisible()

  await page.keyboard.press('t')
  await expect(page.locator('.overview-grid')).toHaveCount(0)
})

test('H and L move the selected slide and write the order back', async ({ page }) => {
  await openDeck(page, '# A\n\n---\n\n# B\n\n---\n\n# C\n')
  await page.keyboard.press('t')

  // A is selected first: L twice walks it to the end, H once brings it back.
  await page.keyboard.press('L')
  await expect(captions(page)).toHaveText(['B', 'A', 'C'])
  await page.keyboard.press('L')
  await expect(captions(page)).toHaveText(['B', 'C', 'A'])
  await page.keyboard.press('H')
  await expect(captions(page)).toHaveText(['B', 'A', 'C'])

  // The selection followed the moved slide: enter opens A (second of three).
  await page.keyboard.press('Enter')
  await expect(page.locator('.overview-grid')).toHaveCount(0)
  await expect(content(page)).toContainText('A')
  await expect(footer(page)).toContainText('2/3')
})

test('dragging a thumbnail onto another reorders the slides', async ({ page }) => {
  await openDeck(page, '# A\n\n---\n\n# B\n\n---\n\n# C\n')
  await page.keyboard.press('t')
  await expect(captions(page)).toHaveText(['A', 'B', 'C'])

  // Drop A on the right half of C: it lands after it.
  const target = page.locator('.thumb').nth(2)
  const box = await target.boundingBox()
  await page
    .locator('.thumb')
    .first()
    .dragTo(target, { targetPosition: { x: box.width - 6, y: box.height / 2 } })

  await expect(captions(page)).toHaveText(['B', 'C', 'A'])
})
