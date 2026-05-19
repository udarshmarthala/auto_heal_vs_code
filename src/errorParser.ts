import * as fs from "fs";
import * as path from "path";
import { execSync } from "child_process";

export interface ErrorContext {
  errorType: string;
  errorMessage: string;
  fullTraceback: string;
  filePath: string;
  fileContents: string;
  errorLineNumber: number;
  errorLineCode: string;
  surroundingLines: { line: number; code: string }[];
  runCommand: string;
  language: string;
  runtimeVersion: string;
  workingDirectory: string;
  exitCode: number;
}

const LANG_MAP: Record<string, string> = {
  ".py": "python",
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".ts": "typescript",
  ".tsx": "typescript",
  ".rb": "ruby",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".cpp": "cpp",
  ".c": "c",
};

const RUNTIME_VERSION_CACHE = new Map<string, string>();

function detectLanguage(filePath: string): string {
  return LANG_MAP[path.extname(filePath).toLowerCase()] ?? "unknown";
}

function getRuntimeVersion(language: string): string {
  if (RUNTIME_VERSION_CACHE.has(language)) {
    return RUNTIME_VERSION_CACHE.get(language)!;
  }
  const cmds: Record<string, string> = {
    python: "python3 --version 2>&1 || python --version 2>&1",
    javascript: "node --version",
    typescript: "node --version",
    ruby: "ruby --version",
    go: "go version",
    rust: "rustc --version",
    java: "java -version 2>&1",
  };
  const cmd = cmds[language];
  let version = "unknown";
  if (cmd) {
    try {
      version = execSync(cmd, { encoding: "utf8", timeout: 2000 })
        .trim()
        .split("\n")[0];
    } catch {
      version = "unknown";
    }
  }
  RUNTIME_VERSION_CACHE.set(language, version);
  return version;
}

function getSurroundingLines(
  lines: string[],
  errorLine: number,
  radius = 4
): { line: number; code: string }[] {
  const start = Math.max(0, errorLine - radius - 1);
  const end = Math.min(lines.length - 1, errorLine + radius - 1);
  const result = [];
  for (let i = start; i <= end; i++) {
    result.push({ line: i + 1, code: lines[i] });
  }
  return result;
}

interface FileLineHit {
  filePath: string;
  line: number;
}

function findFileLine(output: string): FileLineHit | null {
  // Python: File "path/to/file.py", line N
  const py = [...output.matchAll(/File "([^"]+)", line (\d+)/g)];
  if (py.length > 0) {
    const last = py[py.length - 1];
    return { filePath: last[1], line: parseInt(last[2], 10) };
  }

  // Ruby: path/to/file.rb:N:in `method'
  const rb = [...output.matchAll(/([^\s:]+\.rb):(\d+):in/g)];
  if (rb.length > 0) {
    const last = rb[rb.length - 1];
    return { filePath: last[1], line: parseInt(last[2], 10) };
  }

  // Go: path/to/file.go:N:M or path/to/file.go:N
  const go = [...output.matchAll(/([^\s:]+\.go):(\d+)(?::\d+)?/g)];
  if (go.length > 0) {
    const last = go[go.length - 1];
    return { filePath: last[1], line: parseInt(last[2], 10) };
  }

  // JS/TS stack frame: at fn (path/to/file.js:N:M) or at path/to/file.ts:N:M
  const js = [
    ...output.matchAll(
      /(?:at\s+(?:.+?\s+\()?)([^\s()]+\.(?:m?js|c?js|tsx?)):(\d+):\d+/g
    ),
  ];
  if (js.length > 0) {
    const first = js[0];
    return { filePath: first[1], line: parseInt(first[2], 10) };
  }

  return null;
}

export function parseTerminalOutput(
  terminalOutput: string,
  runCommand: string,
  workingDirectory: string,
  exitCode: number
): ErrorContext | null {
  const hit = findFileLine(terminalOutput);
  if (!hit) return null;

  let filePath = hit.filePath;
  if (!path.isAbsolute(filePath)) {
    filePath = path.resolve(workingDirectory, filePath);
  }
  if (!fs.existsSync(filePath)) return null;

  const fileContents = fs.readFileSync(filePath, "utf8");
  const lines = fileContents.split("\n");
  const language = detectLanguage(filePath);

  const errMatch = terminalOutput.match(/^([\w.]*(?:Error|Exception)):\s*(.+)$/m);
  const errorType = errMatch?.[1] ?? "RuntimeError";
  const errorMessage =
    errMatch?.[2] ?? terminalOutput.trim().split("\n").pop() ?? "";

  const traceStart = terminalOutput.search(
    /Traceback|^\w+(?:Error|Exception):/m
  );
  const fullTraceback =
    traceStart >= 0
      ? terminalOutput.slice(traceStart).trim()
      : terminalOutput.trim();

  const errorLineNumber = hit.line;
  const errorLineCode =
    errorLineNumber > 0 && errorLineNumber <= lines.length
      ? lines[errorLineNumber - 1]
      : "";
  const surroundingLines = getSurroundingLines(lines, errorLineNumber);
  const runtimeVersion = getRuntimeVersion(language);

  return {
    errorType,
    errorMessage,
    fullTraceback,
    filePath,
    fileContents,
    errorLineNumber,
    errorLineCode,
    surroundingLines,
    runCommand,
    language,
    runtimeVersion,
    workingDirectory,
    exitCode,
  };
}

export function buildPrompt(ctx: ErrorContext): string {
  const surrounding = ctx.surroundingLines
    .map(
      (l) =>
        `  ${l.line === ctx.errorLineNumber ? ">>>" : "   "} ${l.line}: ${l.code}`
    )
    .join("\n");

  return `ERROR TYPE: ${ctx.errorType}
ERROR MESSAGE: ${ctx.errorMessage}

FULL TRACEBACK:
${ctx.fullTraceback}

FILE: ${ctx.filePath}
LANGUAGE: ${ctx.language} (${ctx.runtimeVersion})
ERROR LINE: ${ctx.errorLineNumber}
RUN COMMAND: ${ctx.runCommand}
WORKING DIR: ${ctx.workingDirectory}

SURROUNDING CODE (>>> = error line):
${surrounding}

FULL FILE CONTENTS:
${ctx.fileContents}`;
}
