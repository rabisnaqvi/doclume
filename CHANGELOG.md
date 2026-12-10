# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Monorepo releases use one version across the repo root, `@doclume/core`, `@doclume/web`, and the `doclume` VS Code extension (`pnpm bump` moves `## [Unreleased]` into `## [x.y.z] - date` in this file).

## [Unreleased]

### Added
- Nunjucks, Jinja and Liquid templates with a markdown body (`.njk`, `.nunjucks`, `.j2`, `.jinja`, `.jinja2`, `.liquid`, including compound names such as `post.md.njk`) open in the web reader and VS Code preview. Template tags are shown, never executed: `{{ … }}` and inline `{% … %}` render as pills, a `{% … %}` on its own line becomes a block marker (or a row, inside a table), `{# … #}` and Liquid comments are hidden, `{% raw %}` bodies render as plain markdown, fenced and indented code is untouched, and tags inside inline code still show as pills (template engines run them there too). Heading attributes such as `{#intro}` are not mistaken for comments. Reading time ignores tags. Plain markdown files render exactly as before. VS Code does not take over the language mode of template files, so existing Nunjucks/Jinja/Liquid extensions keep their highlighting.
- Markdown tables now support pointer, touch, and keyboard column resizing in the web reader and VS Code preview. A visible grip sits beneath each heading, and the resized column stays highlighted until the next click or tap. Wide tables still scroll horizontally.
- Scrollable tables, code blocks and display math now fade the edge that has more content, so horizontal overflow is visible without a scrollbar. The fade only appears when content actually overflows and follows scrolling (`scroll-affordance.ts` in `@doclume/core`, shared by the web app and the VS Code preview).
- Find bar in the VS Code preview, and in compatible editors such as Grok Build (formerly Cursor) and Antigravity: `Cmd/Ctrl+F` (or **Doclume: Find in Preview**) opens a themed bar with match count, next/previous (`Enter` / `Shift+Enter`, `F3` / `Shift+F3`), and match case / whole word / regex toggles (`Alt+C` / `Alt+W` / `Alt+R`). A short selection seeds the query, and the query survives source edits.
- Web search gains match case, whole word and regex toggles, `aria-live` match status ("3 of 12", "No results", "Invalid pattern"), and non-interactive scrollbar tick marks for hits.
- Search now finds text inside Mermaid diagrams (including diagrams that have not rendered yet — hits re-resolve once a diagram renders), matches across inline markup (`hello **world**`), ignores the hidden KaTeX MathML copy and code-block chrome, and opens a collapsed `<details>` around the active hit.
- Regex search is time-limited: a runaway pattern such as `(a+)+$` reports "Pattern too slow" instead of freezing the page.
- Whole-word search treats accented and non-Latin letters as word characters in plain (non-regex) queries, so `caf` no longer matches inside `café`.

### Changed
- `@doclume/core` owns the supported file extension list (`SUPPORTED_EXTENSIONS`, `detectDocumentKind`, `isSupportedFilename`); the web file picker and the VS Code extension use it instead of their own copies, so VS Code now also previews `.markdown`, `.mdown` and `.mkdn`. `renderDocument` takes an optional `{ kind }` argument.
- Search lives in `@doclume/core` (`findMatches`, `paintHighlights`, and the `useFind` hook at `@doclume/core/react`) and is shared by the web app and the VS Code webview. Highlights use the CSS Custom Highlight API instead of wrapping hits in `<mark>`, so the rendered DOM is no longer mutated; browsers older than Chromium 105 / Safari 17.2 / Firefox 140 keep match navigation and the count but show no highlight.
- Search input is debounced (150 ms), and hits are capped at 5,000 (shown as "5000+").
- On the web, `Cmd/Ctrl+Shift+F` (focus mode) no longer also focuses the search field.
- Dependencies updated to latest majors: React 19, Vite 8, Vitest 5, TypeScript 7, marked 18, Mermaid 12, KaTeX 0.19, `@vscode/vsce` 4, `ovsx` 1.4. `@doclume/core` now accepts React 18 or 19 as a peer.
- A Mermaid diagram that fails to render now shows an inline error with the message above its source, instead of silently staying as raw text (web and VS Code).

### Fixed
- Mermaid diagrams (flowcharts, Gantt charts, and other types that lazy-load shared CSS) sometimes showed as plain text in the VS Code preview while rendering fine on the web. The webview build used root-absolute asset URLs, which VS Code refuses to serve, so the lazy-loaded diagram chunks failed to load. The webview build now uses relative URLs, which also restores the bundled fonts, and the preview's CSP allows inlined `data:` fonts (KaTeX).

### Security
- Resolved all `pnpm audit` findings (116 → 0): DOMPurify, Mermaid, KaTeX, Vite, undici, postcss and the `vsce`/`ovsx` packaging toolchain (minimatch, glob, cross-spawn, markdown-it, and others). Only DOMPurify, Mermaid and KaTeX ship to users; the rest are dev/build tooling.

## [0.3.1] - 2026-06-10

### Fixed
- Failed document renders now show a global error workspace instead of fake reading stats, with retry/open/paste recovery actions.
- Removed first-paint theme flash and reader shell restructuring by applying the saved theme before boot and keeping loading chrome stable while documents render.
- Heading dividers no longer stack with adjacent horizontal rules in rendered markdown.

## [0.3.0] - 2026-05-24

### Added
- Admonition blocks — GitHub-style `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, and `[!CAUTION]` blockquotes now render as styled callouts with icons, themed per each of the five themes.
- Code block copy button and language label — code blocks now show an always-visible header on desktop and touch devices, with the language label on the left and a copy control on the right. Syntax-highlighted blocks now scroll horizontally without showing a scrollbar.

### Fixed
- Mermaid fences are now case-insensitive during markdown rendering, so `Mermaid` and `MERMAID` render as diagrams instead of highlighted code.
- Mermaid diagrams failed to render on first open in VS Code and Cursor; diagrams now initialize reliably via visibility-aware deferred rendering with bootstrap parsing and do not duplicate work when visibility or resize rechecks fire during an in-flight render.
- Reader TOC state no longer resets when Mermaid bootstrap re-renders markdown; math-ready events now refresh rendered HTML without churning the TOC array or clearing search/active heading state.
- Upgraded `qs` to `^6.15.2` via a pnpm override to address the known vulnerability.
- Aligned the repo and CI to pnpm 11 so frozen installs no longer fail the lockfile config check under `ci:local`.

## [0.2.0] - 2026-05-20

### Added

### Changed
- Markdown rendering now strips front matter, preserves inline formatting in definition lists, and handles code blocks more safely.
- Mermaid diagrams are initialized up front so the first diagram renders reliably.
- The web preview now uses a refreshed reader-style layout with sidebar navigation.
- The VS Code viewer now shares the updated markdown and Mermaid rendering behavior for more consistent previews.

## [0.1.1] - 2026-05-16

Prior releases were not tracked here. For history before this file, see `git log`.
