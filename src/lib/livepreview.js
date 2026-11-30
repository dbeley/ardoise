/**
 * livepreview.js - decorate a markdown document for live-preview editing.
 *
 * Markdown stays the source. Syntax is hidden everywhere except on the lines
 * holding the selection, so you can fix a stray `**` without leaving the
 * rendered view.
 *
 * This module is pure (no DOM): it takes a string plus selection offsets and
 * returns plain decoration descriptors. `editor.js` turns them into CodeMirror
 * objects, and the tests can check the parsing without a browser.
 */

import { parseImageLine } from './images.js'
import { highlightRangesCached } from './highlight.js'

const FENCE = /^\s*(`{3,}|~{3,})/
const HEADING = /^(#{1,6})\s+/
const BULLET = /^(\s*)([-*+])\s+/
const ORDERED = /^(\s*)(\d+\.)\s+/
const QUOTE = /^(\s*)>\s?/
const BOX = /^\s*:::/
const COMMENT = /^\s*<!--/

/** `|---|`, `| :-- | --: |`: the line that makes a run of pipes a table. */
export function isDelimiterRow(line) {
  const cells = String(line ?? '')
    .split('|')
    .map((cell) => cell.trim())
    .filter(Boolean)
  return cells.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell))
}
export function lineStarts(text) {
  const starts = [0]
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') starts.push(i + 1)
  }
  return starts
}

export function lineAt(starts, pos) {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (starts[mid] <= pos) low = mid
    else high = mid - 1
  }
  return low
}

/** Split a line into inline code spans, so markdown is not parsed inside them. */
function codeSpans(line) {
  const spans = []
  const re = /`([^`]+)`/g
  let match
  while ((match = re.exec(line))) {
    spans.push({ from: match.index, to: match.index + match[0].length, inner: [match.index + 1, match.index + 1 + match[1].length] })
  }
  return spans
}

function overlaps(spans, from, to) {
  return spans.some((span) => from < span.to && to > span.from)
}

/**
 * The language of a fence's opening line: ````js title=…` keeps only `js`.
 * The info string is markdown's, not ours: the first word is the language.
 */
function fenceLanguage(line, marker) {
  return String(line ?? '')
    .slice(marker.length)
    .trim()
    .split(/\s+/)[0]
}

/**
 * Highlighted ranges for a whole fenced block, mapped back to the document.
 *
 * Highlighting runs on the block at once (a comment or a string can span
 * lines), but a CodeMirror mark may not cross a line break: every range is
 * cut at the line boundaries it covers.
 */
function codeMarks(text, fence) {
  if (!fence.lines.length) return []
  const first = fence.lines[0].start
  const last = fence.lines[fence.lines.length - 1].end
  const code = text.slice(first, last)
  const ranges = highlightRangesCached(code, fence.lang)
  if (!ranges.length) return []

  const starts = lineStarts(code)
  const marks = []
  for (const range of ranges) {
    const firstLine = lineAt(starts, range.from)
    const lastLine = lineAt(starts, Math.max(range.from, range.to - 1))
    for (let line = firstLine; line <= lastLine; line += 1) {
      const start = starts[line]
      const end = line + 1 < starts.length ? starts[line + 1] - 1 : code.length
      const from = Math.max(range.from, start)
      const to = Math.min(range.to, end)
      if (to > from) marks.push({ from: first + from, to: first + to, className: range.className })
    }
  }
  return marks
}

/**
 * @param {string} text slide markdown
 * @param {{from:number,to:number}[]} selections cursor offsets in the document
 * @returns {{lines: {line:number, className:string}[], marks: {from:number,to:number,className:string}[], replaces: {from:number,to:number}[]}}
 */
export function buildDecorations(text, selections = []) {
  const starts = lineStarts(text)
  const active = new Set()
  for (const selection of selections) {
    const from = lineAt(starts, Math.max(0, Math.min(selection.from, text.length)))
    const to = lineAt(starts, Math.max(0, Math.min(selection.to, text.length)))
    for (let line = from; line <= to; line += 1) active.add(line)
  }

  const lines = []
  const marks = []
  const replaces = []

  let fence = null
  let comment = false

  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const end = index + 1 < starts.length ? starts[index + 1] - 1 : text.length
    const line = text.slice(start, end)
    const isActive = active.has(index)

    // Multi-line comments stay styled as comments, never parsed as markdown.
    if (comment) {
      lines.push({ line: index, className: 'cm-comment' })
      if (line.includes('-->')) comment = false
      continue
    }

    // Code blocks: markdown is never parsed inside, but the code is
    // highlighted with its language, exactly as the rendered slide is.
    const fenceMatch = line.match(FENCE)
    if (fenceMatch) {
      if (!fence) {
        fence = {
          lang: fenceLanguage(line, fenceMatch[0]),
          lines: [],
        }
        lines.push({ line: index, className: 'cm-fence cm-fence-open' })
        continue
      }
      marks.push(...codeMarks(text, fence))
      fence = null
      lines.push({ line: index, className: 'cm-fence cm-fence-close' })
      continue
    }
    if (fence) {
      fence.lines.push({ start, end })
      lines.push({ line: index, className: 'cm-fence' })
      continue
    }

    if (COMMENT.test(line)) {
      lines.push({ line: index, className: 'cm-comment' })
      if (!line.includes('-->')) comment = true
      continue
    }

    if (BOX.test(line)) {
      lines.push({ line: index, className: 'cm-box-line' })
      continue
    }

    const image = parseImageLine(line)
    if (image) {
      if (!isActive) {
        replaces.push({ from: start, to: end, widget: { type: 'image', ...image } })
      }
      lines.push({ line: index, className: 'cm-image-line' })
      continue
    }

    // A table is one block: away from the cursor the whole run is drawn as a
    // table, on it the source comes back so the cells can be typed.
    if (line.startsWith('|')) {
      let last = index
      const run = [line]
      while (last + 1 < starts.length) {
        const nextStart = starts[last + 1]
        const nextEnd = last + 2 < starts.length ? starts[last + 2] - 1 : text.length
        const next = text.slice(nextStart, nextEnd)
        if (!next.startsWith('|')) break
        last += 1
        run.push(next)
      }
      const lastEnd = last + 1 < starts.length ? starts[last + 1] - 1 : text.length
      const touched = run.some((_, offset) => active.has(index + offset))
      if (!touched && run.length > 1 && isDelimiterRow(run[1])) {
        replaces.push({
          from: start,
          to: lastEnd,
          block: true,
          widget: { type: 'table', text: text.slice(start, lastEnd) },
        })
      } else {
        for (let offset = 0; offset < run.length; offset += 1) {
          lines.push({ line: index + offset, className: 'cm-table' })
        }
      }
      index = last
      continue
    }

    let contentStart = 0

    const heading = line.match(HEADING)
    if (heading) {
      const level = heading[1].length
      lines.push({ line: index, className: `cm-heading cm-h${Math.min(level, 4)}` })
      if (!isActive) {
        replaces.push({ from: start, to: start + heading[0].length })
        contentStart = heading[0].length
      }
    } else {
      const bullet = line.match(BULLET)
      const ordered = line.match(ORDERED)
      const quote = line.match(QUOTE)

      if (bullet) {
        lines.push({ line: index, className: 'cm-bullet', indent: bullet[1].length })
        if (!isActive) {
          replaces.push({ from: start, to: start + bullet[0].length })
          contentStart = bullet[0].length
        }
      } else if (ordered) {
        lines.push({ line: index, className: 'cm-ordered' })
      } else if (quote) {
        lines.push({ line: index, className: 'cm-quote' })
        if (!isActive) {
          replaces.push({ from: start, to: start + quote[0].length })
          contentStart = quote[0].length
        }
      } else if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
        lines.push({ line: index, className: 'cm-rule' })
      }
    }

    // Markdown inline, hors code.
    const code = codeSpans(line)
    for (const span of code) {
      marks.push({
        from: start + span.inner[0],
        to: start + span.inner[1],
        className: 'cm-code',
      })
      if (!isActive) {
        replaces.push({ from: start + span.from, to: start + span.inner[0] })
        replaces.push({ from: start + span.inner[1], to: start + span.to })
      }
    }

    const inline = (regex, className, markerLength) => {
      regex.lastIndex = 0
      let match
      while ((match = regex.exec(line))) {
        const from = match.index
        const to = match.index + match[0].length
        if (to <= contentStart) continue
        if (overlaps(code, from, to)) continue

        if (className) {
          marks.push({ from: start + from + markerLength, to: start + to - markerLength, className })
        }
        if (!isActive) {
          if (className === 'cm-link') {
            // [texte](url) : on garde le texte, on retire les crochets et l'URL.
            const closeBracket = line.indexOf('](', from)
            replaces.push({ from: start + from, to: start + from + 1 })
            replaces.push({ from: start + closeBracket, to: start + to })
          } else {
            replaces.push({ from: start + from, to: start + from + markerLength })
            replaces.push({ from: start + to - markerLength, to: start + to })
          }
        }
        if (match[0].length === 0) regex.lastIndex += 1
      }
    }

    // Links: asymmetric markers, handled separately.
    const linkRe = /\[([^\]]+)\]\(([^)]+)\)/g
    let link
    while ((link = linkRe.exec(line))) {
      const from = link.index
      const to = link.index + link[0].length
      if (to <= contentStart || overlaps(code, from, to)) continue
      const textFrom = from + 1
      const textTo = textFrom + link[1].length
      // `![alt](src)` is an image: hide its bang too, and do not style the
      // alt as a link (there is nothing to follow).
      const image = from > 0 && line[from - 1] === '!'
      if (!image) {
        marks.push({ from: start + textFrom, to: start + textTo, className: 'cm-link' })
      }
      if (!isActive) {
        replaces.push({ from: start + (image ? from - 1 : from), to: start + textFrom })
        replaces.push({ from: start + textTo, to: start + to })
      }
    }

    inline(/\*\*([^*]+)\*\*/g, 'cm-strong', 2)
    inline(/__([^_]+)__/g, 'cm-strong', 2)
    inline(/~~([^~]+)~~/g, 'cm-strike', 2)
    inline(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, 'cm-em', 1)
  }

  // An unclosed fence still highlights: the slide is being typed.
  if (fence) marks.push(...codeMarks(text, fence))

  marks.sort((a, b) => a.from - b.from || a.to - b.to)
  return { lines, marks, replaces }
}
