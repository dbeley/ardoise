<script>
  import { onMount, tick, untrack } from 'svelte'
  import { parseDeck, applySlideRaw, applyMeta, slugify, scanBlocks, splitSlides, cursorStart, contentLines, lineRange, lineDeleteRange, removeSlide, moveSlide } from './lib/deck.js'
  import { normalizeKey, isCountDigit } from './lib/keys.js'
  import { move, operatorRange, clamp, listIndent } from './lib/motions.js'
  import { lineStarts, lineAt } from './lib/livepreview.js'
  import { setDocument, setReadOnly, setPending, setFind, markVisualLine } from './lib/editor.js'
  import { undo as editorUndo } from '@codemirror/commands'
  import { storage, download } from './lib/storage.js'
  import { imageMarkdown, imageInsertion } from './lib/images.js'
  import { codeInsertion } from './lib/code.js'
  import { visualRange } from './lib/visual.js'
  import { tableInsertion, parseTableSize } from './lib/tables.js'
  import { linkMarkdown, linkInsertion, linkAt } from './lib/links.js'
  import { normalizeUrl } from './lib/urls.js'
  import {
    pushRegister,
    pickRegister,
    registerCopies,
    charwisePaste,
    linewisePaste,
  } from './lib/registers.js'
  import { findMatches, firstMatch, stepMatch } from './lib/search.js'
  import SlideView from './components/SlideView.svelte'
  import SlideEditor from './components/SlideEditor.svelte'
  import Chrome from './components/Chrome.svelte'
  import CommandBar from './components/CommandBar.svelte'
  import SearchBar from './components/SearchBar.svelte'
  import HelpOverlay from './components/HelpOverlay.svelte'
  import Overview from './components/Overview.svelte'
  import ImageDialog from './components/ImageDialog.svelte'
  import LinkDialog from './components/LinkDialog.svelte'
  import MetaDialog from './components/MetaDialog.svelte'
  import ConfirmDialog from './components/ConfirmDialog.svelte'
  import starter from '../decks/starter.md?raw'
  import tutorial from '../decks/tutor.md?raw'

  const THEMES = ['ardoise', 'paper', 'gruvbox', 'nord']
  const SCALE_MIN = 0.8
  const SCALE_MAX = 2
  const params = new URLSearchParams(location.search)
  const TEXT_KEYS = ['h', 'l', 'w', 'b', 'e', '0', '$', '↑', '↓']
  // Motions an operator accepts: characters, lines, and whole blocks (`d}`).
  const MOTION_KEYS = [...TEXT_KEYS, '{', '}']
  // Motions that drag a visual selection; every other key acts on it.
  const VISUAL_MOTIONS = [...MOTION_KEYS, 'j', 'k', 'g', 'G']

  /* ---------- state ---------- */

  let source = $state(storage.deckSource() ?? starter)
  let deck = $derived(parseDeck(source))

  let slideIndex = $state(0)
  let mode = $state('present')
  let view = $state(null)
  let docText = $state('')
  let cursor = $state(0)

  let theme = $state(THEMES.includes(params.get('theme')) ? params.get('theme') : storage.theme())
  let typeScale = $state(clamp(Number(storage.scale()) || 1, SCALE_MIN, SCALE_MAX))
  let raw = $state(params.get('raw') === '1')
  let toastMsg = $state('')
  let overviewCursor = $state(0)
  let printAll = $state(false)
  let stageEl = $state(null)
  let fileInput = $state(null)
  let confirmMessage = $state('')
  let confirmAction = null
  // The one deck-level change CodeMirror cannot undo: a slide delete or move.
  let undoState = null

  let countBuf = ''
  let pendingOp = null
  let pendingCount = 1
  let replaceArmed = 0
  let registers = $state([])
  let registerIndex = 1
  let registerArmed = false
  let lastQuery = ''
  let searchInitial = ''
  let lastG = 0
  let writeTimer = null
  let wantedLine = 0
  let loadedKey = ''
  // How many slides the editor buffer covers: a typed `---` makes it grow.
  let loadedSpan = 1
  // `V`: the visual selection takes whole lines instead of characters.
  let visualLine = $state(false)
  let docVersion = $state(0)
  let lastPending = -1

  let slide = $derived(deck.slides[slideIndex] ?? deck.slides[0] ?? null)
  let total = $derived(deck.slides.length || 1)

  /* Blocks come from the live document, never from the saved source. */
  let docBlocks = $derived(scanBlocks(docText).blocks)
  let docLines = $derived(contentLines(docBlocks))
  let starts = $derived(lineStarts(docText))
  let cursorLine = $derived(lineAt(starts, clamp(cursor, 0, docText.length)))

  let blockIndex = $derived.by(() => {
    let found = 0
    docBlocks.forEach((block, i) => {
      if (block.startLine <= cursorLine) found = i
    })
    return found
  })

  let seg = $derived(docBlocks[blockIndex]?.segIndex ?? 0)
  let segmentCount = $derived(
    docBlocks.length ? Math.max(...docBlocks.map((b) => b.segIndex)) + 1 : 1
  )

  let progress = $derived(
    Math.min(100, ((slideIndex + (seg + 1) / Math.max(1, segmentCount)) / total) * 100)
  )

  let toastTimer = null
  function showToast(message) {
    toastMsg = message
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (toastMsg = ''), 2200)
  }

  /* ---------- persistence ---------- */

  $effect(() => {
    document.documentElement.dataset.theme = theme
    storage.saveTheme(theme)
  })

  $effect(() => {
    document.documentElement.style.setProperty('--type-scale', String(typeScale))
    storage.saveScale(typeScale)
  })

  $effect(() => {
    document.body.classList.toggle('is-raw', raw)
  })

  $effect(() => {
    storage.saveSlide(slideIndex)
  })

  let saveTimer = null
  $effect(() => {
    const value = source
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => storage.saveDeckSource(value), 400)
  })

  /* ---------- speaker window ---------- */

  let channel = null
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel('ardoise')
    channel.addEventListener('message', (event) => {
      if (event.data?.type === 'hello') postState()
    })
  }

  function postState() {
    channel?.postMessage({
      type: 'state',
      index: slideIndex,
      step: seg,
      steps: segmentCount,
      total,
      title: slide?.title ?? '',
      next: deck.slides[slideIndex + 1]?.title ?? '',
      note: slide?.note ?? '',
      deckTitle: deck.meta.title,
    })
  }

  $effect(() => {
    void slideIndex
    void seg
    void segmentCount
    void total
    void deck
    postState()
  })

  function openPresenter() {
    const url = new URL(location.href)
    url.search = '?presenter=1'
    window.open(url.toString(), 'ardoise-presenter', 'width=1000,height=740')
    showToast('speaker window opened')
  }

  /* ---------- startup ---------- */

  onMount(async () => {
    const wanted = params.has('slide') ? Number(params.get('slide')) - 1 : storage.slide()
    slideIndex = clamp(Number.isFinite(wanted) ? wanted : 0, 0, total - 1)
    applyDeckTheme(deck.meta)

    if (params.get('deck')) {
      try {
        const response = await fetch(params.get('deck'))
        if (!response.ok) throw new Error(String(response.status))
        source = await response.text()
        slideIndex = 0
        docVersion += 1
        applyDeckTheme(deck.meta)
        showToast('deck loaded from URL')
      } catch {
        showToast('deck introuvable')
      }
    }

    setMode('present')
  })

  onMount(() => {
    // Closing the tab inside the 300ms write window must not lose the edit.
    const flush = () => {
      flushWrite()
      storage.saveDeckSource(source)
    }
    window.addEventListener('pagehide', flush)
    return () => window.removeEventListener('pagehide', flush)
  })

  /* ---------- document ---------- */

  function text() {
    return view?.state.doc.toString() ?? ''
  }

  function head() {
    return view?.state.selection.main.head ?? 0
  }

  function place(position) {
    if (!view) return
    const target = clamp(position, 0, view.state.doc.length)
    view.dispatch({ selection: { anchor: target }, scrollIntoView: true })
    view.focus()
  }

  /** Move the cursor; in visual mode, drag the selection's head with it. */
  function goTo(position) {
    if (!view) return
    const target = clamp(position, 0, view.state.doc.length)
    if (mode !== 'visual') {
      place(target)
      return
    }
    const anchor = view.state.selection.main.anchor
    view.dispatch({ selection: { anchor, head: target }, scrollIntoView: true })
    view.focus()
  }

  /** `v` / `V`: start a selection at the cursor, characters or whole lines. */
  function startVisual(linewise = false) {
    if (!view) return
    const at = head()
    setMode('visual')
    visualLine = linewise
    // `V` shows a whole line at once, as Vim does; `v` starts on the
    // character under the cursor and grows from there.
    view.dispatch({
      selection: linewise
        ? { anchor: lineStart(), head: lineEnd() }
        : { anchor: at, head: at },
    })
    view.focus()
  }

  /** `V` from `v` (or the reverse): grow the selection to whole lines. */
  function selectWholeLines() {
    if (!view) return
    const { anchor, head: end } = view.state.selection.main
    const starts = lineStarts(text())
    const forward = end >= anchor
    const first = lineAt(starts, Math.min(anchor, end))
    const last = lineAt(starts, Math.max(anchor, end))
    const from = starts[first]
    const to = last + 1 < starts.length ? starts[last + 1] - 1 : text().length
    view.dispatch({
      selection: forward ? { anchor: from, head: to } : { anchor: to, head: from },
    })
    view.focus()
  }

  /** Leave visual mode, folding the selection back to `at` (the head by default). */
  function stopVisual(at = null) {
    const target = at ?? head()
    visualLine = false
    setMode('present')
    place(target)
  }

  /** `d`/`x`, `y`, `c` in visual mode: act on the selection. */
  function applyVisual(op) {
    if (!view) return
    const value = text()
    const range = visualRange(value, view.state.selection.main, {
      linewise: visualLine,
      blocks: docBlocks,
    })
    if (range.to <= range.from) {
      stopVisual()
      return
    }
    // A whole blank line keeps nothing in the register, but `V` `d` on it
    // must still remove the line.
    const kept = value.slice(range.keptFrom, range.keptTo)
    if (kept) remember(kept, range.linewise)
    if (op === 'y') {
      stopVisual(range.from)
      return
    }
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: '' },
      selection: { anchor: range.from },
      scrollIntoView: true,
    })
    if (op === 'c') {
      visualLine = false
      setMode('insert')
      place(range.from)
      return
    }
    stopVisual(range.from)
  }

  /** `p`/`P` in visual mode: the register replaces the selection. */
  function pasteOverSelection(count = 1) {
    if (!view) return
    const entry = pickRegister(registers, registerIndex)
    registerIndex = 1
    if (!entry) {
      showToast('nothing to paste')
      return
    }
    const value = text()
    const range = visualRange(value, view.state.selection.main, {
      linewise: visualLine,
      blocks: docBlocks,
    })
    const body = registerCopies(entry, count)
    // Whole lines stay whole lines, as with `p` on a `yy` register.
    const insert = range.linewise || entry.linewise ? `${body}\n` : body
    const at = range.from + insert.length
    view.dispatch({
      changes: { from: range.from, to: range.to, insert },
      selection: { anchor: at },
      scrollIntoView: true,
    })
    stopVisual(at)
  }

  function lineOffset(line) {
    const list = lineStarts(text())
    return list[clamp(line, 0, list.length - 1)] ?? 0
  }

  /**
   * Fold the editor buffer back into the source.
   *
   * A `---` typed in the buffer adds slides, so the buffer covers as many
   * slides as it has parts; the next write replaces exactly those.
   */
  function writeSlide(value) {
    source = applySlideRaw(source, slideIndex, value, loadedSpan)
    loadedSpan = splitSlides(value).length
  }

  function flushWrite() {
    clearTimeout(writeTimer)
    if (!view) return
    const value = view.state.doc.toString()
    if (value !== (slide?.raw ?? '') && loadedKey) {
      writeSlide(value)
      dockText(value)
    }
  }

  function dockText(value) {
    if (docText !== value) docText = value
  }

  function handleDocChange(value) {
    dockText(value)
    syncPending(head(), value)
    clearTimeout(writeTimer)
    writeTimer = setTimeout(() => writeSlide(value), 300)
  }

  function handleCursor(position, value) {
    cursor = position
    dockText(value)
    syncPending(position, value)
  }

  /**
   * Dim the content that has not been revealed yet (blocks after the current
   * segment). Computed from the cursor's real position, never from derived
   * state: otherwise the dimming lags one step behind.
   */
  function syncPending(position, value) {
    if (!view) return
    const blocks = scanBlocks(value).blocks
    const total = view.state.doc.length
    if (!blocks.length) {
      if (lastPending !== total) {
        lastPending = total
        setPending(view, total)
      }
      return
    }
    const starts = lineStarts(value)
    const line = lineAt(starts, position)
    let seg = 0
    blocks.forEach((block) => {
      if (block.startLine <= line) seg = block.segIndex
    })
    const next = blocks.find((block) => block.segIndex > seg)
    const offset = next ? (starts[next.startLine] ?? total) : total
    if (offset !== lastPending) {
      lastPending = offset
      setPending(view, offset)
    }
  }

  /* Load the document on every slide change (or external reload). */
  $effect(() => {
    const currentView = view
    const currentSlide = slide
    void docVersion
    if (!currentView || !currentSlide) return

    const key = `${slideIndex}:${docVersion}`
    if (loadedKey === key) return
    loadedKey = key
    loadedSpan = 1

    untrack(() => {
      setDocument(currentView, currentSlide.raw, {
        readonly: mode !== 'insert',
        onChange: handleDocChange,
        onCursor: handleCursor,
        onLink: openUrl,
      })
      const raw = currentSlide.raw
      const lines = lineStarts(raw).length
      const last = wantedLine < 0
      const line = clamp(last ? lines - 1 : wantedLine, 0, lines - 1)
      wantedLine = 0
      const offset = last ? (lineStarts(raw)[line] ?? 0) : cursorStart(raw)
      place(offset)
      lastPending = -1
      syncPending(offset, currentSlide.raw)
    })
  })

  $effect(() => {
    if (!view) return
    setReadOnly(view, mode !== 'insert')
    if (mode === 'insert') view.focus()
  })

  /* `V` paints whole lines: the editor needs to know the selection is line-wise. */
  $effect(() => {
    if (!view) return
    markVisualLine(view, mode === 'visual' && visualLine)
  })

  /* Dimming is recomputed by syncPending on every cursor move. */

  /* ---------- modes ---------- */

  function setMode(next) {
    mode = next
    if (next !== 'visual') visualLine = false
    if (next !== 'insert') {
      pendingOp = null
      pendingCount = 1
      replaceArmed = 0
      registerArmed = false
      countBuf = ''
    }
    if (view) {
      setReadOnly(view, next !== 'insert')
      view.focus()
    }
  }

  /* ---------- navigation ---------- */

  function goToSlide(target, line = 0) {
    const wanted = Number(target)
    if (!Number.isFinite(wanted)) {
      showToast('slide: 7')
      return
    }
    flushWrite()
    wantedLine = line
    const next = clamp(wanted, 0, total - 1)
    if (next === slideIndex) {
      wantedLine = 0
      place(line < 0 ? view?.state.doc.length ?? 0 : lineOffset(line))
      return
    }
    slideIndex = next
  }

  /**
   * `j`/`k`: one line down/up through the slide, inside blocks too (a code
   * block, a list item), so every content line is reachable. The cursor lands
   * at the start of the line, as it did on the start of a paragraph.
   */
  function moveByLine(direction, count = 1) {
    let line = cursorLine
    for (let n = 0; n < Math.max(1, Number(count) || 1); n += 1) {
      let target
      if (direction > 0) {
        target = docLines.find((candidate) => candidate > line)
      } else {
        docLines.forEach((candidate) => {
          if (candidate < line) target = candidate
        })
      }
      if (target === undefined) break
      line = target
    }
    if (line === cursorLine) return false
    goTo(lineOffset(line))
    return true
  }

  /** Next/previous block (a whole paragraph, list, fence): `}` and `{`. */
  function nextBlock(count = 1) {
    const next = docBlocks[blockIndex + Math.max(1, Number(count) || 1)]
    if (next) {
      goTo(lineOffset(next.startLine))
      return
    }
    // A selection never crosses a slide: the editor holds one slide.
    if (slideIndex < total - 1 && mode !== 'visual') goToSlide(slideIndex + 1, 0)
  }

  function prevBlock(count = 1) {
    const previous = docBlocks[blockIndex - Math.max(1, Number(count) || 1)]
    if (previous) {
      goTo(lineOffset(previous.startLine))
      return
    }
    if (slideIndex > 0 && mode !== 'visual') goToSlide(slideIndex - 1, -1)
  }

  function nextLine(count = 1) {
    if (moveByLine(1, count)) return
    if (slideIndex < total - 1 && mode !== 'visual') goToSlide(slideIndex + 1, 0)
  }

  function prevLine(count = 1) {
    if (moveByLine(-1, count)) return
    if (slideIndex > 0 && mode !== 'visual') goToSlide(slideIndex - 1, -1)
  }

  function nextStep() {
    const next = docBlocks.find((b) => b.segIndex > seg)
    if (next) {
      place(lineOffset(next.startLine))
      return
    }
    if (slideIndex < total - 1) goToSlide(slideIndex + 1, 0)
  }

  function prevStep() {
    let previous = null
    docBlocks.forEach((b) => {
      if (b.segIndex < seg) previous = b
    })
    if (previous) {
      place(lineOffset(previous.startLine))
      return
    }
    if (slideIndex > 0) goToSlide(slideIndex - 1, -1)
  }

  /* ---------- registers, paste, search ---------- */

  /** Add text to the yank ring; `linewise` means it holds a whole block. */
  function remember(text, linewise = false) {
    registers = pushRegister(registers, { text, linewise })
    if (registerIndex > registers.length) registerIndex = 1
  }

  function paste(before = false, count = 1) {
    if (!view) return
    const entry = pickRegister(registers, registerIndex)
    registerIndex = 1
    if (!entry) {
      showToast('nothing to paste')
      return
    }

    const value = text()
    let change
    if (entry.linewise) {
      const block = docBlocks[blockIndex]
      if (block) {
        change = linewisePaste(
          entry,
          { start: lineOffset(block.startLine), end: blockEnd() },
          { before, count }
        )
      } else {
        const lead =
          value === '' ? '' : value.endsWith('\n\n') ? '' : value.endsWith('\n') ? '\n' : '\n\n'
        change = {
          from: value.length,
          insert: `${lead}${registerCopies(entry, count)}`,
          pos: value.length + lead.length,
        }
      }
    } else {
      change = charwisePaste(value, head(), entry, { before, count })
    }

    view.dispatch({
      changes: { from: change.from, insert: change.insert },
      selection: { anchor: change.pos },
    })
    place(change.pos)
  }

  /** Open a link in a new tab: `enter` on it, or a click on the stage. */
  function openUrl(url) {
    const target = normalizeUrl(url)
    if (!target) {
      showToast('only http(s) links open in a tab')
      return
    }
    window.open(target, '_blank', 'noopener,noreferrer')
  }

  function openLinkUnderCursor() {
    if (!view) return
    const start = lineStart()
    const link = linkAt(text().slice(start, lineEnd()), head() - start)
    if (link) openUrl(link.url)
  }

  /** Clear the `hlsearch` marks without touching the text. */
  function clearFind() {
    if (view) setFind(view, [])
  }

  function slideSources() {
    return deck.slides.map((s) => s.raw)
  }

  function openSearch() {
    searchInitial = lastQuery
    setMode('search')
  }

  async function jumpToMatch(match, matches) {
    const raw = deck.slides[match.slideIndex]?.raw ?? ''
    goToSlide(match.slideIndex, lineAt(lineStarts(raw), match.from))
    await tick()
    place(match.from)
    if (view) {
      setFind(
        view,
        matches
          .filter((m) => m.slideIndex === match.slideIndex)
          .map((m) => ({ from: m.from, to: m.to, current: m.from === match.from }))
      )
    }
    showToast(`${matches.indexOf(match) + 1}/${matches.length}`)
  }

  async function runSearch(query) {
    flushWrite()
    setMode('present')
    const needle = String(query ?? '').trim()
    if (!needle) {
      clearFind()
      return
    }

    lastQuery = needle
    const matches = findMatches(slideSources(), needle)
    if (!matches.length) {
      clearFind()
      showToast(`no match: ${needle}`)
      return
    }

    const match = firstMatch(matches, { slideIndex, from: head() })
    await jumpToMatch(match, matches)
  }

  function searchStep(direction, count = 1) {
    flushWrite()
    if (!lastQuery) {
      showToast('no search yet: /')
      return
    }
    const matches = findMatches(slideSources(), lastQuery)
    if (!matches.length) {
      clearFind()
      showToast(`no match: ${lastQuery}`)
      return
    }
    const match = stepMatch(matches, { slideIndex, from: head() }, direction, count)
    void jumpToMatch(match, matches)
  }

  /* ---------- modal editing ---------- */

  function applyMotion(key, count = 1) {
    const motion = key === '↑' ? 'k' : key === '↓' ? 'j' : key
    goTo(move(text(), head(), motion, count))
  }

  function applyOperator(op, key, count = 1) {
    const value = text()
    let from = 0
    let to = 0
    // What the register keeps: the lines themselves, never the separator.
    let keptFrom = 0
    let keptTo = 0
    const linewise = key === op

    if (linewise) {
      // `dd` / `yy` / `cc` act on the line under the cursor, like Vim: a
      // heading and the text below it are two lines even when they share a
      // block. `d}` / `d{` are there for the whole block.
      const content = lineRange(value, cursorLine, count)
      const target = op === 'c' ? content : lineDeleteRange(value, docBlocks, cursorLine, count)
      from = target.from
      to = target.to
      keptFrom = content.from
      keptTo = content.to
    } else if (key === '}' || key === '{') {
      // The block motion: `d}` takes the lines from the cursor to the end of
      // the block, `d{` from its start, tidied like a linewise delete.
      const block = docBlocks[blockIndex]
      if (!block) return
      const lines = value.split('\n')
      const blockStart = lineOffset(block.startLine)
      const blockEnd = lineOffset(block.endLine) + (lines[block.endLine]?.length ?? 0)
      const first = key === '}' ? clamp(cursorLine, block.startLine, block.endLine) : block.startLine
      const last = key === '}' ? block.endLine : clamp(cursorLine, block.startLine, block.endLine)
      const target = lineDeleteRange(value, docBlocks, first, last - first + 1)
      from = target.from
      to = target.to
      keptFrom = key === '}' ? clamp(head(), blockStart, blockEnd) : blockStart
      keptTo = key === '}' ? blockEnd : clamp(head(), blockStart, blockEnd)
    } else {
      ;[from, to] = operatorRange(value, head(), key, count)
      keptFrom = from
      keptTo = to
    }

    if (to <= from || keptTo <= keptFrom) return

    if (op === 'y') {
      remember(value.slice(keptFrom, keptTo), linewise)
      place(from)
      return
    }

    remember(value.slice(keptFrom, keptTo), linewise)
    view.dispatch({ changes: { from, to, insert: '' }, selection: { anchor: from } })
    place(from)
    if (op === 'c') setMode('insert')
  }

  function deleteChar(count = 1) {
    const selection = view.state.selection.main
    if (!selection.empty) {
      remember(text().slice(selection.from, selection.to))
      view.dispatch({ changes: { from: selection.from, to: selection.to, insert: '' } })
      return
    }
    const value = text()
    const [from, to] = operatorRange(value, head(), 'l', count)
    if (to > from) {
      remember(value.slice(from, to))
      view.dispatch({ changes: { from, to, insert: '' } })
    }
  }

  /** `r{char}`: overwrite `count` characters under the cursor, on this line. */
  function replaceChars(char, count = 1) {
    if (!view || char.length !== 1) return
    const from = head()
    const to = Math.min(from + Math.max(1, count), lineEnd())
    if (to <= from) return
    view.dispatch({
      changes: { from, to, insert: char.repeat(to - from) },
      selection: { anchor: from },
    })
    view.focus()
  }

  function newParagraph() {
    const block = docBlocks[blockIndex]
    const value = text()
    const offset = block ? lineOffset(block.endLine) + (value.split('\n')[block.endLine]?.length ?? 0) : value.length
    const insert = block?.kind === 'list' ? '\n\n- ' : '\n\n'
    view.dispatch({
      changes: { from: offset, insert },
      selection: { anchor: offset + insert.length },
    })
    place(offset + insert.length)
    setMode('insert')
  }

  /**
   * `o` / `O`: open a line below / above and type on it, as in Vim. Below, a
   * list item keeps its marker, so the new line stays in the list.
   */
  function openLine(below = true) {
    if (!view) return
    const value = text()
    const at = below ? lineEnd() : lineStart()
    const line = value.slice(lineStart(), lineEnd())
    const bullet = below ? line.match(/^\s*([-*+]|\d+\.)\s/) : null
    const insert = bullet ? `\n${bullet[0]}` : '\n'
    const cursor = below ? at + insert.length : at
    view.dispatch({
      changes: { from: at, insert },
      selection: { anchor: cursor },
      scrollIntoView: true,
    })
    setMode('insert')
  }

  function insertNewline() {
    const value = text()
    const position = head()
    const lineStart = value.lastIndexOf('\n', Math.max(0, position - 1)) + 1
    const line = value.slice(lineStart, position)
    const bullet = line.match(/^\s*([-*+]|\d+\.)\s/)
    const insert = bullet ? `\n${bullet[0]}` : '\n'
    view.dispatch({
      changes: { from: position, insert },
      selection: { anchor: position + insert.length },
      scrollIntoView: true,
    })
  }

  function undo() {
    if (!view) return
    // `undo` refuses to run on a read-only document (normal mode): we unlock it
    // for the duration of the transaction, leaving no window for typing.
    const locked = view.state.readOnly
    if (locked) setReadOnly(view, false)
    const done = editorUndo(view)
    if (locked && !view.state.readOnly) setReadOnly(view, true)
    if (!done && restoreUndo()) return
    if (!done) showToast('nothing to undo')
    view.focus()
  }

  /** Put back the deck as it was before the last slide delete or move. */
  function restoreUndo() {
    if (!undoState) return false
    const state = undoState
    undoState = null
    source = state.source
    slideIndex = clamp(state.slideIndex, 0, parseDeck(state.source).slides.length - 1)
    docText = ''
    cursor = 0
    docVersion += 1
    showToast('undo')
    return true
  }

  /* ---------- files ---------- */

  function saveDeck() {
    flushWrite()
    const name = slugify(deck.meta.title) || 'ardoise'
    // Export the source verbatim: re-serialising would drop unknown frontmatter
    // keys (subtitle, event, date…) and rewrite the separators.
    download(`${name}.md`, source)
    showToast('deck exported as markdown')
  }

  async function exportPdf() {
    flushWrite()
    printAll = true
    await tick()
    await new Promise((resolve) => setTimeout(resolve, 700))
    window.print()
    setTimeout(() => (printAll = false), 1200)
  }

  function adoptDeck(value, label) {
    // Fold a pending edit back before the deck goes away.
    flushWrite()
    // A pending write from the previous deck would land on the new one.
    clearTimeout(writeTimer)
    writeTimer = null
    undoState = null
    source = value
    slideIndex = 0
    docText = ''
    cursor = 0
    docVersion += 1
    applyDeckTheme(deck.meta)
    if (label) showToast(label)
  }

  /** Opening another deck replaces the current one: ask first, like `:new`. */
  function confirmReplace(action) {
    if (!source.trim()) {
      action()
      return
    }
    askConfirm('Opening another deck replaces the current one. Continue? (y / n)', action)
  }

  async function loadFile(file) {
    if (!file) return
    const value = await file.text()
    confirmReplace(() => adoptDeck(value, `deck loaded: ${file.name}`))
  }

  function openFilePicker() {
    fileInput?.click()
  }

  async function importFromUrl(url) {
    const target = normalizeUrl(url)
    if (!target) {
      showToast('import failed (URL or CORS)')
      return
    }
    confirmReplace(async () => {
      try {
        const response = await fetch(target)
        if (!response.ok) throw new Error(String(response.status))
        adoptDeck(await response.text(), 'deck imported from URL')
      } catch {
        showToast('import failed (URL or CORS)')
      }
    })
  }

  function onDrop(event) {
    event.preventDefault()
    const file = event.dataTransfer?.files?.[0]
    if (file) loadFile(file)
  }

  function newDeck() {
    if (source.trim()) {
      askConfirm(
        'You will lose all your unsaved work. Do you really wish to continue?',
        blankDeck
      )
      return
    }
    blankDeck()
  }

  function blankDeck() {
    storage.clearDeckSource()
    adoptDeck('', 'blank deck')
  }

  /** `D`: delete the slide we are on. Never leaves the deck without a slide. */
  function deleteSlide() {
    if (total <= 1) {
      showToast('last slide: edit it, or :new for a blank deck')
      return
    }
    askConfirm(`Delete slide ${slideIndex + 1} of ${total}? (y / n)`, removeCurrentSlide)
  }

  function removeCurrentSlide() {
    flushWrite()
    const previous = source
    const index = slideIndex
    const target = clamp(index, 0, total - 2)
    // A pending write would land on the shifted slide.
    clearTimeout(writeTimer)
    writeTimer = null
    source = removeSlide(source, index)
    undoState = { source: previous, slideIndex: index }
    slideIndex = target
    docText = ''
    cursor = 0
    docVersion += 1
    showToast(`slide ${index + 1} deleted`)
  }

  /**
   * Move a slide from the overview (keyboard or drag). The source is rebuilt,
   * as with `D`, so the editor buffer reloads on the moved slide.
   */
  function reorderSlide(from, to) {
    const target = clamp(to, 0, total - 1)
    if (target === from || from < 0 || from >= total) return
    flushWrite()
    const previous = source
    const previousIndex = slideIndex
    // A pending write would land on the shifted slide.
    clearTimeout(writeTimer)
    writeTimer = null
    source = moveSlide(source, from, target)
    if (source !== previous) undoState = { source: previous, slideIndex: previousIndex }
    // The stage keeps its slide: follow it through the move.
    if (slideIndex === from) slideIndex = target
    else if (from < slideIndex && slideIndex <= target) slideIndex -= 1
    else if (target <= slideIndex && slideIndex < from) slideIndex += 1
    overviewCursor = target
    docText = ''
    cursor = 0
    docVersion += 1
    showToast(`slide ${from + 1} → ${target + 1}`)
  }

  function askConfirm(message, action) {
    confirmMessage = message
    confirmAction = action
    mode = 'confirm'
  }

  function resolveConfirm(goAhead) {
    const action = confirmAction
    confirmAction = null
    confirmMessage = ''
    setMode('present')
    if (goAhead) action?.()
  }

  function openMeta() {
    // The dialog reads the deck's frontmatter: fold a pending slide edit back
    // into the source first so nothing is lost.
    flushWrite()
    mode = 'meta'
  }

  function submitMeta(values) {
    const next = applyMeta(source, values)
    source = next
    // The derived deck has not recomputed yet: parse the fresh source for the
    // theme, so choosing a theme applies immediately.
    applyDeckTheme(parseDeck(next).meta)
    setMode('present')
    showToast('metadata saved')
  }

  function openTutorial() {
    confirmReplace(() => adoptDeck(tutorial, 'tutorial loaded'))
  }

  function openImage() {
    mode = 'image'
  }

  function openLink() {
    mode = 'link'
  }

  function insertLink({ text: label, url }) {
    if (!view) return
    const markup = linkMarkdown({ text: label, url })
    const { at, insert, pos } = linkInsertion(text(), head(), markup)
    view.dispatch({
      changes: { from: at, insert },
      selection: { anchor: pos },
      scrollIntoView: true,
    })
    place(pos)
    setMode('present')
  }

  /** Where a new block goes: the end of the current block, or the deck's end. */
  function blockEnd() {
    const value = text()
    const block = docBlocks[blockIndex]
    return block
      ? lineOffset(block.endLine) + (value.split('\n')[block.endLine]?.length ?? 0)
      : value.length
  }

  /** `:code [lang]`: an empty fenced block after the current block. */
  function insertCode(lang) {
    if (!view) return
    const value = text()
    const { at, insert, pos } = codeInsertion(value, blockEnd(), lang)
    view.dispatch({
      changes: { from: at, insert },
      selection: { anchor: pos },
      scrollIntoView: true,
    })
    place(pos)
    setMode('insert')
  }

  /** `:table [3x4]`: an empty table after the current block, cursor in the header. */
  function insertTable(argument) {
    if (!view) return
    const value = text()
    const { at, insert, pos } = tableInsertion(value, blockEnd(), parseTableSize(argument))
    view.dispatch({
      changes: { from: at, insert },
      selection: { anchor: pos },
      scrollIntoView: true,
    })
    place(pos)
    setMode('insert')
  }

  function insertImage({ alt, src, width }) {
    if (!view) return
    const markup = imageMarkdown({ alt, src, width })
    const value = text()
    // No block (empty deck, or only the starter comment): append at the end,
    // otherwise the image would be glued to the comment and stay invisible.
    const at = blockEnd()
    const { insert, pos } = imageInsertion(value, at, markup)
    view.dispatch({
      changes: { from: at, insert },
      selection: { anchor: pos },
      scrollIntoView: true,
    })
    place(pos)
    setMode('present')
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      showToast('fullscreen refused by the browser')
    }
  }

  function cycleTheme() {
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length]
    showToast(`theme: ${theme}`)
  }

  function setTheme(name) {
    const wanted = String(name || '').trim().toLowerCase()
    if (!THEMES.includes(wanted)) {
      showToast(`themes: ${THEMES.join(', ')}`)
      return
    }
    theme = wanted
    showToast(`theme: ${wanted}`)
  }

  /* A deck may declare its theme in its header: it applies on load. */
  function applyDeckTheme(meta) {
    const fromUrl = String(params.get('theme') || '').toLowerCase()
    if (THEMES.includes(fromUrl)) {
      theme = fromUrl
      return
    }
    const fromDeck = String(meta?.theme || '').toLowerCase()
    if (THEMES.includes(fromDeck) && fromDeck !== theme) {
      theme = fromDeck
      showToast(`deck theme: ${fromDeck}`)
    }
  }

  function setScale(value) {
    if (value === undefined || value === null || value === '') {
      showToast(`size: ${Math.round(typeScale * 100)}%`)
      return
    }
    let number = Number(String(value).trim())
    if (!Number.isFinite(number)) {
      showToast('size: +10, -10, 120, reset')
      return
    }
    if (Math.abs(number) > 10) number /= 100
    typeScale = Math.round(clamp(number, SCALE_MIN, SCALE_MAX) * 100) / 100
    showToast(`size: ${Math.round(typeScale * 100)}%`)
  }

  function bumpScale(delta) {
    setScale(typeScale + delta)
  }

  /* ---------- command palette ---------- */

  let commands = $derived([
    { id: 'next', key: 'next', label: 'next paragraph', run: nextBlock },
    { id: 'prev', key: 'prev', label: 'previous paragraph', run: prevBlock },
    { id: 'slide-delete', key: 'delete slide', alias: ['delslide'], label: 'delete this slide', run: deleteSlide },
    { id: 'search', key: 'search', label: 'search the deck', run: openSearch },
    { id: 'step', key: 'step', label: 'next step (segment)', run: nextStep },
    { id: 'slide', key: 'slide 7', label: 'go to slide', run: (q) => goToSlide(Number(q.split(/\s+/)[1]) - 1) },
    { id: 'edit', key: 'edit', label: 'type here (insert mode)', run: () => setMode('insert') },
    { id: 'new', key: 'new', label: 'blank deck', run: newDeck },
    { id: 'paragraph', key: 'paragraph', label: 'new paragraph', run: newParagraph },
    { id: 'tutor', key: 'tutor', label: 'open the tutorial', run: openTutorial },
    { id: 'image', key: 'image', label: 'insert an image from a URL', run: openImage },
    { id: 'code', key: 'code nix', label: 'insert a code block', run: (q) => insertCode(q.split(/\s+/)[1]) },
    { id: 'link', key: 'link', label: 'insert a link (URL + text)', run: openLink },
    { id: 'table', key: 'table 3x4', label: 'insert a table (cols x rows)', run: (q) => insertTable(q.split(/\s+/)[1]) },
    { id: 'theme', key: 'theme nord', label: 'change theme', run: (q) => {
        const argument = q.split(/\s+/)[1]
        if (argument) setTheme(argument)
        else cycleTheme()
      } },
    { id: 'meta', key: 'meta', label: 'edit title, author, theme (frontmatter)', run: openMeta },
    { id: 'size', key: 'size 120', label: 'text size (80-200%)', run: (q) => {
        const argument = q.split(/\s+/)[1]
        if (argument === 'reset') setScale(1)
        else if (argument) setScale(argument)
        else showToast(`size: ${Math.round(typeScale * 100)}%`)
      } },
    { id: 'overview', key: 'overview', label: 'overview', run: () => { overviewCursor = slideIndex; mode = 'overview' } },
    { id: 'presenter', key: 'presenter', label: 'speaker window', run: openPresenter },
    { id: 'open', key: 'open', label: 'import a markdown file', run: (q) => {
        const argument = q.split(/\s+/)[1]
        if (argument) importFromUrl(argument)
        else openFilePicker()
      } },
    { id: 'save', key: 'save', alias: ['w'], label: 'download the markdown', run: saveDeck },
    { id: 'export', key: 'export', label: 'export as PDF (print)', run: exportPdf },
    { id: 'undo', key: 'undo', label: 'undo the last edit', run: undo },
    { id: 'raw', key: 'raw', label: 'hide the stage footer (OBS)', run: () => { raw = !raw; showToast(raw ? 'capture mode' : 'stage footer visible') } },
    { id: 'reset', key: 'reset', label: 'start over from a blank deck', run: newDeck },
    { id: 'help', key: 'help', label: 'keyboard help', run: () => (mode = 'help') },
  ])

  function runCommand(command, query) {
    mode = 'present'
    if (command?.run) {
      command.run(query)
      // A command may open a mode (image, help, overview): keep it.
      if (mode === 'present') setMode('present')
      return
    }
    const trimmed = query.trim()
    if (/^\d+$/.test(trimmed)) {
      goToSlide(Number(trimmed) - 1)
      return
    }
    showToast(`unknown command: ${trimmed}`)
  }

  /* ---------- keyboard ---------- */

  function gridColumns() {
    const grid = document.querySelector('.overview-grid')
    if (!grid) return 1
    const columns = getComputedStyle(grid).gridTemplateColumns
    return Math.max(1, columns.split(' ').filter(Boolean).length)
  }

  async function overviewMove(delta) {
    overviewCursor = clamp(overviewCursor + delta, 0, total - 1)
    await tick()
    document.querySelector('.thumb.is-active')?.scrollIntoView({ block: 'nearest' })
  }

  function lineStart() {
    const value = text()
    const index = value.lastIndexOf('\n', Math.max(0, head() - 1))
    return index === -1 ? 0 : index + 1
  }

  function lineEnd() {
    const value = text()
    const index = value.indexOf('\n', head())
    return index === -1 ? value.length : index
  }

  function insertText(value) {
    if (!view) return
    const position = head()
    view.dispatch({
      changes: { from: position, insert: value },
      selection: { anchor: position + value.length },
    })
  }

  /** Tab / Shift+Tab on a list item: one nesting level (two spaces). */
  function shiftListItem(delta) {
    if (!view) return false
    const change = listIndent(text(), head(), delta)
    if (!change) return false
    if (change.to > change.from || change.insert) {
      view.dispatch({
        changes: { from: change.from, to: change.to, insert: change.insert },
        selection: { anchor: change.pos },
      })
    }
    view.focus()
    return true
  }

  function onKeydown(event) {
    const key = normalizeKey(event)
    if (event.ctrlKey || event.metaKey || event.altKey) return

    if (mode === 'black') {
      event.preventDefault()
      setMode('present')
      return
    }

    if (mode === 'confirm') {
      if (key === 'enter' || key === 'y' || key === 'Y') {
        event.preventDefault()
        resolveConfirm(true)
      } else if (key === 'esc' || key === 'n' || key === 'N') {
        event.preventDefault()
        resolveConfirm(false)
      }
      return
    }

    if (mode === 'help') {
      if (key === 'esc' || key === '?' || key === 'q') {
        event.preventDefault()
        setMode('present')
      }
      return
    }

    if (mode === 'overview') {
      const cols = gridColumns()
      if (key === 'esc' || key === 't') {
        event.preventDefault()
        setMode('present')
      } else if (key === 'enter' || key === 'espace') {
        event.preventDefault()
        goToSlide(overviewCursor)
        setMode('present')
      } else if (key === 'H') {
        event.preventDefault()
        reorderSlide(overviewCursor, overviewCursor - 1)
      } else if (key === 'L') {
        event.preventDefault()
        reorderSlide(overviewCursor, overviewCursor + 1)
      } else if (key === 'l' || key === 'j' || key === '↓') {
        event.preventDefault()
        overviewMove(key === 'j' || key === '↓' ? cols : 1)
      } else if (key === 'h' || key === 'k' || key === '↑') {
        event.preventDefault()
        overviewMove(key === 'k' || key === '↑' ? -cols : -1)
      }
      return
    }

    if (mode === 'command') {
      if (key === 'esc') {
        event.preventDefault()
        setMode('present')
      }
      return
    }

    // The search input owns the typing; esc must close it even after a click
    // moved the focus to the stage.
    if (mode === 'search') {
      if (key === 'esc') {
        event.preventDefault()
        event.stopPropagation()
        setMode('present')
      }
      return
    }

    if (mode === 'image' || mode === 'link' || mode === 'meta') return

    if (mode === 'insert') {
      if (key === 'esc') {
        event.preventDefault()
        event.stopPropagation()
        setMode('present')
        return
      }
      if (key === 'enter') {
        event.preventDefault()
        event.stopPropagation()
        insertNewline()
        return
      }
      if (key === 'Tab') {
        event.preventDefault()
        event.stopPropagation()
        if (event.shiftKey) shiftListItem(-1)
        else if (!shiftListItem(1)) insertText('  ')
        return
      }
      return // free typing: CodeMirror handles it
    }

    // Normal mode: the keyboard is ours, CodeMirror sees nothing.
    event.stopPropagation()

    // `r` armed: the next key is the replacement character, not a command.
    if (replaceArmed) {
      if (key === 'esc') {
        event.preventDefault()
        replaceArmed = 0
        return
      }
      if (key.length !== 1 && key !== 'espace') return // bare modifiers
      const times = replaceArmed
      replaceArmed = 0
      event.preventDefault()
      replaceChars(key === 'espace' ? ' ' : key, times)
      return
    }

    // `"` armed: the next key picks a register (1-9, 1 = most recent).
    if (registerArmed) {
      registerArmed = false
      if (key === 'esc') {
        event.preventDefault()
        return
      }
      if (/^[1-9]$/.test(key)) {
        registerIndex = Number(key)
        return
      }
      event.preventDefault()
      showToast('register: 1-9')
      return
    }

    if (isCountDigit(key, countBuf)) {
      countBuf = (countBuf + key).slice(0, 3)
      return
    }

    const hadCount = countBuf !== ''
    const count = hadCount ? Number(countBuf) : 1
    countBuf = ''

    // `"3` applies to the next paste only, like Vim's register prefix.
    if (key !== 'p' && key !== 'P') registerIndex = 1

    // Visual mode: motions fall through to the shared code below and drag the
    // selection; the operators act on it; anything else is swallowed.
    if (mode === 'visual' && !VISUAL_MOTIONS.includes(key)) {
      event.preventDefault()
      if (key === 'esc') {
        stopVisual()
      } else if (key === 'V') {
        visualLine = true
        selectWholeLines()
      } else if (key === 'v') {
        if (visualLine) visualLine = false
        else stopVisual()
      } else if (key === 'o') {
        const { anchor, head: end } = view.state.selection.main
        view.dispatch({ selection: { anchor: end, head: anchor } })
      } else if (key === 'd' || key === 'x' || key === 'y' || key === 'c') {
        applyVisual(key)
      } else if (key === 'p' || key === 'P') {
        pasteOverSelection(count)
      }
      return
    }

    if (pendingOp) {
      const op = pendingOp
      // `2dd` carries its count from before the operator; `d2w` carries it on
      // the motion. The motion wins when both are given.
      const times = hadCount ? count : pendingCount
      pendingOp = null
      pendingCount = 1
      if (key === op || MOTION_KEYS.includes(key)) {
        // `c` switches to insert mode during this same keydown: without this,
        // the browser's default action types the motion key (cw -> "w").
        event.preventDefault()
        applyOperator(op, key, times)
        return
      }
      showToast('motion not recognised')
      return
    }

    if (TEXT_KEYS.includes(key)) {
      event.preventDefault()
      applyMotion(key, count)
      return
    }

    switch (key) {
      case 'esc':
        event.preventDefault()
        clearFind()
        setMode('present')
        return
      case 'j':
        event.preventDefault()
        nextLine(count)
        return
      case 'k':
        event.preventDefault()
        prevLine(count)
        return
      case '}':
        event.preventDefault()
        nextBlock(count)
        return
      case '{':
        event.preventDefault()
        prevBlock(count)
        return
      case 'espace':
        event.preventDefault()
        nextStep()
        return
      case 'enter':
        event.preventDefault()
        openLinkUnderCursor()
        return
      case 'n':
        event.preventDefault()
        searchStep(1, count)
        return
      case 'N':
        event.preventDefault()
        searchStep(-1, count)
        return
      case '/':
        event.preventDefault()
        openSearch()
        return
      // `J`/`K` mirror `j`/`k`: one slide instead of one line.
      case '>':
      case 'J':
        event.preventDefault()
        goToSlide(slideIndex + count)
        return
      case '<':
      case 'K':
        event.preventDefault()
        goToSlide(slideIndex - count)
        return
      case 'G': {
        event.preventDefault()
        const last = docBlocks[docBlocks.length - 1]
        if (hadCount) goToSlide(count - 1)
        else if (last) goTo(lineOffset(last.startLine))
        return
      }
      case 'g': {
        event.preventDefault()
        const now = Date.now()
        if (now - lastG < 620) {
          goTo(0)
          lastG = 0
        } else {
          lastG = now
        }
        return
      }
      case 'D':
        event.preventDefault()
        deleteSlide()
        return
      case 'x':
        event.preventDefault()
        deleteChar(count)
        return
      case 'y':
        event.preventDefault()
        pendingOp = 'y'
        pendingCount = count
        return
      case 'p':
        event.preventDefault()
        paste(false, count)
        return
      case 'P':
        event.preventDefault()
        paste(true, count)
        return
      case '"':
        event.preventDefault()
        registerArmed = true
        return
      case 'M':
        event.preventDefault()
        openPresenter()
        return
      case 'r':
        event.preventDefault()
        replaceArmed = count
        return
      case 'Tab':
        event.preventDefault()
        shiftListItem(event.shiftKey ? -1 : 1)
        return
      case 'd':
        event.preventDefault()
        pendingOp = 'd'
        pendingCount = count
        return
      case 'c':
        event.preventDefault()
        pendingOp = 'c'
        pendingCount = count
        return
      // `C` is `cc`: change the whole line and keep typing on it.
      case 'C':
        event.preventDefault()
        applyOperator('c', 'c', count)
        return
      case 'u':
        event.preventDefault()
        undo()
        return
      case 'v':
        event.preventDefault()
        startVisual(false)
        return
      case 'V':
        event.preventDefault()
        startVisual(true)
        return
      case 'i':
        event.preventDefault()
        place(head())
        setMode('insert')
        return
      case 'a':
        event.preventDefault()
        place(head() + 1)
        setMode('insert')
        return
      case 'I':
        event.preventDefault()
        place(lineStart())
        setMode('insert')
        return
      case 'A':
        event.preventDefault()
        place(lineEnd())
        setMode('insert')
        return
      case 'O':
        event.preventDefault()
        openLine(false)
        return
      case '.':
        event.preventDefault()
        mode = 'black'
        return
      // The overview lives in the palette (`:overview`): `o` is for a line.
      case 'o':
        event.preventDefault()
        openLine(true)
        return
      case 't':
        event.preventDefault()
        overviewCursor = slideIndex
        mode = 'overview'
        return
      case '?':
        event.preventDefault()
        mode = 'help'
        return
      case ':':
        event.preventDefault()
        mode = 'command'
        return
      case 'f':
        event.preventDefault()
        toggleFullscreen()
        return
      case 's':
        event.preventDefault()
        saveDeck()
        return
      case '+':
      case '=':
        event.preventDefault()
        bumpScale(0.05)
        return
      case '-':
      case '_':
        event.preventDefault()
        bumpScale(-0.05)
        return
      default:
        if (key.length === 1) event.preventDefault()
        return
    }
  }

