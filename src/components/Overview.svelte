<script>
  import SlideView from './SlideView.svelte'

  let { slides = [], cursor = 0, currentIndex = 0, title = '', onselect, onclose, onmove } = $props()

  let dragging = $state(null)
  // Where the dragged slide would land: before or after this thumb.
  let drop = $state(null)

  function dragStart(event, index) {
    dragging = index
    if (!event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'move'
    // Firefox refuses to start a drag without data.
    event.dataTransfer.setData('text/plain', String(index))
  }

  function dragOver(event, index) {
    if (dragging === null) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    const box = event.currentTarget.getBoundingClientRect()
    drop = { index, after: event.clientX > box.left + box.width / 2 }
  }

  function dragLeave(event, index) {
    if (event.currentTarget.contains(event.relatedTarget)) return
    if (drop?.index === index) drop = null
  }

  function finishDrop(event) {
    event.preventDefault()
    const from = dragging
    const target = drop
    resetDrag()
    if (from === null || !target) return
    // The insertion point as an index in the original order, then its final
    // index once the dragged slide has been taken out.
    const at = target.index + (target.after ? 1 : 0)
    if (at === from || at === from + 1) return
    onmove?.(from, at > from ? at - 1 : at)
  }

  function resetDrag() {
    dragging = null
    drop = null
  }
</script>

<div
  class="overlay"
  role="dialog"
  aria-modal="true"
  aria-label="Overview"
  onclick={(event) => {
    if (event.target === event.currentTarget) onclose()
  }}
>
  <div class="panel">
    <div class="panel-head">
      <strong>overview</strong>
      <span>{slides.length} slides</span>
      <span style="margin-left:auto">h j k l · H L or drag to move · enter · esc</span>
    </div>
    <div class="panel-body">
      <div class="overview-grid">
        {#each slides as slide, i (slide.index)}
          <button
            class="thumb"
            class:is-active={i === cursor}
            class:is-dragging={i === dragging}
            class:is-drop-before={drop?.index === i && !drop.after}
            class:is-drop-after={drop?.index === i && drop.after}
            type="button"
            draggable="true"
            aria-label="Go to slide {i + 1}: {slide.title}"
            onclick={() => onselect(i)}
            ondragstart={(event) => dragStart(event, i)}
            ondragover={(event) => dragOver(event, i)}
            ondragleave={(event) => dragLeave(event, i)}
            ondrop={finishDrop}
            ondragend={resetDrag}
          >
            <span class="thumb-index">{String(i + 1).padStart(2, '0')}</span>
            <div class="thumb-inner">
              <SlideView blocks={slide.blocks} activeIndex={-1} hydrate={false} />
            </div>
            <span class="thumb-caption">{slide.title}</span>
          </button>
        {/each}
      </div>
    </div>
  </div>
</div>
