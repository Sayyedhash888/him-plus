# Changelog

All notable changes to HIM+ are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
the project follows semantic versioning once public releases begin. HIM+ is
currently an early preview; the 0.1.0 entry describes the initial preview
rather than a stable API commitment.

## [Unreleased]

## [0.3.9] - 2026-12-28

### Security

- **ACP client-side file writes now follow the session permission mode.** An ACP
  agent calling `fs/writeTextFile` directly no longer bypasses the approval
  layer: Plan mode refuses the write, Review mode shows the approval dialog
  (with per-session "Always allow" grants), and Auto mode allows it. The change
  is still recorded for diff review only after approval.
- **Workspace containment resolves symlinks and junctions.** The renderer file
  IPC guard and ACP path resolution now compare real filesystem paths, so a
  junction or symlink inside the workspace pointing outside it can no longer be
  used to read or write outside the project, including for files that do not
  exist yet.
- New `tests/acpFsWriteGate.test.ts` and `tests/realpathGuard.test.ts` cover the
  write policy, the dialog/grant key invariant, junction escapes, and static
  wiring guards so the gates cannot be removed by a refactor unnoticed.
- **Auto-mode shell inspection now understands shell structure.** Compound
  commands, quoting, Git global options, Windows aliases, PowerShell
  `EncodedCommand`, nested `bash -c`, and inline interpreter code are analyzed;
  destructive or opaque constructs pause for approval instead of bypassing a
  small regex list. Quoted prose such as `echo "git push --force"` no longer
  triggers a false destructive-command warning.
- **Notebook IPC uses the same realpath workspace guard as ordinary files.**
  Open, save, execute, restart, interrupt, status, dispose, and kernel selection
  no longer accept an unguarded notebook path, and the Electron renderer now
  runs with its sandbox enabled alongside context isolation.

## [0.3.8] - 2026-12-27

- Reduced key sound latency on Windows with a smaller audio buffer and
  pre-rendered mechanical clicks. Trimmed the quiet lead-in of Space and
  Enter. Rapid presses now trigger separate sounds without waiting for
  sample decoding.

## [0.3.7] - 2026-12-27

- Added a saved custom theme in the toolbar and Appearance settings. Set
  background, panel, border and accent colors with hex values or color pickers.
- Preview the palette, check contrast warnings and switch back to it from
  a preset without re-entering the values.

## [0.3.6] - 2026-12-27

- Added 10 light themes including Porcelain, Alpine, Pistachio, Rosewater,
  Wisteria, Honey, Sea Glass, Terracotta, Silver and Inkstone.
- Added All, Light and Dark filters to both theme pickers and a syntax
  preview to Settings. Press Escape to close the toolbar picker.
- Improved the contrast of terminal magenta, line numbers and comments
  on light backgrounds.

## [0.3.5] - 2026-12-27

### Added

- A getting started guide, tab navigation, recently closed files and a save prompt when exiting.
- Searchable local snippet packs with previews and per-pack switches.
- Expression evaluation in the selected debug frame and automatic loading of local variables.

### Changed

- New installations start in IDE mode. Existing mode preferences are preserved.
- Quick Open reuses its search index as you type and supports line and column jumps.
- Agents rank relevant workspace paths and estimate prompt size more accurately.

### Fixed

- Edits made while saving text files or notebooks remain marked as unsaved.
- Debugger variable expansion distinguishes same-named values, clearing breakpoints updates the adapter, and ended sessions return to idle.
- Agent context no longer includes file lists or branch names from unrelated workspaces.

## [0.3.4] - 2026-12-13

### Added

- **C++ Boilerplate Abbreviations (`!` / `!!!`):** Typing `!` or `!!!` in a C++
  file opens Emmet-style boilerplate completion and expands on `Tab` / `Enter`
  (`!` for minimal `#include <iostream>` + `int main()`, `!!!` for full C++20
  `std::span` + fast I/O + `try/catch` application template).
- **Branding update — HIM+ UDE & HIM+ IDE:** Rebranded the primary workbench to
  **HIM+ UDE (Unified Development Environment)** across the header, window title,
  About page, shortcuts (`HIM+ UDE.lnk`), and Windows Explorer context menu
  (`Open with HIM+ UDE`), and renamed the companion VSCodium distribution (`HIM+ Code`)
  to **HIM+ IDE**.
