# Doclume — Five Themes. Zero Comic Sans.

<table>
  <tr>
    <td align="center" width="50%">
      <a href="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-library.png"><img src="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-library.png" alt="Library theme — serif, warm cream" /></a>
      <br /><b>Library</b> &nbsp;·&nbsp; Serif · light · warm cream
    </td>
    <td align="center" width="50%">
      <a href="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-lamplight.png"><img src="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-lamplight.png" alt="Lamplight theme — serif, amber on dark" /></a>
      <br /><b>Lamplight</b> &nbsp;·&nbsp; Serif · dark · amber
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <a href="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-manual.png"><img src="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-manual.png" alt="Manual theme — sans, clean white" /></a>
      <br /><b>Manual</b> &nbsp;·&nbsp; Sans · light · clean
    </td>
    <td align="center" width="50%">
      <a href="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-console.png"><img src="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-console.png" alt="Console theme — sans, dark IDE style" /></a>
      <br /><b>Console</b> &nbsp;·&nbsp; Sans · dark · IDE-style
    </td>
  </tr>
  <tr>
    <td align="center" colspan="2">
      <a href="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-high-contrast.png"><img src="https://raw.githubusercontent.com/rabisnaqvi/doclume/main/packages/vscode/images/theme-high-contrast.png" alt="High Contrast theme — black background, yellow accents" width="50%" /></a>
      <br /><b>High Contrast</b> &nbsp;·&nbsp; Sans · accessibility · WCAG
    </td>
  </tr>
</table>

---

**A markdown preview that respects typography.** Same reader as the [Doclume web app](https://doclume.rabisnaqvi.workers.dev/)—tables, diagrams, math, and footnotes look the same in the browser and beside your editor. Five hand-crafted reading themes — serif for long-form, sans for technical docs, dark and light variants, plus high contrast for accessibility. Opens beside your editor; content updates as you edit. Reading fonts ship with the extension (no external font CDN in the webview).

→ [GitHub](https://github.com/rabisnaqvi/doclume)

---

## Markdown

The preview uses the **same reader as the [web app](https://doclume.rabisnaqvi.workers.dev/)**—what you see beside your editor matches the browser experience.

- **Tables & tasks** — ship specs and changelogs without fighting the layout
- **Code blocks** — syntax-colored fences that stay readable on every theme
- **Diagrams** — Mermaid in the preview, no round-trip to another tool
- **Math** — crisp formulas with KaTeX
- **Notes & glossaries** — footnotes and definition lists when the doc calls for them

---

## Themes

Five reading themes, two font families, both sides of dark/light:

| Theme | Mode | Best for |
|-------|------|----------|
| **Library** | Serif · light | Long reads, essays, changelogs |
| **Lamplight** | Serif · dark | Late-night reading, warm amber tones |
| **Manual** | Sans · light | Specs, READMEs, API docs |
| **Console** | Sans · dark | Technical docs, IDE-style |
| **High Contrast** | Sans | Accessibility, WCAG |

**Auto mode** tracks your VS Code color theme — light workspace gets Manual, dark gets Console. Switch VS Code themes and the markdown preview follows instantly.

---

## Usage

Open any `.md`, `.prompt`, `.instructions`, `.chatagent`, or `.skill` file, or a Nunjucks / Jinja / Liquid template (`.njk`, `.j2`, `.liquid`, …), and press:

- **Mac:** `Cmd+K Cmd+Shift+L` (VS Code) · `Cmd+Shift+Alt+L` (Grok Build — see below)
- **Windows / Linux:** `Ctrl+K Ctrl+Shift+L` (VS Code) · `Ctrl+Shift+Alt+L` (Grok Build)

Also available via:
- Book icon in the editor toolbar (VS Code; [Grok Build (formerly Cursor)](#grok-build-formerly-cursor) may hide it by default)
- Right-click in the editor or Explorer → **Open in Doclume**
- Command Palette → **Doclume: Open in Doclume**

### Find in the preview

With a preview tab active, press `Cmd+F` / `Ctrl+F` for the find bar (also in compatible editors such as Grok Build (formerly Cursor) and Antigravity). A selected word seeds the query.

- `Enter` / `Shift+Enter` — next / previous hit · `F3` / `Shift+F3` — same, even after closing the bar · `Esc` — close
- `Alt+C` match case · `Alt+W` whole word · `Alt+R` regular expression
- Searches code blocks, tables and Mermaid diagram text; the query survives edits to the source

If the preview isn't focused, run **Doclume: Find in Preview** from the Command Palette; it targets the preview you used last.

Highlighting uses the CSS Custom Highlight API (VS Code and its compatible editors ship a Chromium that supports it).

### Grok Build (formerly Cursor)

**Toolbar icon missing?** Since version 2.1 (back when it was still Cursor), editor title actions are hidden by default. Open the `…` menu on the editor tab → **Configure Icon Visibility** → enable **Open in Doclume**. The command still works via palette, context menu, or the shortcut below.

**`Cmd+K` does nothing?** Grok Build binds `Cmd+K` to inline edit, so the VS Code-style chord `Cmd+K` then `Cmd+Shift+L` never reaches Doclume. Use **`Cmd+Shift+Alt+L`** instead (or rebind **Doclume: Open in Doclume** in Keyboard Shortcuts).

Preview opens as a tab in the active editor group and tracks edits (updates are batched briefly so typing stays smooth).

---

## Commands

| Command | What it does |
|---------|--------------|
| `Doclume: Open in Doclume` | Open markdown preview in a new editor tab |
| `Doclume: Select Doclume Theme…` | Pick theme from quick-pick list |
| `Doclume: Cycle Doclume Theme` | Rotate through all themes in order |
| `Doclume: Find in Preview` | Open the find bar in the most recently focused preview |

---

## Configuration

```jsonc
{
  // auto | library | lamplight | manual | console | contrast
  // auto follows VS Code light/dark: light → Manual, dark → Console
  "doclume.theme": "auto"
}
```

Settings apply workspace-wide when a workspace is open, globally otherwise.

---

## Testing

Run the VS Code-specific checks with:

- `pnpm test:vscode:smoke`
- `pnpm test:vscode:visual`
- `pnpm test:vscode`
- `pnpm --filter doclume build:webview`

## Supported file types

`.md` · `.prompt` · `.instructions` · `.chatagent` · `.skill` · Nunjucks / Jinja / Liquid templates (`.njk`, `.nunjucks`, `.j2`, `.jinja`, `.jinja2`, `.liquid`, also `post.md.njk`)

Template tags are shown, never executed: `{{ … }}` and inline `{% … %}` render as pills, a `{% … %}` on its own line becomes a marker, comments are hidden. Doclume does not change the language mode of template files, so Nunjucks / Jinja / Liquid extensions keep their highlighting.

---

## Why Doclume

VS Code's built-in markdown preview is functional. Doclume is opinionated — it treats markdown as something worth reading, not just rendering. Serif fonts for prose, proper line lengths, themes that don't feel like an afterthought.

---

## License

MIT · [rabisnaqvi](https://github.com/rabisnaqvi)
