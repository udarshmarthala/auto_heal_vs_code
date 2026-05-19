import * as vscode from "vscode";
import * as path from "path";
import * as fs from "fs";
import { parseTerminalOutput } from "./errorParser";
import { getFixFromClaudeCode } from "./claudeCodeRunner";
import {
  showInlineSuggestion,
  clearSuggestion,
  acceptActive,
  rejectActive,
} from "./inlineSuggestion";
import { acceptAndRerun, applyDiff, rerunInTerminal } from "./autoRerun";
import { getOutput, disposeOutput } from "./output";

// ---- module state ----
let isAnalyzing = false;
let lastRunCommand = "";
let lastWorkingDir = "";
const retryCounter = new Map<string, number>(); // keyed by absolute file path

// ---- VS Code shell integration typings (cast-only; API is stable since 1.93) ----
type ShellExecution = {
  read(): AsyncIterable<string>;
  commandLine?: { value: string };
  cwd?: vscode.Uri;
};
type ShellEndEvent = {
  terminal: vscode.Terminal;
  execution: ShellExecution;
  exitCode: number | undefined;
};

export function activate(context: vscode.ExtensionContext) {
  const out = getOutput();
  out.appendLine("[AutoHeal] activated");

  const systemPromptPath = getRepairAgentPath(context);

  // ---- 1. Shell integration: listen for end-of-command events ----
  const winAny = vscode.window as unknown as {
    onDidEndTerminalShellExecution?: (
      cb: (e: ShellEndEvent) => void
    ) => vscode.Disposable;
    onDidStartTerminalShellExecution?: (
      cb: (e: { execution: ShellExecution }) => void
    ) => vscode.Disposable;
  };

  if (typeof winAny.onDidEndTerminalShellExecution === "function") {
    const endDisp = winAny.onDidEndTerminalShellExecution(async (e) => {
      const exitCode = e.exitCode ?? 0;
      if (exitCode === 0 || isAnalyzing) return;

      const cmdLine = e.execution.commandLine?.value ?? lastRunCommand;
      const cwd = e.execution.cwd?.fsPath ?? resolveWorkspaceDir();
      lastRunCommand = cmdLine;
      lastWorkingDir = cwd;

      const output = await drainExecution(e.execution);
      if (!output.trim()) return;

      await handleError(output, cmdLine, cwd, exitCode, systemPromptPath);
    });
    context.subscriptions.push(endDisp);
  } else {
    out.appendLine(
      "[AutoHeal] shell integration API unavailable — needs VS Code 1.93+"
    );
    vscode.window.showWarningMessage(
      "Auto-Heal needs VS Code 1.93+ for terminal shell integration."
    );
  }

  if (typeof winAny.onDidStartTerminalShellExecution === "function") {
    const startDisp = winAny.onDidStartTerminalShellExecution((e) => {
      const cmd = e.execution.commandLine?.value;
      if (cmd) lastRunCommand = cmd;
    });
    context.subscriptions.push(startDisp);
  }

  // ---- 2. Commands ----
  context.subscriptions.push(
    vscode.commands.registerCommand("autoheal.acceptFix", () => acceptActive()),
    vscode.commands.registerCommand("autoheal.rejectFix", () => rejectActive()),
    vscode.commands.registerCommand("autoheal.showOutput", () => out.show()),
    vscode.commands.registerCommand("autoheal.runAndWatch", () =>
      runAndWatch()
    )
  );

  vscode.window.setStatusBarMessage(
    "⚡ Auto-Heal active — errors will be fixed automatically",
    4000
  );
}

async function runAndWatch(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage("Auto-Heal: no active editor.");
    return;
  }
  const filePath = editor.document.uri.fsPath;
  const ext = path.extname(filePath);
  const cmdMap: Record<string, string> = {
    ".py": `python3 "${filePath}"`,
    ".js": `node "${filePath}"`,
    ".mjs": `node "${filePath}"`,
    ".ts": `ts-node "${filePath}"`,
    ".rb": `ruby "${filePath}"`,
    ".go": `go run "${filePath}"`,
  };
  const cmd = cmdMap[ext];
  if (!cmd) {
    vscode.window.showWarningMessage(
      `Auto-Heal: no run command configured for ${ext}`
    );
    return;
  }

  lastRunCommand = cmd;
  lastWorkingDir = path.dirname(filePath);
  retryCounter.delete(filePath);

  await rerunInTerminal(cmd, lastWorkingDir);
}