- **Configurable Auto Save (ms):** Added an **Auto Save** toggle under Settings →
  Appearance & editor with presets (`250 ms`–`5000 ms`) and custom millisecond
  delay (`100`–`300000 ms`) to automatically persist edits after typing pauses.
- **C/C++ Debugging via GDB DAP (`gdb -i=dap`):** Added automatic GDB DAP
  support for `.c` and `.cpp` files when `codelldb` is not on `PATH`, plus automatic
  debug compilation (`-g -O0`) into `%TEMP%\him-cpp-bin`.

## [0.3.3] - 2026-12-13

### Added

- **File Explorer Cut, Copy & Paste:** Added `fs:copy` IPC with automatic `"name copy"` collision handling plus **Cut** (`Ctrl+X`), **Copy** (`Ctrl+C`), and **Paste** (`Ctrl+V`) in the File Explorer context menu and keyboard shortcuts (supporting single items, multi-selection, folders, and empty workspace area paste, with visual dimming for cut items).
- **Terminal Context Menu:** Added right-click **Copy**, **Paste**, and **Clear terminal** actions to `TerminalPane.tsx`.

## [0.3.2] - 2026-12-13

### Added

- **Disable Agent mode setting:** Added a **Disable Agent mode** toggle under
  Settings → Appearance to hide Mission Control / Agent mode and the IDE AI
  chat sidebar for a pure code-editor IDE layout.

### Fixed

- **Eliminated typing input lag:** Memoized Monaco editor options/callbacks and
  switched to `defaultValue` + external-change-only syncing in `EditorArea.tsx`
  so keystrokes no longer trigger `editor.updateOptions()` or re-attach
  `onDidChangeModelContent` on every character; also switched `pty:input` to
  one-way `ipcRenderer.send` and restricted PTY compiler diagnostic parsing to
  active command runs.

## [0.3.1] - 2026-12-13

### Added

- **Live & on-run C/C++ & Python compiler diagnostics:** Added
  `src/lib/compilerDiagnostics.ts` and `cpp:checkSyntax` (`g++`/`clang++`
  `-fsyntax-only` fallback when no `clangd` LSP is connected) plus terminal and
  Output runner diagnostic parsing (`g++`, `clang++`, `MSVC`, `Python`),
  populating the **Problems** tab and Monaco error/warning squiggles
  automatically. Also expanded `clangd` auto-discovery for Scoop & MSYS2.
- **Clean C++ build directory & binary artifact viewer:** Compiled C/C++
  executables are now emitted to `%TEMP%\him-cpp-bin` instead of cluttering
  source folders, and clicking `.exe`, `.obj`, `.dll`, or other binary files
  opens a clean **BinaryViewer** card (with Run, Reveal, and Delete actions)
  instead of a `"Cannot open file"` error toast.
- **Windows Explorer `"Open with HIM+"` context menu:** Registered per-user
  Explorer context menu actions for folders, folder backgrounds, and files with
  positional CLI folder/file open support.

## [0.3.0] - 2026-12-13

### Added

- **In-app PDF viewer:** Open `.pdf` files directly inside editor tabs (using
  `pdfjs-dist`), with page navigation, zoom/fit-width, 90° rotation, and
  in-document text search.
- **Game Dev support:**
  - Syntax highlighting (Monaco Monarch tokenizers) and Explorer file icons for
    **GLSL**, **HLSL**, **WGSL**, **GDScript** (`.gd`), **CMake**
    (`CMakeLists.txt` / `.cmake`), **Lua**, **C#**, audio, and 3D model files.
  - Project auto-detection and **Run project** support for **CMake**, **Godot**,
    **LÖVE2D**, **.NET/C#**, and custom `.him/gamedev.json` configs, plus
    automatic Raylib / SDL2 / SDL3 / SFML / GLFW / OpenGL linker flags for
    single-file C/C++ builds.
  - Built-in **AudioViewer** (`.wav`, `.ogg`, `.mp3`, `.flac`, `.aac`, `.m4a`)
    with loop and playback speed controls, plus **Pixelated** rendering and a
    `16px`/`32px`/`64px` **Sprite Grid** overlay in the Image viewer.
