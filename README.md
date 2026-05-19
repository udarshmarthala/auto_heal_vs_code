# ⚡ Auto-Heal — VS Code Extension

Automatically detects runtime errors in your terminal and suggests **inline AI
fixes** powered by **Claude Code** — using your own Anthropic account, so you
pay only for what you actually fix.

---

## How it works

1. Run your code (`Cmd/Ctrl+Shift+R`, or any terminal command).
2. If it exits non-zero with a recognizable traceback, Auto-Heal captures the
   error context.
3. Claude Code analyzes it and returns a minimal unified diff.
4. The fix appears as a ghost-text hint at the error line plus a side-panel
   diff preview.
5. Press **Enter** to accept (patch is applied atomically, command re-runs)
   or **Esc** to dismiss.

A per-file retry counter prevents infinite fix loops (default cap: 3).

---

## Requirements

- **VS Code 1.93+** (uses the stable terminal shell integration API).
- **Claude Code** installed and authenticated:
  ```bash
  npm install -g @anthropic-ai/claude-code
  claude login
  ```
- Node 18+.

---

## Install (from VSIX, local dev)

```bash
git clone https://github.com/your-publisher-id/autoheal-vscode
cd autoheal-vscode
npm install
npm run compile
code --install-extension $(npm run -s package | tail -n1)
```

Or just open the folder in VS Code and press **F5** to launch an Extension
Development Host.

---

## Project layout

```
autoheal-vscode/
├── CLAUDE.md                 ← developer guide (this codebase)
├── prompts/
│   └── repair-agent.md       ← system prompt sent to Claude Code at fix-time
├── src/
│   ├── extension.ts          ← activate(), shell integration listeners
│   ├── errorParser.ts        ← terminal output → ErrorContext
│   ├── claudeCodeRunner.ts   ← Claude Code SDK call + diff parsing
│   ├── inlineSuggestion.ts   ← ghost text + webview panel
│   ├── autoRerun.ts          ← diff.applyPatch + re-run command
│   └── output.ts             ← shared output channel
├── tests/                    ← mocha unit tests
├── .vscode/                  ← launch + tasks for F5 debug
├── package.json
├── tsconfig.json
├── LICENSE
└── CHANGELOG.md
```

---

## Settings

| Setting | Default | Description |
|---|---|---|
| `autoheal.maxRetries` | `3` | Max fix attempts per file before giving up. |
| `autoheal.autoAccept` | `false` | Skip the confirmation panel — apply fixes silently. |
| `autoheal.languages` | `["python","javascript","typescript"]` | Languages whose errors will trigger Auto-Heal. |
| `autoheal.timeoutMs` | `30000` | Timeout for a single Claude Code request. |

---

## Commands

| Command | Default keybinding |
|---|---|
| `Auto-Heal: Run & Watch for Errors` | `Cmd/Ctrl+Shift+R` |
| `Auto-Heal: Accept Fix` | `Enter` (when fix is ready and editor not focused) |
| `Auto-Heal: Dismiss Fix` | `Esc` (when fix is ready) |
| `Auto-Heal: Show Output Log` | (palette) |

---

## Cost

All Claude Code calls use **your own `claude login` credentials**. You are
billed directly by Anthropic. This extension never proxies, batches, or
re-bills.

---

## License

MIT — see [LICENSE](LICENSE).
