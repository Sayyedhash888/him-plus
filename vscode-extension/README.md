# HIM+ for HIM+ Code

An AI panel for HIM+ Code (and any VS Code 1.106+ build) that uses **your own models**:
chat with workspace tools, reviewable edit proposals, inline completions, editor actions,
commit messages — and 27 colour themes.

## What you get

**Chat that can see the workspace.** The panel lives in the secondary side bar (right).
The agent reads files, searches code, lists problems and reads the active editor before it
answers, and it says which file it looked at.

**Edits you approve.** Ask for a change and HIM+ proposes an edit card with the real diff.
Nothing is written until you press **Apply**, and **Open diff** shows it side by side first.
If the file changed in the meantime, HIM+ refuses rather than editing the wrong lines.

**Editor actions.** Select code, then use the context menu, the lightbulb, or the keyboard:

| Action | Shortcut |
| --- | --- |
| Explain selection | `Ctrl+Alt+E` |
| Fix selection | `Ctrl+Alt+F` |
| Refactor / test / document / review / optimise | Editor context menu → HIM+ |
| Open the chat panel | `Ctrl+Alt+I` |
| Generate a commit message | `Ctrl+Alt+M` (Source Control) |

**Inline completions.** Suggestions from the fast model in your HIM+ settings, with a status-bar
toggle. Native `/completions` when the desktop app is in FIM mode, chat completions otherwise.

**Context chips.** Attach the active file, the current selection or the workspace problems to the
next message with one click.

**Background helpers.** The agent can delegate an independent read-only task to a subagent and
keep chatting; the report lands in the same session. Up to three run at once.

**Sessions.** Multiple independent conversations in one panel, with rename, delete and a
**Handoff** button that hands the transcript to a review agent.

**27 themes.** From HIM+ Black to Amber CRT — see the list below.

## Requirements

- HIM+ Code or VS Code **1.106 or newer**.
- One of:
  - a HIM+ desktop install that has written `config.json` at least once (its providers, models and
    DPAPI-encrypted API key are used automatically), or
  - any OpenAI-compatible provider, entered in the panel's setup form or in the `him.provider.*`
    settings.

## Settings

| Setting | Default | Purpose |
| --- | --- | --- |
| `him.chat.openOnStartup` | `true` | Reveal the panel when a window starts. |
| `him.chat.stream` | `true` | Stream answers as they are generated. |
| `him.chat.systemPrompt` | `""` | Extra instructions appended to the system prompt. |
| `him.autocomplete.enabled` | `true` | Inline completions on/off. |
| `him.configPath` | `""` | Path to HIM+ `config.json`; empty uses the app-data directory. |
| `him.apiKey` | `""` | Plaintext key override, for hosts where DPAPI decryption is unavailable. |
| `him.provider.baseUrl` | `""` | Standalone OpenAI-compatible base URL, used only when `config.json` has no enabled model. |
| `him.provider.apiKey` | `""` | API key for the standalone provider. |
| `him.provider.model` | `""` | Model id for the standalone provider, e.g. `gpt-4o-mini`. |
| `him.provider.name` | `""` | Display name for the standalone provider. |
| `him.desktopPath` | `""` | Path to the HIM+ desktop executable. |

## Commands

Everything is under the **HIM+** category in the Command Palette: Open Chat, Focus Chat, New Chat,
Explain/Fix/Refactor/Test/Document/Review/Optimise Selection, Add File/Selection/Problems to Chat,
Generate Commit Message, Toggle Autocomplete, Reload Configuration, Open Configuration File, Open
HIM+ Desktop.

## Themes

HIM+ Black · Dark Grey · Light · Marimo · Midnight · Terminal · Sandstone · Nordic · Vampire ·
Solarized Dark · Solarized Light · Gruvbox · Gruvbox Light · Tokyo Night · Catppuccin · Rose Pine ·
Everforest · Kanagawa · Monokai · GitHub Dark · GitHub Light · One Dark · Ayu Dark · Material Ocean ·
Neon Grid · Amber CRT · Glacier

## Privacy

Prompts, file contents you attach and completion context are sent only to the provider you
configured in HIM+. Nothing is sent to a HIM+ server; there is none. Telemetry is not collected.