- **GUI & Explorer productivity upgrades:**
  - **Split editor** (side-by-side pane via tab bar button or Explorer `"Open to the side"`).
  - **Markdown live preview** toggle (`Preview` / `Code`) for `.md` files.
  - **Explorer multi-select** (`Ctrl+Click`, `Shift+Click`, `Delete` key, bulk
    copy/trash) and **drag-and-drop** moving of files and folders (with automatic
    tab path updates).

## [0.2.0] - 2026-12-13

### Added

- **Output window tab & non-interactive runner:** Added an **Output** tab in
  the bottom panel (`Terminal` · `Output` · `Problems`) with Code Runner and
  Debug Console channels, plus a **Run in Output** option in the Run dropdown
  for streaming non-interactive `stdout`/`stderr` cleanly with Stop, Copy, Clear,
  and Auto-scroll controls.
- **C and C++ file runner & clangd auto-discovery:** Added native Windows C/C++
  build-and-run support (`g++`, `clang++`, and MSVC `vcvars64`) and clangd
  install-location detection with MSVC `--query-driver` integration.

### Fixed

- **Code runner PTY interruption & focus:** Clicking **Run** while an
  interactive program is still running or waiting on `stdin` (`std::getline`,
  `std::cin`, `input()`) now cleanly terminates the active child process tree,
  waits for a clean shell prompt, clears any uncommitted line input, and focuses
  the terminal automatically so users can type immediately.
- **Terminal persistence across bottom-panel tabs:** Switching to `Output` or
  `Problems` no longer disposes live PTY terminal sessions.
- **Explorer subfolder file creation:** Selecting a folder (or file inside a
  folder) and clicking **New file** or **New folder** in the Explorer header now
  creates inside that target folder instead of always defaulting to the
  workspace root.

### Added (pre-release)

- **Settings is reachable by mouse in HIM+ Code.** The extension now contributes
  `HIM+: Open Settings`, a `⚙ Settings` button in the status bar, and a
  **Settings** link in the chat panel footer that opens the editor settings
  filtered to `him.`. The fork's shipped settings also show the menu bar and the
  title-bar command centre again, so `File → Preferences → Settings` and the
  title-bar search both work.

- **Twenty more themes (27 presets total).** New dark presets: Nordic, Vampire,
  Solarized Dark, Gruvbox, Tokyo Night, Catppuccin, Rose Pine, Everforest,
  Kanagawa, Monokai, GitHub Dark, One Dark, Ayu Dark, Material Ocean, Neon Grid
  and Amber CRT; new light presets: Solarized Light, Gruvbox Light, GitHub Light
  and Glacier. New themes are generated from a handful of anchor colours by
  `src/lib/themeBuilder.ts`, so every preset satisfies the full 44-token colour
  contract, editor/terminal palettes and a text-contrast floor that a test
  enforces. The theme menu groups presets by mode and scrolls.
- **ACP permissions now follow the HIM+ mode:** read-only requests are
  auto-allowed in Plan/Review (no dialog), Plan denies writes/commands, Review
  prompts for them, and Auto passes them through. The dialog is classified by
  operation kind and supports per-session **Always allow**. Duplicate native
  approval cards are suppressed for ACP sessions.
- **Long tasks no longer stop at agent limits:** the native agent round limit is
  raised (200) with automatic continuation, mid-turn context auto-compaction,
  retry-after-compaction when a provider reports a context-window error, and
  automatic continuation when an answer was cut off by the output-token limit.
  ACP prompt timeout is raised to two hours; the VS Code extension agent runs up
  to 16 tool rounds instead of 5.
- **Token accounting for every backend:** ACP agents report usage when available
  (parsed from `session/prompt` results) and otherwise estimate from streamed
  thinking/answer text; PTY CLI agents estimate from mirrored terminal output,
  including prompts typed directly into the terminal. Estimates show as `~N tok`.
  Streaming tokens are rendered incrementally (ACP flushes ~45 ms, PTY transcript
  ~120 ms) instead of appearing all at once.
- **CLI-agent persistence, token estimates and context compaction:** PTY prompts
  and cleaned output are mirrored into `AgentSession.messages`, so terminal CLI
  sessions are stored in SQLite/`chats.db` and restored after an app restart.
  Token counters are estimated from the mirrored text (PTYs report no usage).
  Long CLI transcripts auto-compact locally around 90k chars, plus a manual
  **Compress** action.
