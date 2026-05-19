# Auto-Heal VS Code Extension — Developer Guide

This file documents the **extension codebase** (TypeScript). The strict diff-only
rules sent to Claude Code at fix-time live in `prompts/repair-agent.md` — that
file is bundled and read at runtime as the SDK `systemPrompt`. Do not merge the
two purposes.

---

## What this extension does

Watches the user's terminal. When a command exits non-zero with a recognizable
runtime traceback, it captures the error context, hands it to the Claude Code
SDK (the user's own `claude login` credentials), receives a unified diff,
previews it inline, applies it on accept, and re-runs the command.

---

## Architecture

```
                            VS Code
   ┌────────────────────────────────────────────────────────┐
   │                                                        │
   │   extension.ts ── activate(), wires shell-integration   │
   │        │                                                │
   │        ▼                                                │
   │   errorParser.ts ── traceback → ErrorContext           │
   │        │                                                │
   │        ▼                                                │
   │   claudeCodeRunner.ts ── ErrorContext → FixResult       │
   │        │                  (calls @anthropic-ai/claude-code)
   │        ▼                                                │
   │   inlineSuggestion.ts ── ghost text + webview panel    │
   │        │                                                │
   │        ▼                                                │
   │   autoRerun.ts ── applyPatch + rerun in terminal       │
   │                                                        │
   └────────────────────────────────────────────────────────┘
```

| Module | Responsibility |
|---|---|
| `src/extension.ts` | Activation, shell integration listeners, command registration, retry state |
| `src/errorParser.ts` | Detects language, extracts file/line/traceback from raw terminal output |
| `src/claudeCodeRunner.ts` | Loads SDK, sends prompt, parses `--- a/... +++ b/...` diff response |
| `src/inlineSuggestion.ts` | Renders ghost-text + side-panel diff preview, handles accept/reject |
| `src/autoRerun.ts` | `diff.applyPatch` wrapper, atomic file write, re-issues run command |
| `prompts/repair-agent.md` | System prompt sent to Claude Code — constrains output to diff-only |

---

## Tech stack

- **Language**: TypeScript (strict mode), targets ES2020 / CommonJS.
- **Runtime**: Node host inside VS Code ≥ 1.93 (shell integration API required).
- **SDK**: `@anthropic-ai/claude-code` — user must `claude login` once.
- **Diff**: `diff` npm package, `applyPatch` for safe context-validated patching.
- **Tests**: `mocha` + `chai` for pure-logic units (parser, diff). Extension host
  integration tests are out of scope for v0.

---

## Build / dev / debug

```bash
npm install
npm run watch        # incremental TSC into ./out
# Then in VS Code: press F5 → "Run Extension" launches Extension Development Host
npm test             # run mocha unit tests
npm run package      # build .vsix for marketplace upload
```

`.vscode/launch.json` is already configured for F5 debugging.

---

## Settings (read at runtime)

| Setting | Type | Default | Wired in |
|---|---|---|---|
| `autoheal.maxRetries` | number | 3 | `autoRerun.ts` |
| `autoheal.autoAccept` | boolean | false | `extension.ts` (skips panel when true) |
| `autoheal.languages` | string[] | `["python","javascript","typescript"]` | `extension.ts` (filter) |
| `autoheal.timeoutMs` | number | 30000 | `claudeCodeRunner.ts` |

Read via `vscode.workspace.getConfiguration("autoheal")`. Never hardcode.

---

## Coding conventions

- TypeScript `strict: true`. No `any` unless interfacing with VS Code's
  proposed/typed-loosely surface (e.g. shell integration cast).
- Errors: never swallow. Either bubble to `handleError` (which surfaces a VS Code
  notification) or log via `vscode.window.createOutputChannel("Auto-Heal")`.
- No `console.log` except behind a debug guard. Use the output channel.
- Modules export functions, not classes, unless state is genuinely needed.
- File paths: always use `path.join` + `path.isAbsolute`. Never concatenate.
- Async: `async/await`. No raw `.then()` chains.

---

## What not to do

- Do not commit `out/`, `node_modules/`, `*.vsix`, or `.env`.
- Do not call `child_process.execSync` on hot paths (parser caches runtime
  version on first hit).
- Do not write to the source file while the user has unsaved buffer edits —
  always check `editor.document.isDirty` first.
- Do not re-register `autoheal.acceptFix` / `autoheal.rejectFix` per-suggestion.
  They are registered once in `activate()` and delegate to the active session.

---

## Marketplace publish

```bash
npm run package                      # produces autoheal-<version>.vsix
vsce login your-publisher-id         # one-time
vsce publish patch                   # bumps version + uploads
```

Pre-publish checklist:
- README screenshot exists at `media/screenshot.png`.
- `package.json` `repository`, `bugs`, `license`, `icon` fields are populated.
- `CHANGELOG.md` has a section for the new version.
- `.vscodeignore` excludes `src/`, `tests/`, `tsconfig.json`, etc.
