import * as vscode from "vscode";
import { FixResult } from "./claudeCodeRunner";

interface ActiveSession {
  onAccept: () => Promise<void>;
  onReject: () => void;
  panel: vscode.WebviewPanel;
  decoration: vscode.TextEditorDecorationType;
}

let ghostDecoration: vscode.TextEditorDecorationType | undefined;
let activeSession: ActiveSession | undefined;

export function getActiveSession(): ActiveSession | undefined {
  return activeSession;
}

export async function showInlineSuggestion(
  ctx: { filePath: string; errorLineNumber: number },
  fix: FixResult,
  onAccept: () => Promise<void>,
  onReject: () => void
): Promise<void> {
  clearSuggestion();

  const uri = vscode.Uri.file(ctx.filePath);
  let editor = vscode.window.visibleTextEditors.find(
    (e) => e.document.uri.fsPath === ctx.filePath
  );
  if (!editor) {
    const doc = await vscode.workspace.openTextDocument(uri);
    editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
  }

  const lineIdx = Math.max(
    0,
    Math.min(ctx.errorLineNumber - 1, editor.document.lineCount - 1)
  );
  const errorLine = editor.document.lineAt(lineIdx);
  editor.revealRange(errorLine.range, vscode.TextEditorRevealType.InCenter);

  ghostDecoration = vscode.window.createTextEditorDecorationType({
    after: {
      contentText: "  ⚡ Auto-Heal fix ready — Enter to accept, Esc to dismiss",
      color: new vscode.ThemeColor("editorCodeLens.foreground"),
      fontStyle: "italic",
    },
    backgroundColor: new vscode.ThemeColor("diffEditor.insertedLineBackground"),
    isWholeLine: true,
  });
  editor.setDecorations(ghostDecoration, [errorLine.range]);

  const panel = vscode.window.createWebviewPanel(
    "autohealFix",
    "⚡ Auto-Heal Fix",
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: false }
  );
  panel.webview.html = buildWebviewHtml(fix, ctx.errorLineNumber);

  activeSession = { onAccept, onReject, panel, decoration: ghostDecoration };
  await vscode.commands.executeCommand(
    "setContext",
    "autoheal.fixReady",
    true
  );

  // Backup notification — buttons still work even if focus moves
  vscode.window
    .showInformationMessage(
      `⚡ Auto-Heal: ${fix.explanation}`,
      { modal: false },
      "Accept & Re-run",
      "Dismiss"
    )
    .then((choice) => {
      if (!activeSession) return; // already handled by keyboard
      if (choice === "Accept & Re-run") {
        void acceptActive();
      } else if (choice === "Dismiss") {
        rejectActive();
      }
    });
}

export async function acceptActive(): Promise<void> {
  const s = activeSession;
  if (!s) return;
  await teardown();
  await s.onAccept();
}

export function rejectActive(): void {
  const s = activeSession;
  if (!s) return;
  void teardown();
  s.onReject();
}

async function teardown(): Promise<void> {
  if (activeSession) {
    activeSession.panel.dispose();
    activeSession.decoration.dispose();
    activeSession = undefined;
  }
  ghostDecoration?.dispose();
  ghostDecoration = undefined;
  await vscode.commands.executeCommand(
    "setContext",
    "autoheal.fixReady",
    false
  );
}

export function clearSuggestion(): void {
  void teardown();
}

function buildWebviewHtml(fix: FixResult, errorLine: number): string {
  const diffLines = fix.diff
    .split("\n")
    .map((line) => {
      if (line.startsWith("+") && !line.startsWith("+++")) {
        return `<div class="add">${escapeHtml(line)}</div>`;
      } else if (line.startsWith("-") && !line.startsWith("---")) {
        return `<div class="remove">${escapeHtml(line)}</div>`;
      } else if (line.startsWith("@@")) {
        return `<div class="hunk">${escapeHtml(line)}</div>`;
      }
      return `<div class="ctx">${escapeHtml(line)}</div>`;
    })
    .join("");

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
  body { font-family: var(--vscode-font-family); font-size: 13px; padding: 16px; background: var(--vscode-editor-background); color: var(--vscode-editor-foreground); }
  h3 { margin: 0 0 8px; font-size: 14px; }
  .explain { background: var(--vscode-textBlockQuote-background); border-left: 3px solid var(--vscode-activityBarBadge-background); padding: 8px 12px; margin-bottom: 14px; border-radius: 4px; font-style: italic; }
  .diff { font-family: var(--vscode-editor-font-family); font-size: 12px; line-height: 1.7; border: 1px solid var(--vscode-panel-border); border-radius: 4px; overflow: hidden; }
  .add { background: rgba(40,167,69,0.15); color: var(--vscode-gitDecoration-addedResourceForeground); padding: 0 8px; }
  .remove { background: rgba(220,53,69,0.15); color: var(--vscode-gitDecoration-deletedResourceForeground); padding: 0 8px; text-decoration: line-through; opacity: 0.8; }
  .hunk { background: var(--vscode-textBlockQuote-background); padding: 0 8px; color: var(--vscode-descriptionForeground); }
  .ctx { padding: 0 8px; }
  .hint { margin-top: 14px; font-size: 11px; color: var(--vscode-descriptionForeground); }
  kbd { background: var(--vscode-keybindingLabel-background); border: 1px solid var(--vscode-keybindingLabel-border); border-radius: 3px; padding: 1px 5px; font-size: 11px; }
</style>
</head>
<body>
<h3>⚡ Auto-Heal Suggestion — Line ${errorLine}</h3>
<div class="explain">${escapeHtml(fix.explanation)}</div>
<div class="diff">${diffLines}</div>
<div class="hint">Press <kbd>Enter</kbd> to accept · <kbd>Esc</kbd> to dismiss</div>
</body>
</html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