- **HIM+ VS Code extension 0.5.0:** multi-session chat with a session switcher,
  background subagents (`spawn_subagent`/`list_subagents`, up to three running),
  and a Handoff action that copies the transcript into a fresh review agent. The
  extension stays read-only. Built as `vscode-extension/him-plus-0.5.0.vsix`.
- **Session checkpoints and handoff:** a Session tools dialog in every agent
  (header merge icon) can snapshot the workspace as a git ref, review the diff
  since a checkpoint in Monaco tabs, and revert to it. CLI agents checkpoint
  automatically before each run. Handoff packages a checkpoint + request, source
  summary (marked untrusted) and changed files to a new or existing review agent.
- **ACP registry:** Settings → Integrations → ACP registry with curated agents,
  install/auth hints, one-click profile creation and launch-command health checks.
- **MCP sharing with ACP agents:** configured MCP servers are injected into
  `session/new.mcpServers`, so external agents see the same tool set as HIM+
  sessions (per-agent server instances; shared config/health source).
- **Notebooks follow the user's JupyterLab behaviour:** HIM+ detects
  `~/.jupyter` (theme selection, notebook `codeCellConfig`, `custom.css`) and
  mirrors cell line numbers, soft wrap and auto-closing brackets. The visual theme
  stays HIM+; Settings → Appearance shows the detection and can rescan.
- **Automatic data wrangler:** DataFrames now render **inline inside the cell that
  produced them** with PyCharm-style headers (type, null/unique counts, histograms,
  top values) and preview rows; inline views support column sort, row filtering and
  7/25/100-row preview sizes, and are **restored from saved notebook outputs** when
  a notebook is reopened (marked "saved output"). Wrangle/Profile/Open expand the
  full grid (toggle in Settings → Appearance). Added a column profile panel (type,
  null %, min/max/mean/std, numeric histograms, top values), JSON export alongside
  CSV, and pure helpers with tests.
- Workspace file-access restriction setting (default on): the renderer file IPC
  refuses paths outside the opened workspace, and the Settings → Appearance card
  can relax it. Agent file tools remain workspace-contained regardless.
- Approval cards now show the full shell command, its working directory, and an
  explicit "runs with your user permissions" note before execution.
- Manual update check in Settings → About: reads an optional JSON update
  manifest (`HIM_UPDATE_MANIFEST_URL` or `%APPDATA%\HIM+\update-feed.json`),
  reports the latest version/URL/checksum and never auto-installs.
