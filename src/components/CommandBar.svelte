<script>
  import { matchCommands } from '../lib/palette.js'

  let { open = false, commands = [], onrun, onclose } = $props()

  let query = $state('')
  let cursor = $state(0)
  let input = $state(null)
  let list = $state(null)

  let filtered = $derived(matchCommands(commands, query))

  $effect(() => {
    if (!open) return
    query = ''
    cursor = 0
    queueMicrotask(() => input?.focus())
  })

  // A shorter list puts the selection back on its first item, never on the
  // last one just because the previous index vanished.
  $effect(() => {
    if (cursor > filtered.length - 1) cursor = 0
  })

  function run(index) {
    const command = filtered[index]
    // No match: App falls back to `:12` (go to slide 12).
    onrun?.(command, query.trim())
  }

  /** Keep the keyboard selection on screen: arrow keys may pass its end. */
  function reveal() {
    queueMicrotask(() => list?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' }))
  }

  /**
   * Only a real pointer move picks an item.
   *
   * `mouseenter` also fires when the list itself moves under a still mouse
   * (typing narrows it, the palette opens): the entry that happens to land
   * under the pointer stole the selection, and at the bottom of the screen
   * that was always the last one.
   */
  function onmousemove(event) {
    const item = event.target.closest?.('.command-item')
    if (!item) return
    const index = Number(item.dataset.index)
    if (Number.isInteger(index) && index !== cursor) cursor = index
  }

  function onkeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onclose?.()
      return
    }
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) {
      event.preventDefault()
      cursor = Math.min(cursor + 1, filtered.length - 1)
      reveal()
      return
    }
    if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) {
      event.preventDefault()
      cursor = Math.max(cursor - 1, 0)
      reveal()
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      run(cursor)
      return
    }
    event.stopPropagation()
  }
</script>

{#if open}
  <div class="command" role="dialog" aria-label="Palette de commandes">
    <form
      class="command-form"
      onsubmit={(event) => {
        event.preventDefault()
        run(cursor)
      }}
    >
      <span class="command-colon">:</span>
      <input
        bind:this={input}
        bind:value={query}
        class="command-input"
        type="text"
        spellcheck="false"
        autocomplete="off"
        placeholder="slide, theme, edit, export…"
        aria-label="Command"
        onkeydown={onkeydown}
        oninput={() => (cursor = 0)}
      />
    </form>
    <ul class="command-list" bind:this={list} onmousemove={onmousemove}>
      {#each filtered as command, i (command.id)}
        <li
          class="command-item"
          class:is-active={i === cursor}
          role="option"
          aria-selected={i === cursor}
          data-index={i}
          onclick={() => run(i)}
          onkeydown={() => {}}
        >
          <code>{command.key}</code>
          {#if command.alias?.length}
            <code class="command-alias">{command.alias.join(' · ')}</code>
          {/if}
          <em style="font-style:normal">{command.label}</em>
          {#if command.hint}<span>{command.hint}</span>{/if}
        </li>
      {/each}
      {#if filtered.length === 0}
        <li class="command-item"><em style="font-style:normal">no matching command</em></li>
      {/if}
    </ul>
  </div>
{/if}
