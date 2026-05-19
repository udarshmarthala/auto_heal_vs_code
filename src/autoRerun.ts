import * as vscode from "vscode";
import * as fs from "fs";
import * as path from "path";
import { applyPatch } from "diff";
import { normalizeDiff } from "./fixParser";
import { getOutput } from "./output";

export interface RerunResult {
  applied: boolean;
  retryCount: number;
  reason?: string;
}

function readMaxRetries(): number {
  return vscode.workspace
    .getConfiguration("autoheal")
    .get<number>("maxRetries", 3);
}

/**
 * Apply a unified diff to a file on disk.
 * Returns true if the patch was applied successfully (atomically),
 * false if context lines did not match.
 */
export function applyDiff(filePath: string, diff: string): boolean {
  const out = getOutput();
  let original: string;
  try {
    original = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    out.appendLine(`[applyDiff] read failed: ${(err as Error).message}`);
    return false;
  }

  const cleaned = normalizeDiff(diff);
  const patched = applyPatch(original, cleaned);

  if (patched === false || typeof patched !== "string") {
    out.appendLine(
      `[applyDiff] applyPatch rejected: context mismatch on ${filePath}`
    );
    return false;
  }

  try {
    writeAtomic(filePath, patched);
    out.appendLine(`[applyDiff] applied patch to ${filePath}`);
    return true;
  } catch (err) {
    out.appendLine(`[applyDiff] write failed: ${(err as Error).message}`);
    return false;
  }
}

function writeAtomic(filePath: string, contents: string): void {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.${path.basename(filePath)}.autoheal.tmp`);
  fs.writeFileSync(tmp, contents, "utf8");
  fs.renameSync(tmp, filePath);
}

/**
 * Re-issue the original run command in the same Auto-Heal terminal.
 * Uses shell integration when available so we can capture the next exit.
 */
export async function rerunInTerminal(
  runCommand: string,
  workingDirectory: string,
  terminalName = "Auto-Heal"
): Promise<vscode.Terminal> {
  let terminal = vscode.window.terminals.find((t) => t.name === terminalName);
  if (!terminal || terminal.exitStatus !== undefined) {
    terminal = vscode.window.createTerminal({
      name: terminalName,
      cwd: workingDirectory,
    });
  }
  terminal.show(false);

  const si = (terminal as vscode.Terminal & {
    shellIntegration?: { executeCommand: (cmd: string) => unknown };
  }).shellIntegration;

  if (si && typeof si.executeCommand === "function") {
    si.executeCommand(runCommand);
  } else {
    terminal.sendText(runCommand, true);
  }
  return terminal;
}

/**
 * Apply the diff, then re-run the original command.
 * Caller owns retry-counter persistence across runs.
 */
export async function acceptAndRerun(
  filePath: string,
  diff: string,
  runCommand: string,
  workingDirectory: string,
  retryCount = 0
): Promise<RerunResult> {
  const maxRetries = readMaxRetries();
  if (retryCount >= maxRetries) {
    vscode.window.showWarningMessage(
      `Auto-Heal: reached max retries (${maxRetries}). Stopping.`
    );
    return { applied: false, retryCount, reason: "max-retries" };
  }

  if (!diff || diff.trim().length === 0) {
    return { applied: false, retryCount, reason: "empty-diff" };
  }

  const applied = applyDiff(filePath, diff);
  if (!applied) {
    vscode.window.showErrorMessage(
      "Auto-Heal: could not apply diff cleanly. File may have changed."
    );
    return { applied: false, retryCount, reason: "patch-rejected" };
  }

  await rerunInTerminal(runCommand, workingDirectory);
  return { applied: true, retryCount: retryCount + 1 };
}