- ACP agent sign-in support: HIM+ now reads the agent's advertised `authMethods`
  and runs its `authenticate` flow (e.g. Cline's browser sign-in) before opening
  a session; agents that require an external login (Copilot CLI) get an
  actionable message instead of a bare exit code.
- **CLI agents (terminal bridge):** a new agent backend for CLIs without ACP.
  Settings → Integrations → CLI agents has presets (Freebuff, Aider, Claude Code,
  Codex CLI, Gemini CLI) and custom commands; sessions run the CLI in a real PTY,
  stream output into the chat pane, send chat lines as terminal input, and expose
  a raw terminal for sign-in/permission screens. The chat view clearly states
  that HIM+ approvals and diffs do not apply to CLI agents.
- ACP failures now include the agent's own stderr output and targeted hints
  (missing CLI, outdated ACP flags, provider authentication, no models).
- Editor-focused tests: inline-edit sanitisation/validation, workspace path
  containment, system-prompt identity/context, ACP auth/error diagnostics, and
  version comparison.
- MIT LICENSE, PRIVACY.md, CHANGELOG.md, and a GitHub Actions Windows build
  workflow with SHA-256 checksums and explicit unsigned-build disclosure.
- SECURITY.md with the security model (keys, file access, commands, network),
  known limitations, reporting process, and build-verification steps; README now
  has a "Trust and verification" table linking each claim to its code and test.

- **New agent tools:** `spawn_subagent` / `list_subagents` delegate a focused
  task to a child session and report its result; `lsp_definition`,
  `lsp_references` and `lsp_symbols` expose the workspace language server to the
  agent; `start_background_process`, `read_background_process`,
  `stop_background_process` and `list_background_processes` run long-lived
  commands (dev servers, watchers) and inspect their output.
- **Per-file write leases:** concurrent Mission Control sessions serialise
  read-modify-write on the same path, so two agents editing one file cannot
  lose an update. Unrelated files are not blocked.
- **Git branch operations:** the source-control panel can list, switch and
  create branches, and pull, push, stash and pop.
- **Search and replace:** workspace-wide replace from the search pane, with a
  confirmation that states how many matches and files are affected.
- **Notebook kernel picker:** discovers workspace `.venv`/`venv`/`.conda`
  environments, conda environments and Jupyter kernelspecs, and lets a notebook
  run against a chosen interpreter.
- **Command palette:** quick open (`Ctrl+P`) accepts a `>` prefix to run
  commands instead of opening files.
- **More debug adapters:** Go through Delve, Rust/C/C++ through codelldb, and
  custom adapters from `.him/launch.json`, in addition to Python/debugpy.

### Added

- **The VS Code extension is now a usable product on its own (0.6.0).** It no
  longer needs the HIM+ desktop app: with no `config.json`, or one with no
  enabled model, it falls back to the `him.provider.*` settings, and the panel
  shows a setup form that writes them. It streams answers, renders markdown with
  copy/insert on code blocks and clickable file references, and shows which
  files the agent read.
- **Reviewable edit proposals.** The extension agent can propose a change; the
  panel shows the real diff with line numbers and +/- counts, **Open diff**
  shows it side by side, and nothing is written until **Apply**. A proposal whose
  `oldText` no longer matches exactly once is refused rather than applied to the
  wrong lines, and line endings are preserved.
- **Editor actions and commit messages.** Explain, fix, refactor, test, document,
  review and optimise a selection from the context menu, the lightbulb or
  `Ctrl+Alt+E` / `Ctrl+Alt+F`; `Ctrl+Alt+M` writes a commit message from the
  staged (or unstaged) diff into the Source Control input box.
- **Context chips and a walkthrough.** One-click attach for the active file, the
  selection or workspace problems, plus a five-step getting-started walkthrough.
- **All 27 themes are contributed.** Twenty of the generated themes existed on
  disk but were never declared in `package.json`, so they could not be selected.
- **`npm run install:himcode`.** Prepares an unpacked HIM+ Code build: replaces
  the remaining VSCodium identity in `product.json` (macOS bundle id, tunnel
  application and mutex names, Linux desktop/icon names, report-issue and
  licence links, and two malformed Windows app ids), clears `updateUrl` so
  "Check for Updates" cannot resolve against VSCodium's channel and offer an
  unbranded build, adds the `LICENSE.txt` the About dialog links to, and
  installs the current VSIX into `data/extensions`, removing stale copies. It is
  idempotent.
- **Extension tests.** New `node:test` suites for the edit locator/applier and
  diff, the markdown renderer (including that model output cannot inject script
  tags or `javascript:` links), the manifest contract, and the HIM+ Code
  installer against a throwaway target.

### Changed

- **The chat panel now uses the IDE's own widgets.** Icons are Codicons (the
  font is bundled in `media/codicons`), so they match the rest of the workbench
  instead of a hand-drawn set. The brand row is gone — the view title already
  says HIM+ — and the session row is a title plus one overflow menu that holds
  new/rename/delete/hand-off, the completions toggle, settings, the config file,
  the desktop app and reload. The footer of text links is gone with it. Tool
  calls are a collapsible "Ran N steps" group inside the transcript rather than
  a log floating above the composer, background tasks show a status icon and a
  plain word instead of `BG`/`DONE` badges, and responses have a hover copy
  action. The composer carries the model chip, codicon attach buttons and a send
  button that stays inert until there is text. Radius, spacing and colour are
  VS Code theme tokens, so the panel restyles with the active theme.
- **VS Code extension packaging** uses the repository's own packager: two esbuild
  bundles (extension host and webview) plus README, changelog, licence, icon,
  walkthrough and all themes, with categories, keywords and source/homepage/
  support links in the manifest.
- Freebuff moved from the ACP presets to the new CLI-agent presets (its CLI has
  no ACP mode); unsupported ACP profiles for it are ignored when importing config.
