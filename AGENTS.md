# EhQuickTag — AI agent rules

Rules for AI coding assistants (Claude Code, Codex, Cursor, ...) working in
this repository. The document is in English; the code it describes is not —
see Language below.

## Host environment

A userscript bundled by `vite-plugin-monkey` and injected into
`e-hentai.org` and `exhentai.org` pages. We are a guest on someone else's
document, which is where most of the non-obvious constraints come from:

- **Every mount point resets its own box model.** `#eqt-app`,
  `#eqt-bar-anchor` and `#eqt-gallery-anchor` each carry a reset in
  `theme.scss`. Without it our elements inherit the host's content-box and
  its assorted offsets. A new mount point needs the same treatment.
- **Overlays teleported to `body` need `translate="no"`.** Browser
  translation extensions rewrite text nodes outside our subtree otherwise,
  which breaks both the copy and the layout.
- **The host DOM is a black box.** Its classes, inline `onclick` handlers
  and global functions were learned by observation, not from documentation.
  Record what you learn in a comment — that knowledge cannot be recovered
  by reading our source.

## Comments

- Write one only when the WHY is non-obvious: a hidden constraint, a subtle
  invariant, a workaround for a specific bug, behavior that would surprise a
  reader.
- Never explain WHAT the code does — well-named identifiers do that.
- Quirks of the host page and of browser layout count as WHY. They are the
  reason this codebase carries more comments than most.
- Traditional Chinese or English, and nothing else. Either is fine, even
  side by side in one file. Keep technical terms in their original form.

## Commit messages

- Write them in Traditional Chinese. Format: `type(scope): effect` — feat /
  fix / refactor / docs / style / perf / test / build / ci / chore.
- **The subject states the effect, not the action.** "extract X + split Y",
  "A → B" describe moves that `git diff` already shows. What the reader
  wants is what became possible once the move was made.
- Write a body only when there is a real WHY: the reasoning behind a
  decision, an invariant that now holds, an alternative that was ruled out
  and why.
- Do not narrate process ("tried X, then Y"), do not list changed files, do
  not quote test counts. The diff and CI already say those.

## Language

- Identifiers, file names, type names: English.
- Comments: Traditional Chinese or English, nothing else.
- Commit messages: Traditional Chinese.
- User-facing strings: always through i18n. `src/locales/` holds five
  locales (en / ja / ko / zh-CN / zh-TW) and **a new key must be added to
  all five** — a missing one fails silently at runtime, not at build time.

## Hints

- Do not write hint text — no `eqt-settings__hint` paragraph, no explanatory
  line under a control — unless the user asks for a hint in that specific
  place.
- Make the label readable enough to stand on its own. A hint that restates
  a self-explanatory label is bad taste.
- Long explanations never sit next to a control. When a feature genuinely
  needs explaining, give it a separate help entry, like the 說明 button in
  the My Tags panel (`panel.help`).

## Styles

- BEM: `eqt-<block>__<element>--<modifier>`.
- Colors, sizes and radii come from `--eqt-*` tokens defined in
  `src/styles/theme.scss`. Never hard-code a value: the light (e-hentai) and
  dark (exhentai) themes swap the same token names, so a literal breaks on
  one of the two.
- Shared button visuals go through the mixins in `src/styles/_buttons.scss`.

## Pure functions and DOM adapters

Geometry and state machines live in pure functions under `src/services/`;
Vue components are thin adapters that measure rects, feed inputs and apply
results. `spacerResize.ts` (drag-to-resize snapping) and
`gallery/dragSelectMachine.ts` (marquee selection) both have this shape.

Pure functions get unit tests. Where the invariants are hard to enumerate,
add a property test (fast-check).

## Public repository

Treat commit messages, comments, README and issues as permanent:

- No personal information, tokens, or private discussion.
- No concrete tag values as examples — tags from this platform are easy to
  misread out of context. Use an abstract stand-in ("some parody tag")
  instead; category names (female / male / parody / character) are fine.

## README

- Do not add entries to the feature lists (`## Features` in `README.md`,
  `## 功能` in `README.zh-TW.md`) on your own. Edit them only when the user
  asks.
- Each entry is a noun phrase or a short verb phrase; length alone is fine.
  An entry written as a sentence is the problem: a colon or semicolon
  followed by an explanation of how it works, or a comma joining a second
  clause. Cut the explanation or recast the entry as a phrase, and keep any
  distinct capability the sentence carried as its own entry.

## Setup

```
pnpm install
pnpm dev        # dev server; the URL it prints installs into a script manager
pnpm build      # vue-tsc --noEmit && vite build → dist/eh-quick-tag.user.js
pnpm test       # vitest
pnpm test:e2e   # playwright
```

Type checking runs `vue-tsc`, not bare `tsc` — the latter does not
understand `.vue` and reports phantom missing modules.

