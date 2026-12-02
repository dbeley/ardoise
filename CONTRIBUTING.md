# Contributing

## Getting set up

```bash
nix develop        # Node 22 (or any Node >= 22.12)
npm ci
npm test           # no browser
npm run dev        # http://localhost:5173
```

`npm test` is the gate: the pure modules in `src/lib/` have a test file in `tests/`, so
a change must keep the checks green and add one when it changes a behaviour.

## Two architectural rules

1. **`lib/keys.js` is the key table behind the `?` help.** The handler is the switch in
   `App.svelte`: a new key must be added to both, or the help starts lying.
2. **An edit stays inside the slide buffer.** The editor holds one slide's raw
   markdown and `applySlideRaw` replaces exactly that slide; never reserialise the
   whole deck, which would drop free-form frontmatter keys and rewrite the separators.
   `<!-- note: -->` comments and `<!-- pause -->` markers survive because they are in
   the buffer. Block line ranges are for navigation and pacing, not for writing.

A third one, specific to the editor: **decorations never hide the cursor's line**. Hiding
syntax is fine everywhere else, but the line being edited must stay readable and
editable.

## Scope

In scope: markdown rendering, the cursor and its motions, editing, export, themes,
keyboard accessibility, and remote images.

Deliberately out of scope: backend, accounts, real-time collaboration, telemetry. The
core must stay a static folder that works offline; remote images are optional and must
degrade gracefully when offline.

## Style

- English for code, comments, documentation and commit messages.
- No em dash in prose: use ` - `.
- Comments explain **why**, not what the code already says.

## Pull requests

One PR, one behaviour. Describe the observable gesture ("`d` `w` deletes the word without
leaving a double space"), not the list of files touched. CI builds and deploys; it must
be green.