- ACP presets fixed: Kilo now launches through `npx -y @kilocode/cli@latest acp`
  (legacy `kilo acp` profiles are migrated automatically), and Cline/Copilot
  entries describe their sign-in requirements.
- README rewritten: accurate product description, setup, notebooks/data
  wrangler, permissions and safety, privacy, HIM+ Code/experimental editions,
  release verification, and honest limitations.
- Agent system prompt now states that it runs inside HIM+ (not Zed/VS Code),
  includes the active file, and documents that shell commands are not
  OS-sandboxed.
- Settings → About no longer claims API keys are stored in plaintext; the
  safeStorage encryption and plaintext fallback are described accurately.
- Normalised stray text-encoding artefacts in UI strings.

### Fixed

- **CLI agents drew at the wrong size.** The PTY was spawned at a fixed 120x32
  and only resized when the terminal mounted or the panel resized, so a CLI
  started after the view mounted (Start/Restart, or the auto-start) kept the
  spawn size and full-screen TUIs such as Freebuff drew broken, wrapped
  borders. The size is now pushed again as soon as the process is running, and
  a hidden terminal no longer shrinks the PTY.
- **Toggling Transcript and back emptied the terminal.** The xterm instance was
  disposed with the view, discarding its scrollback. The terminal now stays
  mounted (hidden while the transcript is shown) and replays buffered PTY
  output when it is created, so switching sessions no longer loses history.
- **Full-screen CLIs no longer dump mangled frames into the transcript.** The
  transcript detects alternate-screen and cursor-addressing output, shows a
  "switch to Terminal" notice instead of flattened frames, and persists a short
  note rather than the raw screen.
- **CLI sessions in IDE mode.** The AI sidebar rendered mirrored terminal output
  as chat and its composer sent prompts to the native agent runtime, which has
  no CLI backend. CLI sessions now show a card that opens the live terminal in
  Mission Control, and the sidebar can start ACP and CLI agents from a profile.
- Mojibake in UI strings (`â€”`, `â€¦`, `â†’`, `Â·`, `Ã—`) is fixed across the CLI
  agent view, notebook view, data grid and cell editor, and a test now fails the
  build if such text reappears.
- Inline edit could apply model reasoning (`think` blocks, `<rewrite_this>`
  markup) to the file. Output is now sanitised (reasoning/fences/markers
  stripped) and validated before the diff is shown and again immediately before
  it is applied; invalid output is rejected and nothing is written.
- No-change inline proposals no longer surface as an error; they report that the
  model proposed no changes.
- Diff previews now use the same sanitised inline-output path.
- **Subagents could deadlock their parent.** A child inherited Review mode, but
  approval cards render only for the active session and spawning keeps the
  parent active, so the child waited for a card nobody could reach and the
  parent blocked on it indefinitely. Children are now plan-only unless the
  parent session is Auto, cannot spawn further children, are stopped when the
  parent is stopped, and a run that never completed is reported as a failure
  rather than a success.
- **A missing debug adapter crashed the app.** The adapter process was spawned
  with no `error` listener, so an adapter that was not on `PATH` raised an
  unhandled error in the main process. The spawn is now guarded and the failure
  is reported in the debug log. The Python availability check also ran before
  extension dispatch, so the Go, Rust, C/C++ and custom adapters could never
  start on a machine without Python.
- **Background processes leaked.** Nothing evicted finished entries and nothing
  terminated them on quit, so shells spawned by an agent outlived the app. They
  are now bounded and killed on `before-quit`.
- **Search replace-all could report success on a partial replace** when the
  match set was truncated, and its regex anchors behaved differently from the
  search that displayed the matches.
- **`web_fetch` corrupted fetched code.** Extracted code blocks were reinserted
  with a string replacement, so `$&`, `$1` and `$$` in the source were expanded.
  HTML entities were also decoded twice.
- **Language servers could read any path on disk** and cached the result for the
  lifetime of the app; documents are now confined to the workspace root.
- A malformed or cyclic document-symbol response from a language server
  overflowed the stack instead of being ignored.
- **Pull and push were killed after 20 seconds.** Every git command shared one
  short timeout, so a large transfer was stopped halfway and reported as a plain
  failure. Network commands now get five minutes, and a command that was stopped
  by its time limit says so.
