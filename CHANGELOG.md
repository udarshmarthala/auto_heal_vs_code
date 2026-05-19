# Changelog

## 0.1.0 — 2026-05-18

Initial release.

- Detects runtime errors via VS Code shell integration API (≥ 1.93).
- Parses Python, JavaScript, TypeScript, Ruby, Go tracebacks.
- Sends context to Claude Code SDK using the user's own credentials.
- Renders fix as inline ghost-text + side-panel diff preview.
- Accept (Enter) applies the patch via `diff.applyPatch` and re-runs the
  command. Reject (Esc) dismisses.
- Settings: `maxRetries`, `autoAccept`, `languages`, `timeoutMs`.
- Per-file retry counter prevents fix-loops.