## Architecture

- `src/components/` — Vue components (`gallery/` and `search/` subdomains)
- `src/composables/` — reactive logic and host boundaries; `useEhFormHost`
  and `useEhGalleryHost` detect the page, take over native elements and hand
  back a Teleport target
- `src/services/` — pure logic and persisted state: `store` (settings and
  profiles), `tagDb` (tag database), `tagState` (three-state tags),
  `search/` (search session)
- `src/styles/` — tokens, mixins, per-area SCSS
- `src/locales/` — the five locales
- `src/utils/` — small helpers
- `scripts/` — data generation (wiki scraping, dictionary building); not
  bundled
- `tests/e2e/` — Playwright

## Tag data

Tag data is generated by CI onto the `data` branch, and the client reads it
through jsDelivr / GitHub Raw. **A push to `data` reaches every released
version immediately**, without a release; treat a manual push like a
production push and confirm first.

### Sources

| Data | Produced by | Role in the client |
|---|---|---|
| EhTagTranslation DB | upstream release, fetched by the client | the only source of entries: Chinese names, intros, icons, search candidates, browse lists |
| `tag-count/` | `gen-tag-count.py`, weekly | ranking weight only; holds tags with ≥5 galleries |
| `tag-wiki/` | `fetch-wiki-tags.py incremental`, daily | EHWiki definitions; keys are `<wiki category>/<lowercase slug>` |
| `locale-tags/` | `gen-locale-tags.py`, run after tag-wiki in the same workflow | Japanese / Korean names, `{ns: {raw: name}}` |

### How they combine

- Entries come from EhTagTranslation only. Japanese / Korean names attach to
  an entry by `ns:raw` (raw lowercased) and never create one. A tag missing
  from EhTagTranslation shows its name through `translatedNameOf`, which
  reads the name table directly, but never appears among search candidates.
  This is deliberate: growing entries from tag-count was evaluated and
  rejected, because tag-count still carries tags from before a rename (old
  galleries keep them, sometimes with high counts), and filtering those out
  costs more upkeep than it is worth.
- Names are always keyed by `ns:raw`. Data keyed by raw alone collides
  across namespaces; see the Nu table below.
- Never write anything but EhTagTranslation data into the tagDb cache.

### Where the client keeps things

- User data (settings, profiles, history, rules, My Tags) goes to GM storage
  through `gmStorage`. It is shared by both sites and survives clearing site
  data.
- Anything downloaded that can be fetched again goes to IndexedDB through
  `downloadCache`. Tampermonkey and Violentmonkey keep all values of a script
  in one record and rewrite the whole record on every `setValue`, so a few
  megabytes there freeze the browser for over 0.1 s each time any setting is
  saved. Traces show the stall in the browser process, not in the page.
- My Tags gallery samples run to several megabytes, so they live in IndexedDB
  too (`mytagsSampleStore`), one set per site; users carry them across with the
  export and import buttons.

### Japanese names per namespace (`gen-locale-tags.py`)

- parody, character: the Japanese field of EHWiki pages, replacing EhPanda
  entirely. EhPanda seeds these two (plus temp) from Nu's userscript, a table
  without namespaces; building the seed copied each key into every namespace
  of the same name, so these sections hold mostly artist and group names.
  They are dropped whole, except the single entry from Nu's series section.
- artist, group: EhPanda. Known to cross-contaminate (artists and groups
  sharing a name); not handled yet.
- female, male, mixed, other, location: EhPanda first; EHWiki only fills keys
  EhPanda leaves untranslated, since wiki names in these categories are often
  literal translations. Wiki tag pages carry no namespace, so only keys that
  exist in EhTagTranslation get filled (EhPanda's `ja.json` lists every
  EhTagTranslation key, with an empty name when untranslated).
- When one wiki page has several variants with different Japanese names
  (different characters sharing a name), they are joined with ` / `. A value
  of `?` is dropped. Other odd-looking values (half a bracket, a reading glued
  after the kanji) are what the wiki says, and stay as they are.
- Korean comes entirely from EhPanda, backed by project-violet/tag-info,
  unmaintained since 2022.

### Crawling EHWiki

- `robots.txt` asks for ten seconds between requests and disallows
  `/index.php` and `/api.php`. `fetch_paced` keeps the pace and index pages
  are read through `/wiki/`; the one RecentChanges query per run is the only
  exception. The index walk costs 67 requests, so it runs once a month.
- `incremental` never drops entries. `collect_category_urls` silently stops
  on an unexpected index page and returns a partial, non-empty list; using it
  to decide deletions would eat existing data. RecentChanges brings in new
  and edited pages; the index walk only adds pages it cannot show.
- About half of EHWiki's redirects differ only in letter case. When using
  redirects to detect renames, skip case-only ones and match the target
  page's category; comparing titles alone flags healthy tags.
