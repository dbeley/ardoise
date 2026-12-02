/**
 * keys.js - the keyboard table behind the `?` help.
 * The event handler lives in App.svelte: a new key must be added in both
 * places, or the help starts lying.
 *
 * Model: one cursor inside the deck. The line is the unit of vertical
 * movement and of `dd`/`yy`/`cc`: every content line is a stop, a hard-wrapped
 * paragraph and an item of a code block included. The block is the unit of
 * pacing (`space`, `}`, `{`).
 */

export const KEYMAP = [
  {
    group: 'Move',
    items: [
      { keys: ['j', 'k'], label: 'next / previous line, crossing slides at the edge' },
      { keys: ['}', '{'], label: 'next / previous block (paragraph, list, code), crossing slides' },
      { keys: ['espace'], label: 'next step (then the next slide)' },
      { keys: ['>', 'J', '<', 'K'], label: 'next / previous slide' },
      { keys: ['D'], label: 'delete the current slide (asks first)' },
      { keys: ['/', 'n', 'N'], label: 'search, next / previous match' },
      { keys: ['3', 'G'], label: 'jump to slide 3' },
      { keys: ['gg', 'G'], label: 'first / last block of the slide' },
    ],
  },
  {
    group: 'In the text',
    items: [
      { keys: ['h', 'l'], label: 'character' },
      { keys: ['w', 'b', 'e'], label: 'next word, previous word, word end' },
      { keys: ['0', '$'], label: 'start / end of line' },
      { keys: ['↑', '↓'], label: 'line, keeping the column' },
      { keys: ['2', 'w'], label: 'count on a motion' },
    ],
  },
  {
    group: 'Edit in place',
    items: [
      { keys: ['i'], label: 'type into the text (insert)' },
      { keys: ['a', 'A'], label: 'type after / at end of line' },
      { keys: ['I'], label: 'type at start of line' },
      { keys: ['o', 'O'], label: 'new line below / above' },
      { keys: ['x'], label: 'delete character' },
      { keys: ['r'], label: 'replace a character' },
      { keys: ['y', 'yy'], label: 'yank (y + motion, or the line)' },
      { keys: ['p', 'P'], label: 'paste after / before' },
      { keys: ['"1p'], label: 'paste from register 1-9' },
      { keys: ['Tab', 'Shift+Tab'], label: 'indent / outdent a list item' },
      { keys: ['d', 'w'], label: 'delete (d + motion, d} / d{ to the block edge)' },
      { keys: ['d', 'd'], label: 'delete the line under the cursor' },
      { keys: ['c', 'w'], label: 'change (c + motion)' },
      { keys: ['C'], label: 'change the whole line' },
      { keys: ['enter'], label: 'open the link under the cursor' },
      { keys: ['u'], label: 'undo' },
      { keys: ['esc'], label: 'back to the cursor (normal mode)' },
    ],
  },
  {
    group: 'Select',
    items: [
      { keys: ['v', 'V'], label: 'select characters / whole lines' },
      { keys: ['d', 'x', 'y', 'c'], label: 'delete, yank, change the selection' },
      { keys: ['p', 'P'], label: 'paste over the selection' },
      { keys: ['o'], label: 'swap the two ends' },
      { keys: ['esc'], label: 'cancel the selection' },
    ],
  },
  {
    group: 'Overview',
    items: [
      { keys: ['t'], label: 'open the overview (thumbnails)' },
      { keys: ['h', 'j', 'k', 'l'], label: 'move between slides' },
      { keys: ['H', 'L'], label: 'move the slide left / right (or drag it)' },
      { keys: ['enter', 'espace'], label: 'go to the selected slide' },
      { keys: ['esc'], label: 'close (t does too)' },
    ],
  },
  {
    group: 'Stage',
    items: [
      { keys: ['.'], label: 'black screen' },
      { keys: ['f'], label: 'fullscreen' },
      { keys: ['M'], label: 'speaker window' },
      { keys: ['s'], label: 'download the deck' },
      { keys: [':'], label: 'command palette' },
      { keys: ['+', '-'], label: 'text size' },
      { keys: ['?'], label: 'this help' },
      { keys: ['q'], label: 'close the help' },
    ],
  },
]

export const KEY_ALIASES = {
  ' ': 'espace',
  Spacebar: 'espace',
  ArrowRight: 'l',
  ArrowLeft: 'h',
  ArrowDown: '↓',
  ArrowUp: '↑',
  PageDown: '>',
  PageUp: '<',
  Enter: 'enter',
  Escape: 'esc',
}

/**
 * Digits feed the count buffer, except a lone `0`: that is the motion to the
 * start of the line (`d0`, `10j`), as in Vim.
 */
export function isCountDigit(key, buffer = '') {
  return /^[1-9]$/.test(key) || (key === '0' && buffer !== '')
}

export function normalizeKey(event) {
  if (event.key === ' ') return 'espace'
  if (event.key === 'Esc') return 'esc'
  return KEY_ALIASES[event.key] || event.key
}

/** How a key reads in the help: the internal `espace` id is the space key. */
const PRETTY = { espace: 'space' }

export function prettyKey(key) {
  return PRETTY[key] ?? key
}


