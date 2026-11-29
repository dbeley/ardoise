/**
 * deck.js - parse and serialise the ardoise format.
 *
 * Format:
 *   ---
 *   title: Mon sujet
 *   author: David
 *   theme: ardoise
 *   ---
 *   # Slide 1
 *   ...
 *   ---
 *   # Slide 2
 *   <!-- pause -->        reveal the rest on the next step
 *   <!-- note: to say -->  speaker note (never shown on stage)
 *   <!-- layout: center --> centre this slide vertically
 */

const FRONTMATTER_KEYS = ['title', 'author', 'theme', 'subtitle', 'date', 'event']

export function parseFrontmatter(source) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n')
  if (!text.startsWith('---\n')) return { meta: {}, body: text }

  const end = text.indexOf('\n---', 4)
  if (end === -1) return { meta: {}, body: text }

  const head = text.slice(4, end)
  const body = text.slice(end + 4).replace(/^\n+/, '')

  const meta = {}
  for (const line of head.split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/)
    if (!match) continue
    const key = match[1].trim()
    let value = match[2].trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    meta[key] = value
  }
  return { meta, body }
}

/** Split the body into slides on lone `---` lines (outside code blocks and comments). */
export function splitSlides(body) {
  const slides = []
  let buffer = []
  let fenceChar = null
  let inComment = false

  for (const line of body.split('\n')) {
    if (inComment) {
      buffer.push(line)
      if (line.includes('-->')) inComment = false
      continue
    }
    const opening = line.match(/^\s*(`{3,}|~{3,})/)
    if (opening) {
      if (!fenceChar) fenceChar = opening[1][0]
      else if (new RegExp(`^\\s*${fenceChar}{3,}\\s*$`).test(line)) fenceChar = null
      buffer.push(line)
      continue
    }
    if (!fenceChar && /^\s*<!--/.test(line)) {
      buffer.push(line)
      if (!line.includes('-->')) inComment = true
      continue
    }
    if (!fenceChar && /^\s*---\s*$/.test(line)) {
      slides.push(buffer.join('\n'))
      buffer = []
    } else {
      buffer.push(line)
    }
  }
  slides.push(buffer.join('\n'))
  return slides.map((s) => s.replace(/^\n+/, '').replace(/\s+$/, ''))
}

/**
 * Extrait les directives (commentaires HTML) d'une slide brute.
 * Returns the normalised slide: { raw, body, note, layout, segments[] }
 */
export function blockKind(text) {
  const first = text.trimStart()
  if (/^#{1,6}\s/.test(first)) return 'heading'
  if (/^(-|\*|\+|\d+\.)\s/m.test(first) && /^(-|\*|\+|\d+\.)\s/.test(first)) return 'list'
  if (/^(`{3,}|~{3,})/.test(first)) return 'fence'
  if (/^:::\s*[A-Za-z]/.test(first)) return 'box'
  if (/^>/.test(first)) return 'quote'
  if (/^\|/.test(first)) return 'table'
  if (/^(-{3,}|\*{3,})$/.test(first)) return 'rule'
  return 'para'
}

/**
 * Split a slide into blocks (paragraphs, headings, lists, fences, boxes),
 * keeping their exact line range in the slide's markdown.
 *
 * That range is what lets a block be edited without rewriting the file: lines
 * are replaced, so comments (notes, pauses) stay untouched.
 */
export function scanBlocks(raw) {
  const lines = String(raw ?? '').split('\n')
  const blocks = []
  let seg = 0
  let current = null
  let fenceChar = null
  let inBox = false
  let inComment = false

  const push = () => {
    if (!current) return
    const text = current.lines.join('\n').replace(/[ \t]+$/gm, '').replace(/\s+$/, '')
    if (text.trim()) {
      blocks.push({
        ...current,
        startLine: current.startLine,
        endLine: current.endLine === null ? current.startLine : current.endLine,
        text,
        segIndex: seg,
        kind: blockKind(text),
      })
    }
    current = null
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]

    if (inComment) {
      if (line.includes('-->')) inComment = false
      continue
    }

    if (fenceChar) {
      current.lines.push(line)
      current.endLine = i
      if (new RegExp(`^\\s*${fenceChar}{3,}\\s*$`).test(line)) {
        fenceChar = null
        push()
      }
      continue
    }

    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      push()
      fenceChar = line.trim()[0]
      current = { lines: [line], startLine: i, endLine: null }
      continue
    }

    if (inBox) {
      current.lines.push(line)
      current.endLine = i
      if (/^\s*:::\s*$/.test(line)) {
        inBox = false
        push()
      }
      continue
    }

    if (/^\s*:::\s*[A-Za-z]/.test(line)) {
      push()
      inBox = true
      current = { lines: [line], startLine: i, endLine: null }
      continue
    }

    if (/^\s*<!--\s*pause\s*-->\s*$/.test(line)) {
      push()
      seg += 1
      continue
    }

    if (/^\s*<!--/.test(line)) {
      push()
      if (!line.includes('-->')) inComment = true
      continue
    }

    if (!line.trim()) {
      push()
      continue
    }

    if (!current) current = { lines: [], startLine: i, endLine: null }
    current.lines.push(line)
    current.endLine = i
  }
  push()

  return { blocks, segmentCount: blocks.length ? Math.max(...blocks.map((b) => b.segIndex)) + 1 : 1 }
}

