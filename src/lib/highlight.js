/**
 * highlight.js - syntax highlighting shared by the rendered slide and the
 * live editor.
 *
 * Two consumers, one language table:
 *  - `render.js` asks for HTML, for the slides that are drawn (overview, print,
 *    speaker notes);
 *  - `livepreview.js` asks for `{from, to, className}` ranges, because the
 *    editor decorates a plain markdown document instead of inserting HTML.
 *
 * The ranges come from the same highlighted HTML: highlighting a code block
 * once means the stage and the print cannot disagree.
 */
import hljs from 'highlight.js/lib/core'

import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import bash from 'highlight.js/lib/languages/bash'
import shell from 'highlight.js/lib/languages/shell'
import nix from 'highlight.js/lib/languages/nix'
import rust from 'highlight.js/lib/languages/rust'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import yaml from 'highlight.js/lib/languages/yaml'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import go from 'highlight.js/lib/languages/go'
import c from 'highlight.js/lib/languages/c'
import markdown from 'highlight.js/lib/languages/markdown'
import diff from 'highlight.js/lib/languages/diff'
import ini from 'highlight.js/lib/languages/ini'

for (const [name, lang] of Object.entries({
  javascript,
  typescript,
  bash,
  shell,
  nix,
  rust,
  python,
  json,
  yaml,
  css,
  xml,
  go,
  c,
  markdown,
  diff,
  ini,
})) {
  hljs.registerLanguage(name, lang)
}
hljs.registerAliases(['js', 'jsx'], { languageName: 'javascript' })
hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' })
hljs.registerAliases(['sh', 'zsh', 'console'], { languageName: 'bash' })
hljs.registerAliases(['html', 'svg', 'vue', 'svelte'], { languageName: 'xml' })
hljs.registerAliases(['yml'], { languageName: 'yaml' })
hljs.registerAliases(['md'], { languageName: 'markdown' })
hljs.registerAliases(['toml'], { languageName: 'ini' })

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, name) => {
    if (name[0] === '#') {
      const code =
        name[1] === 'x' || name[1] === 'X'
          ? Number.parseInt(name.slice(2), 16)
          : Number.parseInt(name.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : match
    }
    return ENTITIES[name.toLowerCase()] ?? match
  })
}

/** The language tag we know, or `null`: an unknown fence stays plain text. */
export function knownLanguage(lang) {
  const name = String(lang ?? '').trim().toLowerCase()
  if (!name) return null
  try {
    return hljs.getLanguage(name) ? name : null
  } catch {
    return null
  }
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
}

/** Highlighted HTML, or escaped source when the language is not known. */
export function highlightHtml(code, lang) {
  const language = knownLanguage(lang)
  const source = String(code ?? '')
  if (!language) return escapeHtml(source)
  try {
    return hljs.highlight(source, { language, ignoreIllegals: true }).value
  } catch {
    return escapeHtml(source)
  }
}

/**
 * The highlighted HTML as flat ranges over the source text.
 *
 * A range is one run of characters sharing a class: `{from, to, className}`.
 * Ranges may span a newline; the editor splits them per line, since a
 * CodeMirror mark cannot cross a line break.
 */
export function highlightRanges(code, lang) {
  const language = knownLanguage(lang)
  if (!language) return []

  const html = highlightHtml(code, lang)
  const ranges = []
  const classes = []
  let offset = 0
  let index = 0

  while (index < html.length) {
    if (html[index] === '<') {
      const end = html.indexOf('>', index)
      if (end === -1) break
      const tag = html.slice(index + 1, end)
      if (tag.startsWith('/')) {
        classes.pop()
      } else {
        const name = /class="([^"]*)"/.exec(tag)
        classes.push(name ? name[1] : '')
      }
      index = end + 1
      continue
    }

    let next = html.indexOf('<', index)
    if (next === -1) next = html.length
    const text = decodeEntities(html.slice(index, next))
    const className = [...classes].reverse().find(Boolean)
    if (className && text) {
      ranges.push({ from: offset, to: offset + text.length, className })
    }
    offset += text.length
    index = next
  }

  return ranges
}

/* A slide re-highlights its code on every cursor move: keep the last few
   blocks, keyed by language and source, which is exactly what does not change. */
const CACHE_LIMIT = 64
const cache = new Map()

export function highlightRangesCached(code, lang) {
  const key = `${String(lang ?? '')}\u0000${String(code ?? '')}`
  const hit = cache.get(key)
  if (hit) return hit
  const value = highlightRanges(code, lang)
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value)
  cache.set(key, value)
  return value
}
