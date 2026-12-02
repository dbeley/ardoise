/**
 * Keyboard checks (no browser): how a key is normalised, when a digit is a
 * count rather than a motion, and whether the `?` help still covers the keys
 * the handler in App.svelte actually handles.
 *
 *   node tests/keys.test.mjs
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isCountDigit, normalizeKey, prettyKey, KEYMAP } from '../src/lib/keys.js'

let passed = 0
const test = (name, fn) => {
  try {
    fn()
    passed += 1
    console.log(`  ok   ${name}`)
  } catch (error) {
    console.log(`  FAIL ${name}\n       ${error.message}`)
    process.exitCode = 1
  }
}

const APP = readFileSync(new URL('../src/App.svelte', import.meta.url), 'utf8')

/** Every key the handler names, whether as a `case` or a `key === 'x'` test. */
function handledKeys(source) {
  const keys = new Set()
  for (const match of source.matchAll(/^\s*case '([^']+)':/gm)) keys.add(match[1])
  for (const match of source.matchAll(/key === '([^']+)'/g)) keys.add(match[1])
  for (const name of ['TEXT_KEYS', 'MOTION_KEYS', 'VISUAL_MOTIONS']) {
    const block = source.match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`))
    const list = block?.[1] ?? ''
    for (const match of list.matchAll(/'([^']+)'/g)) keys.add(match[1])
  }
  return keys
}

/** Every key a help row shows: `gg`, `yy` and `"1p` are shown as typed. */
function documentedKeys(keymap) {
  const keys = new Set()
  for (const group of keymap) {
    for (const item of group.items) {
      for (const raw of item.keys) {
        const label = String(raw)
        if (label === 'Shift+Tab') {
          keys.add('Tab')
        } else if (['Tab', 'enter', 'esc', 'espace'].includes(label)) {
          keys.add(label)
        } else {
          for (const character of label) {
            if (!/[1-9]/.test(character)) keys.add(character === ' ' ? 'espace' : character)
          }
        }
      }
    }
  }
  return keys
}

await test('a lone 0 is a motion, not a count', () => {
  assert.equal(isCountDigit('0', ''), false)
})

await test('0 extends an existing count', () => {
  assert.equal(isCountDigit('0', '1'), true)
  assert.equal(isCountDigit('0', '12'), true)
})

await test('1-9 always start a count', () => {
  for (const digit of '123456789') assert.equal(isCountDigit(digit, ''), true)
})

await test('letters are not count digits', () => {
  assert.equal(isCountDigit('j', ''), false)
  assert.equal(isCountDigit('$', ''), false)
})

await test('the stage aliases follow the new keys', () => {
  assert.equal(normalizeKey({ key: 'PageDown' }), '>')
  assert.equal(normalizeKey({ key: 'PageUp' }), '<')
  assert.equal(normalizeKey({ key: ' ' }), 'espace')
})

await test('the help documents every key the handler handles', () => {
  // `=`/`_` are the Vim aliases of `+`/`-`; `Y` confirms like `y` in the dialog.
  const local = new Set(['=', '_', 'Y'])
  const documented = documentedKeys(KEYMAP)
  const missing = [...handledKeys(APP)]
    .filter((key) => !documented.has(key) && !local.has(key))
    .sort()
  assert.deepEqual(missing, [], `not in KEYMAP: ${missing.join(' ')}`)
})

await test('the help does not invent a key', () => {
  const handled = handledKeys(APP)
  const invented = [...documentedKeys(KEYMAP)].filter((key) => !handled.has(key)).sort()
  assert.deepEqual(invented, [], `not handled in App.svelte: ${invented.join(' ')}`)
})

await test('the help calls the space key space', () => {
  assert.equal(prettyKey('espace'), 'space')
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - failures above' : ''}`)