/**
 * Lines the cursor can stop on, in order: every line of every block. Blank
 * lines and standalone comments (notes, pauses) belong to no block, so a
 * vertical move never lands on a separator.
 */
export function contentLines(blocks) {
  const lines = []
  for (const block of blocks) {
    for (let line = block.startLine; line <= block.endLine; line += 1) lines.push(line)
  }
  return lines
}

/**
 * Line range covered by `count` blocks starting at `index`, inclusive.
 * A count of blocks, where `lineRange` counts lines.
 */
export function blockLineRange(blocks, index, count = 1) {
  if (!blocks.length) return null
  const from = clampIndex(index, blocks.length)
  const to = clampIndex(from + Math.max(1, count) - 1, blocks.length)
  return { startLine: blocks[from].startLine, endLine: blocks[to].endLine }
}

function clampIndex(value, length) {
  return Math.max(0, Math.min(Math.max(0, Number(value) || 0), length - 1))
}

/** Offsets of `count` whole lines from `line`, trailing newline excluded. */
export function lineRange(raw, line, count = 1) {
  const lines = String(raw ?? '').split('\n')
  const first = clampIndex(line, lines.length)
  const last = clampIndex(first + Math.max(1, Number(count) || 1) - 1, lines.length)
  let from = 0
  for (let i = 0; i < first; i += 1) from += lines[i].length + 1
  let to = from
  for (let i = first; i <= last; i += 1) to += lines[i].length + 1
  return { from, to: to - 1, first, last }
}

/**
 * Offsets `dd`/`yy` remove for `count` lines from `line`.
 *
 * Inside a block they are the lines themselves. When the range takes a whole
 * block away, the blank line that separated it goes too: deleting a paragraph
 * must not leave two blank lines behind, or glue the neighbours together.
 */
export function lineDeleteRange(raw, blocks, line, count = 1) {
  const lines = String(raw ?? '').split('\n')
  const range = lineRange(raw, line, count)
  // A deleted line goes with its newline, or the neighbours would leave a
  // blank line behind (and split a list in two).
  const to = range.last + 1 < lines.length ? lineRange(raw, range.last + 1).from : range.to
  const owner = (blocks ?? []).find((b) => b.startLine <= range.first && range.first <= b.endLine)

  // The block keeps lines before or after the selection: only the selected
  // lines go, each with its newline, so no blank line is left behind.
  if (!owner || range.first > owner.startLine || range.last < owner.endLine) {
    return { from: range.from, to }
  }

  let lastBlock = owner
  for (const block of blocks) {
    if (block.startLine <= range.last) lastBlock = block
  }

  // The separator after the block, or the one before when it ends the slide.
  const after = lastBlock.endLine + 2
  if (after < lines.length) {
    return { from: range.from, to: lineRange(raw, after).from }
  }
  if (range.first > 0 && !lines[range.first - 1].trim()) {
    return { from: lineRange(raw, range.first - 1).from, to: range.to }
  }
  return { from: range.from, to: range.to }
}

/**
 * Where the cursor should land when a slide loads: the first real block, or
 * the end of the raw text when the slide is only a comment (the starter hint).
 * Landing inside a leading `<!-- note -->` would let the first keystroke
 * mangle it.
 */