</script>

<input
  type="file"
  accept=".md,.markdown,text/markdown"
  bind:this={fileInput}
  hidden
  onchange={(event) => {
    const file = event.currentTarget.files?.[0]
    if (file) loadFile(file)
    event.currentTarget.value = ''
  }}
/>

<svelte:window
  onkeydowncapture={onKeydown}
  ondragover={(event) => event.preventDefault()}
  ondrop={onDrop}
/>

<div class="progress-top" style="width: {progress}%"></div>

<div class="stage" bind:this={stageEl}>
  <div class="slide-scroll" class:is-centered={slide?.layout === 'center'}>
    <SlideEditor
      bind:view
      onChange={handleDocChange}
      onCursor={handleCursor}
      onLink={openUrl}
    />
  </div>
</div>

<Chrome
  index={slideIndex}
  total={total}
  step={seg}
  steps={segmentCount}
  mode={mode}
/>

<CommandBar
  open={mode === 'command'}
  {commands}
  onrun={runCommand}
  onclose={() => setMode('present')}
/>

<SearchBar
  open={mode === 'search'}
  slides={slideSources()}
  initial={searchInitial}
  onsubmit={runSearch}
  onclose={() => setMode('present')}
/>

<ImageDialog
  open={mode === 'image'}
  oninsert={insertImage}
  onclose={() => setMode('present')}
