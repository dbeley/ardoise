/**
 * Highlighting checks (no browser): the ranges the editor decorates with.
 *
 *   node tests/highlight.test.mjs
 */
import assert from 'node:assert/strict'
import { highlightRanges, knownLanguage } from '../src/lib/highlight.js'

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

const at = (code, ranges, word) => {
  const from = code.indexOf(word)
  return ranges.find((range) => range.from <= from && range.to >= from + word.length)
}

test('an alias resolves to its language', () => {
  assert.equal(knownLanguage('js'), 'js')
  assert.equal(knownLanguage('JS'), 'js')
  assert.equal(knownLanguage('not-a-language'), null)
  assert.equal(knownLanguage(''), null)
})

test('ranges cover the highlighted words', () => {
  const code = 'const a = "text"'
  const ranges = highlightRanges(code, 'js')
  assert.equal(at(code, ranges, 'const')?.className, 'hljs-keyword')
  assert.equal(at(code, ranges, '"text"')?.className, 'hljs-string')
})

test('an unknown language highlights nothing', () => {
  assert.deepEqual(highlightRanges('x = 1', 'not-a-language'), [])
  assert.deepEqual(highlightRanges('x = 1', ''), [])
})

test('entities do not shift the offsets', () => {
  const code = 'const html = "<a>&"'
  const ranges = highlightRanges(code, 'js')
  assert.equal(at(code, ranges, 'const')?.className, 'hljs-keyword')
  // The escaped `&lt;` is four HTML characters for one: the range must still
  // point at the real `<a>&` in the source.
  const value = at(code, ranges, '"<a>&"')
  assert.equal(value?.className, 'hljs-string')
  assert.equal(code.slice(value.from, value.to), '"<a>&"')
})

test('a multi-line token is one range over the source', () => {
  const code = '/* one\n two */\nconst a = 1'
  const ranges = highlightRanges(code, 'js')
  assert.equal(at(code, ranges, 'one')?.className, 'hljs-comment')
  assert.equal(at(code, ranges, 'two')?.className, 'hljs-comment')
  // The editor cuts this range per line: the split itself is checked in the
  // live-preview suite, where the document offsets are known.
  assert.ok(ranges.some((range) => code.slice(range.from, range.to).includes('\n')))
})

test('ranges never overlap each other', () => {
  const ranges = highlightRanges('{ a = "x"; } # hi', 'nix')
  const sorted = [...ranges].sort((a, b) => a.from - b.from)
  for (let i = 1; i < sorted.length; i += 1) {
    assert.ok(sorted[i].from >= sorted[i - 1].to, 'ranges overlap')
  }
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - failures above' : ''}`)
