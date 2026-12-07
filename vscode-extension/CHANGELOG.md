# Changelog — HIM+ for HIM+ Code

## 0.6.0

The extension stops being a read-only chat box and becomes a usable product.

### Added

- **Edit proposals.** The agent calls `propose_edit`; the panel shows the diff with **Apply**,
  **Open diff** and **Discard**. Apply goes through a `WorkspaceEdit`, so `Ctrl+Z` still works, and
  a proposal that no longer matches the file is refused instead of applied to the wrong lines.
- **Streaming answers**, with a silent fallback to a single response for providers that reject
  `stream: true`.
- **Editor actions** — Explain, Fix, Refactor, Generate Tests, Document, Review, Optimise — in the
  editor context menu, the lightbulb (including a quick fix on diagnostics) and on
  `Ctrl+Alt+E` / `Ctrl+Alt+F`.
- **Generate Commit Message** (`Ctrl+Alt+M`) writes a Conventional Commits message from the staged
  diff straight into the Source Control input box.
- **New agent tools**: `search_text` (workspace search), `get_diagnostics` (language-server
  problems) and line ranges on `read_file`.
- **Context chips** for the active file, the selection and workspace problems.
- **Standalone provider**: `him.provider.*` settings (and a setup form in the panel) make HIM+ work
  with no desktop `config.json` at all.
- **Session rename**, and a session cap shown in the panel.
- **Rich markdown**: headings, lists, tables, blockquotes, links, and code blocks with Copy and
  Insert buttons; `path:line` references become clickable.
- **Walkthrough**, keybindings, editor-title and Source Control toolbar entries, marketplace
  metadata (categories, keywords, repository, gallery banner) and a README inside the VSIX.

### Changed

- All **27 themes** are contributed. The 20 added in the last release existed on disk but were not
  in `package.json`, so they never appeared in the theme picker.
- The webview is a bundled TypeScript app (`src/webview/main.ts` + `media/webview.css`) instead of a
  500-line HTML string, with a typed host/webview message contract.
- `him.chat.stream` and `him.chat.systemPrompt` settings; `him.chat.openOnStartup` unchanged.

### Fixed

- Mojibake in the extension README.