- **A credential failure looked like a git bug.** HIM+ runs git with
  `GIT_TERMINAL_PROMPT=0`, so an HTTPS remote that needs credentials fails with
  git's raw "terminal prompts disabled" text; pull, push and stash failures now
  explain that HIM+ cannot prompt and what to use instead.
- **A stash message could throw or be read as an option.** A non-string message
  from the renderer raised a `TypeError`, and a message such as
  `--include-untracked` was passed to git as a flag; the message is now attached
  with `--message=` and anything that is not a string is ignored.
- Starting a debug session with no file open still said "Open a Python file",
  which is no longer true now that other adapters are supported.
- **The replace-all confirmation understated the edit.** Search lists one match
  per line, so the dialog's "N occurrences" was really a line count while the
  replace rewrites every occurrence on those lines. It now states the lines and
  files affected and says that every occurrence on those lines is replaced.

### Security

- Reasoning/control markup can no longer reach user files through inline edit.
- Renderer file access is workspace-confined by default; provider API keys
  remain encrypted at rest with Electron safeStorage.
- **Branch names are validated before they reach git.** The check accepted a
  name beginning with `-`, which git reads as an option rather than a branch, so
  a crafted name could turn a branch switch into other git operations. Names are
  now rejected unless they match the set git itself accepts.
- **Background processes are gated like foreground commands.** Auto mode
  allowed `start_background_process` unconditionally, which meant an agent could
  run a destructive command in a background shell without the destructive-command
  approval that a foreground command would require.
- **The notebook kernel picker only launches interpreters HIM+ discovered.** The
  selected interpreter path was passed straight to a shell, so a value such as
  `python -c "..."` ran as a command; paths are now allow-listed against the
  discovered environments and invoked without a shell.
- Language-server document reads are confined to the workspace root, closing a
  path for a malicious or misconfigured server to read arbitrary files.

## [0.1.0] - 2026-11-23

First preview release of the HIM+ desktop app for Windows x64.

### Added

- Native Electron 33 + React + Monaco desktop IDE with two modes: **Agent Mode**
  (Mission Control) and **IDE Mode**, switchable with `Ctrl+Shift+M`.
- Mission Control multi-agent sessions, including HIM+ native agent sessions and
  external agents connected over the Agent Client Protocol (ACP).
- Permission presets **plan**, **review**, and **auto**, cycleable with
  `Shift+Tab`, with visible execution state in each session.
- Approval gates that pause file writes and shell commands in Review mode, show
  the exact command/path in the approval card, and keep destructive commands
  gated even in Auto mode.
- Per-session plan artifacts (plan/notes/checklist) with inline comments and
  agent feedback, plus a Changes tab for reviewing and accepting/reverting file
  diffs.
- Isolated agent sessions through git worktrees, with per-session worktree
  branches and cleanup paths.
- BYOK provider configuration for any OpenAI-compatible endpoint: model catalog
  fetch or manual model IDs, separate primary/fast/planning defaults, custom
  headers, and optional vision/tool/context-window capability hints.
- Agent tools for reading, writing, patching, deleting, moving, searching files,
  running shell commands, git status/diff/log/commit, diagnostics, chat history
  search, web fetch, and notebook inspection/execution.
- SQLite-backed chat history in Electron `userData`, shared across agent
  backends and searchable by the agent's `search_chats` and `read_chat` tools.
- ACP agent profiles and presets (OpenCode, Hermes Agent, DeepSeek Harness,
  Cline, Kilo, GitHub Copilot CLI, Google Antigravity, plus custom commands; the
  Freebuff preset ships disabled), with streamed messages, tool calls, plans,
  file changes, model selection, and permission requests relayed into session
  state.
- Native `.ipynb` notebook tabs backed by a real Jupyter kernel through the
  `jupyter_client`/`ipykernel` Python bridge, with streaming cell output,
  interrupt, restart, run-all, and a fallback execution mode when a full kernel
  is unavailable.
- DataFrame data-wrangler grid with live preview over filter, sort, keep, drop,
  dropna, groupby, and value-counts steps; generated pandas code can be inserted
  as a new cell or inserted and run immediately.
- "Ask AI" on captured DataFrames, and agent tools `read_notebook` and
  `run_notebook_cell` with persistent kernel state.