export function cursorStart(raw) {
  const source = String(raw ?? '')
  const { blocks } = scanBlocks(source)
  if (!blocks.length) return source.length
  let offset = 0
  for (let line = 0; line < blocks[0].startLine; line += 1) {
    const found = source.indexOf('\n', offset)
    if (found === -1) return source.length
    offset = found + 1
  }
  return offset
}

/** Extract directives (HTML comments) from a raw slide. */
export function parseSlide(raw, index) {
  let note = ''
  let layout = ''
  let classes = ''

  const noteRe = /<!--\s*note\s*:\s*([\s\S]*?)-->/g
  let m
  while ((m = noteRe.exec(raw))) {
    const value = m[1].replace(/^\|?\s*\n?/, '').replace(/\s+$/, '')
    const noteLines = value.split('\n').map((l) => l.replace(/^\s{2,}/, ''))
    note = (note ? note + '\n' : '') + noteLines.join('\n').trim()
  }

  const layoutMatch = raw.match(/<!--\s*layout\s*:\s*([A-Za-z-]+)\s*-->/)
  if (layoutMatch) layout = layoutMatch[1].trim()

  const classMatch = raw.match(/<!--\s*class\s*:\s*([\w\s-]+)\s*-->/)
  if (classMatch) classes = classMatch[1].trim()

  const { blocks, segmentCount } = scanBlocks(raw)
  const segments = Array.from({ length: segmentCount }, (_, s) =>
    blocks
      .filter((b) => b.segIndex === s)
      .map((b) => b.text)
      .join('\n\n')
  )

  const title = firstHeading(blocks[0]?.text ?? '') || firstHeading(raw) || `Slide ${index + 1}`

  return {
    index,
    raw: raw.trim(),
    blocks,
    segments,
    segmentCount,
    note,
    layout,
    classes,
    title,
    label: slugify(title),
  }
}

export function parseDeck(source) {
  const { meta, body } = parseFrontmatter(source)
  const raws = splitSlides(body)
  const slides = raws.map((raw, i) => parseSlide(raw, i)).filter((s, i) => {
    // A wholly empty slide at the end of the document is dropped; a slide with
    // only a comment (like the starter hint) is kept.
    return !(s.raw === '' && i === raws.length - 1)
  })
  if (!slides.length) slides.push(parseSlide('', 0))
  slides.forEach((s, i) => {
    s.index = i
  })
  return {
    meta: {
      title: meta.title || 'Sans titre',
      author: meta.author || '',
      subtitle: meta.subtitle || '',
      event: meta.event || '',
      date: meta.date || '',
      theme: meta.theme || '',
      ...meta,
    },
    slides,
    source,
  }
}

