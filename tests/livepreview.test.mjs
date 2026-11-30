/**
 * Live-preview checks: which markers are hidden, which spans are styled, and
 * above all that nothing disappears on the cursor's line.
 *
 *   node tests/livepreview.test.mjs
 */
import assert from 'node:assert/strict'
import { buildDecorations, lineStarts, lineAt, isDelimiterRow } from '../src/lib/livepreview.js'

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

const hiddenIndex = (text, result, needle) => {
  const at = text.indexOf(needle)
  return result.replaces.some((r) => r.from <= at && r.to >= at + needle.length)
}

const marked = (result, text) => result.marks.map((m) => text.slice(m.from, m.to))

/* ---------------- headings ---------------- */

const heading = '## A title\n\nRest.'
test('a heading takes the style of its level', () => {
  const result = buildDecorations(heading, [{ from: heading.length, to: heading.length }])
  assert.ok(result.lines.some((l) => l.line === 0 && l.className.includes('cm-h2')))
})
test('hashes are hidden when the cursor is elsewhere', () => {
  const result = buildDecorations(heading, [{ from: heading.length, to: heading.length }])
  assert.ok(hiddenIndex(heading, result, '## '))
})
test('hashes come back on the cursor line', () => {
  const result = buildDecorations(heading, [{ from: 4, to: 4 }])
  assert.equal(result.replaces.length, 0)
})

/* ---------------- inline ---------------- */

const bold = 'some **bold text** here\n\nanother line'
test('bold is styled and its asterisks hidden', () => {
  const result = buildDecorations(bold, [{ from: bold.length, to: bold.length }])
  assert.deepEqual(marked(result, bold), ['bold text'])
  assert.ok(hiddenIndex(bold, result, '**'))
  assert.equal(result.lines.length, 0)
})
test('bold markers come back on their own line', () => {
  const result = buildDecorations(bold, [{ from: 4, to: 4 }])
  assert.equal(result.replaces.length, 0)
  assert.deepEqual(marked(result, bold), ['bold text'])
})

const mixed = 'some *slanted*, some `code` and a [link](https://x.y)\n\nrest'
test('italic, inline code and link are detected', () => {
  const result = buildDecorations(mixed, [{ from: mixed.length, to: mixed.length }])
  assert.deepEqual(marked(result, mixed), ['slanted', 'code', 'link'])
})
test('the link hides its brackets and URL', () => {
  const result = buildDecorations(mixed, [{ from: mixed.length, to: mixed.length }])
  assert.ok(hiddenIndex(mixed, result, '['))
  assert.ok(hiddenIndex(mixed, result, '](https://x.y)'))
  assert.ok(!hiddenIndex(mixed, result, 'link]'))
})
test('inline code content is not parsed as markdown', () => {
  const line = 'a `**not bold**` here'
  const result = buildDecorations(line, [{ from: line.length, to: line.length }])
  assert.equal(result.marks.length, 1)
  assert.equal(line.slice(result.marks[0].from, result.marks[0].to), '**not bold**')
})

/* ---------------- lists and quotes ---------------- */

const list = '- one bullet\n- another one'
test('bullets are styled and the dash hidden', () => {
  const result = buildDecorations(list, [{ from: list.length, to: list.length }])
  assert.equal(result.lines.filter((l) => l.className === 'cm-bullet').length, 2)
  assert.ok(hiddenIndex(list, result, '- '))
})
test('a numbered list keeps its numbers', () => {
  const result = buildDecorations('1. one\n2. two', [{ from: 0, to: 0 }])
  assert.equal(result.replaces.length, 0)
})
test('a nested bullet keeps its indent for the line decoration', () => {
  const nested = '- one\n  - child'
  const result = buildDecorations(nested, [{ from: 0, to: 0 }])
  const child = result.lines.find((l) => l.line === 1)
  assert.equal(child.className, 'cm-bullet')
  assert.equal(child.indent, 2)
  assert.ok(hiddenIndex(nested, result, '  - '))
})

/* ---------------- blocks ---------------- */

const fence = '```nix\n{ a = "**not bold**"; }\n```'
test('inside a code block markdown is not parsed, the code is highlighted', () => {
  const result = buildDecorations(fence, [{ from: 0, to: 0 }])
  assert.equal(result.lines.filter((l) => l.className.startsWith('cm-fence')).length, 3)
  // No markdown styling: `**not bold**` stays a string, and the fence itself
  // is not a comment or a heading.
  assert.ok(!result.marks.some((mark) => mark.className.startsWith('cm-')))
  assert.ok(result.marks.some((mark) => mark.className.includes('hljs-string')))
  assert.ok(result.marks.some((mark) => mark.className.includes('hljs-attr')))
})
test('a code mark never crosses a line break', () => {
  const text = '```js\n/* one\n * two */\n```'
  const result = buildDecorations(text, [{ from: 0, to: 0 }])
  assert.ok(result.marks.length > 0)
  for (const mark of result.marks) {
    assert.ok(!text.slice(mark.from, mark.to).includes('\n'), 'mark spans a newline')
  }
})
test('a fence without a language stays plain', () => {
  const result = buildDecorations('```\nplain **text**\n```', [{ from: 0, to: 0 }])
  assert.equal(result.marks.length, 0)
})
test('an unclosed fence is highlighted too', () => {
  const result = buildDecorations('```js\nconst a = 1', [{ from: 0, to: 0 }])
  assert.ok(result.marks.some((mark) => mark.className.includes('hljs-keyword')))
})
test('a comment is flagged as such', () => {
  const text = '<!-- note: to say -->'
  const result = buildDecorations(text, [{ from: 0, to: 0 }])
  assert.equal(result.lines[0].className, 'cm-comment')
})
test('every line of a multi-line comment stays a comment', () => {
  const text = '<!-- note: first\n---\nsecond -->\n\ntext'
  const result = buildDecorations(text, [{ from: text.length, to: text.length }])
  const comments = result.lines.filter((l) => l.className === 'cm-comment')
  assert.equal(comments.length, 3)
  assert.equal(result.marks.length, 0)
  assert.equal(result.replaces.length, 0)
})
test('a callout keeps its fence lines', () => {
  const result = buildDecorations('::: key\nsome text\n:::', [{ from: 0, to: 0 }])
  assert.equal(result.lines.filter((l) => l.className === 'cm-box-line').length, 2)
})
test('a horizontal rule is detected', () => {
  const result = buildDecorations('---', [{ from: 0, to: 0 }])
  assert.equal(result.lines[0].className, 'cm-rule')
})

