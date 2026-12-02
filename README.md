# ardoise

[![deploy](https://github.com/dbeley/ardoise/actions/workflows/deploy.yml/badge.svg)](https://github.com/dbeley/ardoise/actions/workflows/deploy.yml)
[![license](https://img.shields.io/github/license/dbeley/ardoise)](LICENSE)

**[Try it online](https://dbeley.github.io/ardoise/)** - nothing to install.

A keyboard-driven, live presentation tool. The deck is a plain markdown file:
edit it live, with Vim keybindings, while you present. Speaker notes can be opened in a second
window.

```
j k       line             i        insert          esc   normal mode
} {       block            d w      delete word     :     commands
D         delete slide
```

## Modal editing

Ardoise is modal, like Vim:

- **normal mode**: keys are commands (motions, operators, stage controls);
- **insert mode** (`i`, `a`, `A`, `I`, `O`): keys type into the text, still rendered;
- **`esc`** always brings you back to normal mode.

Markdown stays the source. The syntax (`##`, `**`, `-`, links) is hidden outside the
cursor's line and reappears when you edit it. Code, tables and diagrams stay visible as
styled source: the cursor enters them like any other block, and a fenced block is
syntax-highlighted with its language while you edit it, exactly as it will print.

| key | gesture |
|---|---|
| `j` / `k` | next / previous line (every content line, code blocks included; crosses to the next / previous slide at the edge) |
| `}` / `{` | next / previous block (paragraph, list, code block); crosses slides at the edge |
| `space` | next step, then next slide |
| `>` / `J` / `<` / `K` | next / previous slide |
| `D` | delete the current slide (asks first) |
| `t` | overview (thumbnails); `H` / `L` or a drag reorders, `enter` opens |
| `/` | search the deck |
| `n` / `N` | next / previous match |
| `h` `l` | character |
| `w` `b` `e` | next word, previous word, word end |
| `0` `$` | start / end of line |
| `↑` `↓` | line, keeping the column |
| `gg` / `G` | first / last block of the slide |
| `3` `G` | go to slide 3 |
| `i` `a` `A` `I` | insert: before, after, end of line, start of line |
| `o` / `O` | new line below / above (insert) |
| `x` | delete a character |
| `r` + char | replace a character (`3ra` replaces three) |
| `y` + motion | yank (`yw`, `yy` for the line) |
| `p` / `P` | paste after / before the cursor (or the block) |
| `"2p` | paste from register 2 (`"1` is the most recent) |
| `Tab` / `Shift+Tab` | indent / outdent a list item (nested lists) |
| `d` + motion | delete (`dw`, `de`, `d0`, `d$`, `d}` to the end of the block) |
| `d` `d` | delete the line under the cursor |
| `c` + motion | change (`cw`, `cc` for the line) |
| `C` | change the whole line (`cc`) |
| `u` | undo |
| `esc` | back to normal mode |
| `.` | black screen |
| `f` | fullscreen |
| `M` | speaker window |
| `s` | download the deck |
| `:` | command palette |
| `+` / `-` | text size |
| `?` | keyboard help |

Counts work on motions and operators: `3w`, `2x`, `d2w`, `3p`.

## The deck is markdown

A deck is one markdown file. Frontmatter is optional; `---` starts a new slide; a
`<!-- pause -->` splits a slide into steps.

```markdown
---
title: My talk
author: David
theme: ardoise
---

# Cover title

---

## A slide

- one point
<!-- pause -->
- revealed on the next step

<!-- note: said out loud, never shown on stage -->
```

| syntax | effect |
|---|---|
| `---` alone on a line | new slide (ignored inside code blocks) |
| `<!-- pause -->` | reveal the rest on the next step, dimmed until then |
| `<!-- note: ... -->` | speaker note, shown only in the `M` window |
| `<!-- layout: center -->` | centre the slide vertically |
| `::: key` ... `:::` | callout (`key`, `warn`, `ok`, `note`, `quote`) |
| ```` ```mermaid ```` | diagram |
| ```` ```nix ```` | syntax highlighting (js, ts, bash, nix, rust, python, json, yaml, css, html, go, c, diff, toml) |
| `\| a \| b \|` + `\|---\|` | table: a header row, a delimiter row, then the data rows |

HTML comments stay in the markdown but never reach the rendered output (overview,
print, speaker notes). A slide is split into **blocks** (headings, paragraphs, lists,
code, callouts, tables). A table is drawn on the stage as it will print - header,
rows, and a sideways scroll when it is wider than the slide - and its markdown comes
back while the cursor is inside it, so the cells can be typed. The line is the unit of
movement and of `dd`/`yy`/`cc`: `j`
walks every content line of a slide, a code block or a list item included. The block is
the unit of pacing (`space`): `}`/`{` skip a whole block, `d}` deletes to its end.

## Images and links

`:image` asks for an image URL and inserts it as markdown, hotlinked from its host:

```markdown
![A cat|60%](https://host.example/cat.jpg)
```

`|60%` is optional (1-100, default 100) and can be edited by hand. The dialog previews
the image at the chosen width. The image is loaded from its host each time the slide is
shown.

The description is the image's **caption**. An image alone in its paragraph becomes a
figure: the caption sits under the image, small and muted, inside the image's width - so
it reads as that image's caption, not as the next paragraph. An image with no
description shows no caption. It also serves as the `alt` (accessibility, and the text
shown when the image does not load).

`:link` asks for a URL and a text (defaults to the URL) and inserts `[text](url)` at the
cursor. With the cursor inside a link, `enter` opens it in a new tab (http and https
only). A click on a link on the stage opens it too - while typing, `ctrl`/`cmd` + click,
so a plain click can still put the cursor in the label.

## Search, yank, paste

`/` searches every slide, case-insensitively. `Enter` jumps to the first match at or
after the cursor (changing slide if needed), `n` and `N` walk the matches and wrap
around the deck; `esc` clears the highlights.

`x`, `d` and `c` feed the yank ring, `y`/`yy` copy without deleting. `p` pastes after
the cursor and `P` before it; a whole line (`dd`, `yy`) is pasted back as its own
paragraph.
The ring keeps the last nine entries: `p` uses the most recent, `"3p` the third.

## Selecting

`v` starts a selection at the cursor, character by character; `V` takes whole lines and
highlights the line at once. Every motion extends it (`h l w b e 0 $ j k ↑ ↓ } { gg G`,
counts included: `2w`, `3j`), and the markdown of the selected lines shows while the
selection is live.

| gesture | effect |
|---|---|
| `d` / `x` | delete the selection |
| `y` | yank it (whole lines stay whole lines) |
| `c` | delete it and type over it |
| `p` / `P` | paste the register over the selection |
| `o` | swap the two ends |
| `v` / `V` | switch between characters and whole lines |
| `esc` | cancel the selection |

A selection never crosses a slide: `j` stops on the last line of the slide.

## Speaker notes

`M` opens a second window for the other screen: the current notes in large type, the
position, the step count, and the title of the next slide. It stays in sync
through `BroadcastChannel`; no server, no account.

## Files, commands, settings

| gesture | effect |
|---|---|
| drop a `.md` on the window | open it |
| `:open` | pick a markdown file |
| `:open https://.../deck.md` | import from a URL (if CORS allows) |
| `?deck=./deck.md` | load a deck at startup |
| `:new` / `:reset` | start over from a blank deck (asks first) |
| `:meta` | edit the metadata: title, author, theme |
| `:tutor` | open the tutorial (asks first if the deck is not empty) |
| `:search` | search the deck (same as `/`) |
| `:step` | next step |
| `:next` / `:prev` | next / previous block |
| `:slide 7` | go to slide 7 |
| `:edit` | type here (insert mode) |
| `:overview` | slide overview (thumbnails) |
| `:paragraph` | new paragraph after the current block |
| `:delete slide` | delete the current slide (same as `D`, asks first) |
| `:image` | insert an image from a URL |
| `:code` / `:code nix` | insert an empty code block (language optional) |
| `:table` / `:table 3x4` | insert an empty table (columns x rows, default 2x1) |
| `:link` | insert a link (URL + text) |
| `s` | download the deck as markdown (`:save`, `:w`) |
| `:export` | PDF through the browser print dialog |
| `:theme nord` | palette: `ardoise`, `paper`, `gruvbox`, `nord` (`:theme` alone cycles) |
| `:size 120`, `:size reset` | text size, 80% to 200% (`+` / `-` step it 5% at a time; `:size` alone shows it) |
| `:undo` | undo the last edit (same as `u`) |
| `:presenter` | speaker window (same as `M`) |
| `:raw` | toggle capture mode (same as `?raw=1`) |
| `:help` | keyboard help (same as `?`) |

`t` (or `:overview`) opens the overview: a grid of every slide. `h` `j` `k` `l` or the
arrows move the selection, `enter` goes to that slide, `esc` closes. `H` / `L` move the
selected slide one place left or right, and a thumbnail can be dragged onto another one -
a bar marks where it will land. Both write the new order back to the markdown.

A deck can set its own `theme:` in the frontmatter. The deck as edited, the theme, the
last slide and the text size are kept in `localStorage`; nothing leaves the browser.
First launch opens a blank deck with a one-line hint.

### Metadata

The metadata is the YAML frontmatter at the very top of the markdown file, between the
first `---` and the next `---`. It is **not** a slide: it never appears in the deck, in
the overview, in the print/PDF output or during the presentation. `---` alone after the
header starts the first slide.

```markdown
---
title: My talk
author: David
theme: nord
---

# Cover title
```

`title` names the downloaded file and the speaker window, `author`, `subtitle`,
`event` and `date` are free-form, and `theme` picks a palette (`ardoise`, `paper`,
`gruvbox`, `nord`). Since the header is not part of a slide, it has no cursor in the
editor: use `:meta` to change it from inside ardoise. The dialog rewrites only those
keys, so hand-written keys and the rest of the file stay untouched.

## Recording (OBS)

- `?raw=1` hides the stage chrome: footer, progress bar, cursor, selection and search
  highlights.
- Use `http://localhost:5173/?raw=1` as a browser source, 1920x1080; `f` for fullscreen.
- `screenkey` (or an OBS keystroke overlay) makes the shortcuts readable.

| parameter | effect |
|---|---|
| `?raw=1` | capture mode (stage chrome hidden) |
| `?slide=7` | start on slide 7 |
| `?theme=paper` | force a theme |
| `?deck=/path/deck.md` | load a deck from a URL |
| `?presenter=1` | open the speaker window directly |

## Development

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # static dist/
npm run preview    # serves dist/
npm test           # no browser: every pure module (deck, motions, render, search...)
npm run test:e2e   # browser: keyboard, editing, search, tables, visual...
```

The browser suite needs Chromium once: `npx playwright install chromium`. On NixOS the
bundled browser may miss system libraries; point it at the local one instead:

```bash
PLAYWRIGHT_CHROMIUM_EXECUTABLE=$(command -v chromium) npm run test:e2e
```

On NixOS: `nix develop` (Node 22 provided), then the same commands.