export function firstHeading(markdown) {
  const match = String(markdown).match(/^\s{0,3}#{1,2}\s+(.+)$/m)
  if (!match) return ''
  return match[1]
    .replace(/[*_`~]/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .trim()
}

export function slugify(value) {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

/**
 * Update frontmatter keys without touching the rest of the file: unknown keys,
 * comments and the body stay verbatim. An emptied value removes its line; a
 * header left with no key at all is dropped.
 */
export function applyMeta(source, patch = {}) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n')
  const { head, body } = splitHead(text)
  const inner = head ? head.split('\n').slice(1, -1) : []
  const keys = new Set(Object.keys(patch))
  const seen = new Set()
  const next = []

  for (const line of inner) {
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:/)
    const key = match?.[1]
    if (!key || !keys.has(key)) {
      next.push(line)
      continue
    }
    seen.add(key)
    const value = formatMetaValue(patch[key])
    if (value) next.push(`${key}: ${value}`)
  }

  for (const [key, raw] of Object.entries(patch)) {
    if (seen.has(key)) continue
    const value = formatMetaValue(raw)
    if (value) next.push(`${key}: ${value}`)
  }

  if (!next.length) return body
  return `---\n${next.join('\n')}\n---\n\n${body.replace(/^\n+/, '')}`
}

/** Quote only when the value would otherwise break the `key: value` reading. */
function formatMetaValue(value) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (!/[:#"'\n]/.test(text) && !/^\s|^[-?[\]{},&*!|>%@`]/.test(text)) return text
  if (!text.includes('"')) return `"${text}"`
  if (!text.includes("'")) return `'${text}'`
  return `"${text.replace(/"/g, '\\"')}"`
}

/** Separate the YAML header from the body, keeping the header verbatim. */
export function splitHead(source) {
  const text = String(source ?? '').replace(/\r\n?/g, '\n')
  if (!text.startsWith('---\n')) return { head: '', body: text, eol: '\n' }
  const end = text.indexOf('\n---', 4)
  if (end === -1) return { head: '', body: text, eol: '\n' }
  return { head: text.slice(0, end + 4), body: text.slice(end + 4).replace(/^\n+/, '') }
}

function rebuild(source, slideIndex, mutate) {
  const { head, body } = splitHead(source)
  const raws = splitSlides(body)
  if (slideIndex < 0 || slideIndex >= raws.length) return source
  const lines = raws[slideIndex].split('\n')
  const next = mutate(lines)
  if (next === null) return source
  raws[slideIndex] = next.join('\n').replace(/\s+$/, '')
  return `${head}${head ? '\n' : ''}${raws.join('\n\n---\n\n')}\n`
}

/** Replace a block's lines with new text (in-place editing). */
export function applyBlockEdit(source, slideIndex, startLine, endLine, text) {
  return rebuild(source, slideIndex, (lines) => {
    const replacement = String(text ?? '').split('\n')
    const from = Math.max(0, Math.min(startLine, lines.length - 1))
    const to = Math.max(from - 1, Math.min(endLine, lines.length - 1))
    const copy = [...lines]
    copy.splice(from, to - from + 1, ...replacement)
    return copy
  })
}

/**
 * Replace the markdown the editor owns with its text.
 *
 * The text may hold separators (`---`): typing one in the editor adds slides.
 * The buffer then covers `span` slides (how many it covered when it was
 * loaded, or how many it has now), and they are replaced wholesale. Writing
 * the same buffer twice is a no-op instead of stacking a fresh copy of the new
 * slide on every save.
 */
export function applySlideRaw(source, slideIndex, text, span = 1) {
  const { head, body } = splitHead(source)
  const raws = splitSlides(body)
  if (slideIndex < 0 || slideIndex >= raws.length) return source
  const parts = splitSlides(text)
  raws.splice(slideIndex, Math.max(1, span), ...parts)
  return `${head}${head ? '\n' : ''}${raws.join('\n\n---\n\n')}\n`
}

/**
 * Remove a slide from the deck, separator included. The frontmatter stays; the
 * last remaining slide is emptied rather than dropped, so the deck keeps one.
 */
export function removeSlide(source, slideIndex) {
  const { head, body } = splitHead(source)
  const raws = splitSlides(body)
  if (slideIndex < 0 || slideIndex >= raws.length) return source
  raws.splice(slideIndex, 1)
  const prefix = head ? `${head}\n` : ''
  if (!raws.length) return prefix
  return `${prefix}${raws.join('\n\n---\n\n')}\n`
}

/**
 * Move a slide to another position, separators included. The frontmatter stays
 * put; `to` is the slide's final index, as in an array move.
 */
export function moveSlide(source, from, to) {
  const { head, body } = splitHead(source)
  const raws = splitSlides(body)
  const last = raws.length - 1
  if (from < 0 || from > last) return source
  const target = Math.max(0, Math.min(Number(to) || 0, last))
  if (target === from) return source
  const [moved] = raws.splice(from, 1)
  raws.splice(target, 0, moved)
  const prefix = head ? `${head}\n` : ''
  return `${prefix}${raws.join('\n\n---\n\n')}\n`
}

/** Insert a new block right after the given line. */
export function insertBlockAfter(source, slideIndex, afterLine, text) {
  return rebuild(source, slideIndex, (lines) => {
    const copy = [...lines]
    const at = Math.max(0, Math.min(afterLine + 1, copy.length))
    copy.splice(at, 0, '', ...String(text ?? '').split('\n'))
    return copy
  })
}

/** Rebuild clean markdown, one block per paragraph. */
export function serialize(deck) {
  const meta = deck.meta
  const head = [
    '---',
    `title: ${meta.title || 'Sans titre'}`,
    meta.author ? `author: ${meta.author}` : null,
    meta.theme ? `theme: ${meta.theme}` : null,
    '---',
    '',
  ]
    .filter((line) => line !== null)
    .join('\n')

  return `${head}${deck.slides.map((slide) => slide.raw).join('\n\n---\n\n')}\n`
}