/* ---------------- images ---------------- */

test('an image line becomes a widget away from the cursor', () => {
  const text = '![A cat|60%](https://x/y.jpg)\n\ntext'
  const idle = buildDecorations(text, [{ from: text.length, to: text.length }])
  const widget = idle.replaces.find((replace) => replace.widget)
  assert.deepEqual(widget.widget, {
    type: 'image',
    src: 'https://x/y.jpg',
    alt: 'A cat',
    width: 60,
  })
})

test('an inline image hides its bang and is not a link', () => {
  const text = '# T\n\nsee ![a cat](u.png) here\n'
  const { replaces, marks } = buildDecorations(text, [{ from: 0, to: 0 }])
  const hidden = replaces.map((replace) => text.slice(replace.from, replace.to)).join('')
  // The bang is part of what gets hidden, along with the brackets and the URL.
  assert.equal(hidden, '![](u.png)')
  assert.equal(marks.filter((mark) => mark.className === 'cm-link').length, 0)
})

test('the cursor line keeps the image markup', () => {
  const text = '![A cat|60%](https://x/y.jpg)\n\ntext'
  const active = buildDecorations(text, [{ from: 2, to: 2 }])
  assert.equal(active.replaces.some((replace) => replace.widget), false)
})

/* ---------------- tables ---------------- */

const table = '| a | b |\n|---|---|\n| 1 | 2 |'

test('a table away from the cursor becomes one block widget', () => {
  const text = `# T\n\n${table}\n\nrest`
  const result = buildDecorations(text, [{ from: 0, to: 0 }])
  const widget = result.replaces.find((replace) => replace.widget?.type === 'table')
  assert.ok(widget, 'no table widget')
  assert.equal(widget.block, true)
  assert.equal(widget.widget.text, table)
  // The whole run, without its trailing newline.
  assert.equal(widget.from, text.indexOf('| a'))
  assert.equal(widget.to, text.indexOf('\n\nrest'))
  assert.ok(!result.lines.some((line) => line.className === 'cm-table'))
})

test('the cursor inside the table keeps its markdown', () => {
  const text = `# T\n\n${table}\n\nrest`
  const at = text.indexOf('| 1 |')
  const result = buildDecorations(text, [{ from: at, to: at }])
  assert.ok(!result.replaces.some((replace) => replace.widget?.type === 'table'))
  assert.equal(result.lines.filter((line) => line.className === 'cm-table').length, 3)
})

test('a run without a delimiter row is not a table', () => {
  const text = '| a | b |\n| 1 | 2 |'
  const result = buildDecorations(text, [{ from: 0, to: 0 }])
  assert.ok(!result.replaces.some((replace) => replace.widget?.type === 'table'))
})

test('a lone pipe line is not a table', () => {
  const result = buildDecorations('|\n\ntext', [{ from: 0, to: 0 }])
  assert.ok(!result.replaces.some((replace) => replace.widget?.type === 'table'))
})

test('a pipe line inside a fence stays code', () => {
  const text = '```\n| a | b |\n|---|---|\n```'
  const result = buildDecorations(text, [{ from: 0, to: 0 }])
  assert.ok(!result.replaces.some((replace) => replace.widget?.type === 'table'))
})

test('the delimiter row is recognised', () => {
  assert.ok(isDelimiterRow('|---|---|'))
  assert.ok(isDelimiterRow('| :-- | --: |'))
  assert.ok(isDelimiterRow('|---|'))
  assert.ok(!isDelimiterRow('| a | b |'))
  assert.ok(!isDelimiterRow('|'))
})

/* ---------------- positions ---------------- */

test('lines are located by offset', () => {
  const text = 'a\nbb\n\nccc'
  const starts = lineStarts(text)
  assert.deepEqual(starts, [0, 2, 5, 6])
  assert.equal(lineAt(starts, 0), 0)
  assert.equal(lineAt(starts, 3), 1)
  assert.equal(lineAt(starts, 6), 3)
})

test('a multi-line selection keeps syntax visible across it', () => {
  const text = '## title\n\n**bold**'
  const result = buildDecorations(text, [{ from: 0, to: text.length }])
  assert.equal(result.replaces.filter((r) => r.from < text.indexOf('**')).length, 0)
})

console.log(`\n${passed} checks passed${process.exitCode ? ' - failures above' : ''}`)
