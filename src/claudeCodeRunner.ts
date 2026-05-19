import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";
import * as vscode from "vscode";
import { buildPrompt, ErrorContext } from "./errorParser";
import { parseFixOutput, FixResult } from "./fixParser";
import { getOutput } from "./output";

export { FixResult } from "./fixParser";

let cachedSystemPrompt: string | undefined;
let cachedSDK: any | undefined;

function readTimeoutMs(): number {
  return vscode.workspace
    .getConfiguration("autoheal")
    .get<number>("timeoutMs", 30_000);
}

function loadSystemPrompt(promptPath: string): string {
  if (cachedSystemPrompt !== undefined) return cachedSystemPrompt;
  cachedSystemPrompt = fs.readFileSync(promptPath, "utf8");
  return cachedSystemPrompt;
}

async function getClaudeSDK(): Promise<any> {
  if (cachedSDK) return cachedSDK;
  try {
    cachedSDK = await import("@anthropic-ai/claude-code");
    return cachedSDK;
  } catch {
    // Fall back to global install path
    try {
      const globalRoot = execSync("npm root -g", {
        encoding: "utf8",
        timeout: 3000,
      }).trim();
      const globalPath = path.join(globalRoot, "@anthropic-ai", "claude-code");
      if (fs.existsSync(globalPath)) {
        cachedSDK = await import(globalPath);
        return cachedSDK;
      }
    } catch {
      // fallthrough to throw
    }
    throw new Error(
      "Claude Code SDK not found. Run: npm install -g @anthropic-ai/claude-code && claude login"
    );
  }
}

export async function getFixFromClaudeCode(
  ctx: ErrorContext,
  systemPromptPath: string,
  onProgress?: (text: string) => void
): Promise<FixResult> {
  const out = getOutput();
  const sdk = await getClaudeSDK();
  const prompt = buildPrompt(ctx);
  const systemPrompt = loadSystemPrompt(systemPromptPath);

  const abortController = new AbortController();
  const timeoutMs = readTimeoutMs();
  const timeout = setTimeout(() => abortController.abort(), timeoutMs);

  let rawOutput = "";

  try {
    for await (const message of sdk.query({
      prompt,
      abortController,
      options: {
        maxTurns: 1,
        cwd: ctx.workingDirectory,
        systemPrompt,
      },
    })) {
      if (message.type === "assistant" && message.message?.content) {
        for (const block of message.message.content) {
          if (block.type === "text") {
            rawOutput += block.text;
            onProgress?.(block.text);
          }
        }
      }
    }
  } catch (err) {
    out.appendLine(`[claudeCodeRunner] SDK error: ${(err as Error).message}`);
    if (abortController.signal.aborted) {
      return {
        diff: "",
        explanation: "",
        unfixable: true,
        unfixableReason: `Claude Code timed out after ${timeoutMs}ms`,
      };
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  return parseFixOutput(rawOutput.trim());
}