/>

<LinkDialog
  open={mode === 'link'}
  oninsert={insertLink}
  onclose={() => setMode('present')}
/>

<MetaDialog
  open={mode === 'meta'}
  meta={deck.meta}
  themes={THEMES}
  onsubmit={submitMeta}
  onclose={() => setMode('present')}
/>

<ConfirmDialog
  open={mode === 'confirm'}
  message={confirmMessage}
  onyes={() => resolveConfirm(true)}
  onno={() => resolveConfirm(false)}
/>

{#if mode === 'help'}
  <HelpOverlay onclose={() => setMode('present')} />
{/if}

{#if mode === 'overview'}
  <Overview
    slides={deck.slides}
    cursor={overviewCursor}
    currentIndex={slideIndex}
    onselect={(target) => {
      goToSlide(target)
      setMode('present')
    }}
    onmove={reorderSlide}
    onclose={() => setMode('present')}
  />
{/if}

{#if mode === 'black'}
  <div class="black-screen">black screen - press any key</div>
{/if}

{#if toastMsg}
  <div class="toast">{toastMsg}</div>
{/if}

{#if printAll}
  <div class="print-deck">
    {#each deck.slides as printed (printed.index)}
      <div class="print-slide">
        <SlideView blocks={printed.blocks} activeIndex={-1} />
      </div>
    {/each}
  </div>
{/if}