- Monaco editor with explorer, tabs, search, quick open (`Ctrl+P`), inline edit
  (`Ctrl+K`), image preview tabs, resizable panels, workspace file watching,
  syntax highlighting, and seven HIM+ themes.
- LSP diagnostics, hover, and go-to-definition through configurable language
  servers (TypeScript, Python, Rust, Go, C/C++, plus custom entries) with
  auto-detection on `PATH`, user config in `userData/lsp.json`, and project
  config in `<workspace>/.him/lsp.json`.
- Real PTY terminal using node-pty/ConPTY on Windows, with interactive input,
  resize, and the user's shell (PowerShell/cmd profiles).
- Git panel with stage, unstage, commit, discard, branch/ahead/behind status,
  Monaco diff tabs, and git tools for the agent.
- Built-in Python debugging over the Debug Adapter Protocol using `debugpy`:
  breakpoints, continue/step, call stack, scopes/variables, evaluate, and log
  output.
- FIM-style inline completions from any OpenAI-compatible provider, with a
  true FIM (`/completions`) mode and a chat fallback, configured independently
  from chat models.
- Optional GitHub Copilot inline completions through GitHub's official Copilot
  language server, with device-flow sign-in, status/verify/sign-out actions, and
  Copilot taking precedence over HIM+ FIM when enabled.
- MCP client support for user (`userData/mcp.json`) and project
  (`<workspace>/.him/mcp.json`) stdio servers, exposing `mcp__<server>__<tool>`
  tools to the agent, with a status/reload panel.
- `web_fetch` agent tool for fetching public HTTP(S) pages as untrusted text.
- Seven themes, keyboard sounds, brand assets, Windows portable packaging, and
  shortcut installation scripts.
- Windows CI workflow that runs the tests, builds the portable package, writes
  SHA-256 checksums, and uploads the unsigned build and checksum as artifacts on
  version tags or manual dispatch.
- The packaging script now emits `release/HIM+-win32-x64/SHA256SUMS.txt` with a
  standard `<sha256>  HIM+.exe` line for release verification.
- Optional manual update check against a JSON manifest configured with
  `HIM_UPDATE_MANIFEST_URL` or `userData/update-feed.json`; HIM+ reports the
  latest version, checksum, and notes but never auto-downloads or auto-installs.
- Automated test suites for ACP client/transport/models/vision, Copilot
  connection and the real language server, DAP/debugpy, git status grouping,
  image path handling, LSP, MCP, notebook kernel bridge and wrangling, PTY and
  terminal input, inline edit, system prompt, workspace paths, version/update
  comparison, and VS Code extension helpers.

### Fixed

- Notebook execution streams partial kernel output while a cell is running
  instead of waiting for the final result, and interrupt/restart paths terminate
  the bridge cleanly.
- ACP sessions normalize agent-advertised model lists and image capabilities so
  the composer and model menu reflect what the external agent actually supports.
- Git status grouping distinguishes index and worktree states, including
  untracked files, so the status letters and diff views match.
- LSP lifecycle handling reopens already-open documents when a server starts or
  restarts, avoiding missing diagnostics on first edit.
- Terminal input handling keeps IME/composition and control keys working in the
  PTY, including terminal focus and command-run paths.
- Data-wrangler previews and generated pandas code stay in sync with the applied
  filter/sort/group steps and column selections.

### Security

- Provider API keys are encrypted at rest with Electron `safeStorage` (`enc:`
  prefix in `config.json`); plaintext is used only when encryption is
  unavailable.
- Agent file tools are workspace-contained: paths are resolved and rejected when
  they escape the open workspace; `.git` internals are blocked.
- Renderer file IPC is guarded to the workspace by default, closing the path for
  a compromised renderer to read or write outside the project.
- Approval cards show the command or file path that will be acted on; destructive
  commands remain approval-gated in Auto mode, and "Allow always" is not offered
  for destructive commands.
- Plan mode removes write, delete, move, commit, and terminal tools entirely;
  review mode gates every mutation.
- Fetched web pages, repository text, MCP results, and recalled chat history are
  treated as untrusted data in the agent system prompt to reduce prompt-injection
  risk.
- Local secret handling: HIM+ includes no telemetry or analytics; network
  requests are limited to the providers and integrations the user configures.