async function handleError(
  terminalOutput: string,
  runCommand: string,
  workingDirectory: string,
  exitCode: number,
  systemPromptPath: string
): Promise<void> {
  isAnalyzing = true;
  const out = getOutput();
  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Left,
    100
  );
  statusBar.text = "$(sync~spin) Auto-Heal: analyzing error...";
  statusBar.show();

  try {
    const errorCtx = parseTerminalOutput(
      terminalOutput,
      runCommand,
      workingDirectory,
      exitCode
    );

    if (!errorCtx) {
      out.appendLine("[handleError] no parseable error in output, skipping");
      return;
    }

    const watchedLanguages = vscode.workspace
      .getConfiguration("autoheal")
      .get<string[]>("languages", ["python", "javascript", "typescript"]);
    if (!watchedLanguages.includes(errorCtx.language)) {
      out.appendLine(
        `[handleError] language ${errorCtx.language} not watched, skipping`
      );
      return;
    }

    const currentRetries = retryCounter.get(errorCtx.filePath) ?? 0;
    const maxRetries = vscode.workspace
      .getConfiguration("autoheal")
      .get<number>("maxRetries", 3);
    if (currentRetries >= maxRetries) {
      vscode.window.showWarningMessage(
        `Auto-Heal: ${path.basename(
          errorCtx.filePath
        )} hit max retries (${maxRetries}). Stopping.`
      );
      return;
    }

    statusBar.text = "$(sync~spin) Auto-Heal: asking Claude Code...";

    const fix = await getFixFromClaudeCode(errorCtx, systemPromptPath);

    if (fix.unfixable) {
      vscode.window.showWarningMessage(
        `Auto-Heal: unfixable — ${fix.unfixableReason}`
      );
      return;
    }

    const autoAccept = vscode.workspace
      .getConfiguration("autoheal")
      .get<boolean>("autoAccept", false);

    if (autoAccept) {
      const applied = applyDiff(errorCtx.filePath, fix.diff);
      if (!applied) {
        vscode.window.showErrorMessage(
          "Auto-Heal: could not apply diff cleanly."
        );
        return;
      }
      retryCounter.set(errorCtx.filePath, currentRetries + 1);
      vscode.window.setStatusBarMessage(
        `⚡ Auto-Heal: ${fix.explanation}`,
        5000
      );
      await rerunInTerminal(runCommand, workingDirectory);
      return;
    }

    await showInlineSuggestion(
      {
        filePath: errorCtx.filePath,
        errorLineNumber: errorCtx.errorLineNumber,
      },
      fix,
      async () => {
        const result = await acceptAndRerun(
          errorCtx.filePath,
          fix.diff,
          runCommand,
          workingDirectory,
          currentRetries
        );
        if (result.applied) {
          retryCounter.set(errorCtx.filePath, result.retryCount);
        }
      },
      () => {
        retryCounter.delete(errorCtx.filePath);
      }
    );
  } catch (err) {
    const msg = (err as Error).message ?? String(err);
    out.appendLine(`[handleError] ${msg}`);
    vscode.window.showErrorMessage(`Auto-Heal error: ${msg}`);
  } finally {
    statusBar.dispose();
    isAnalyzing = false;
  }
}

async function drainExecution(execution: ShellExecution): Promise<string> {
  let buf = "";
  try {
    for await (const chunk of execution.read()) {
      buf += chunk;
      if (buf.length > 64 * 1024) break; // cap at 64 KiB
    }
  } catch {
    /* stream closed */
  }
  return buf;
}

function resolveWorkspaceDir(): string {
  return (
    lastWorkingDir ||
    vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ||
    process.cwd()
  );
}

function getRepairAgentPath(context: vscode.ExtensionContext): string {
  // 1. Bundled in extension
  const bundled = path.join(context.extensionPath, "prompts", "repair-agent.md");
  if (fs.existsSync(bundled)) return bundled;
  // 2. Fallback: workspace root CLAUDE.md (legacy)
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspaceRoot) {
    const p = path.join(workspaceRoot, "CLAUDE.md");
    if (fs.existsSync(p)) return p;
  }
  return bundled; // will error at read-time with a clear message
}

export function deactivate(): void {
  clearSuggestion();
  retryCounter.clear();
  disposeOutput();
}
