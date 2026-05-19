import { parseTerminalOutput, buildPrompt } from "../src/errorParser";
import { parseFixOutput, normalizeDiff } from "../src/fixParser";
import { applyPatch } from "diff";
import * as fs from "fs";
import { execSync } from "child_process";

const FILE = "/tmp/autoheal-smoke/bug.py";

// Reset bug.py to broken state every run
fs.mkdirSync("/tmp/autoheal-smoke", { recursive: true });
fs.writeFileSync(
  FILE,
  `def avg(xs):
    total = sum(xs)
    count = len(xs)
    return total / count

print(avg([]))
`
);

let traceback = "";
try {
  execSync(`python3 ${FILE}`, { encoding: "utf8" });
} catch (e: any) {
  traceback = (e.stdout || "") + (e.stderr || "");
}

console.log("=== 1) CAPTURED TRACEBACK ===");
console.log(traceback);

const ctx = parseTerminalOutput(
  traceback,
  `python3 ${FILE}`,
  "/tmp/autoheal-smoke",
  1
);
if (!ctx) {
  console.log("PARSE FAILED");
  process.exit(1);
}

console.log("=== 2) PARSED ErrorContext ===");
console.log({
  errorType: ctx.errorType,
  errorMessage: ctx.errorMessage,
  filePath: ctx.filePath,
  errorLineNumber: ctx.errorLineNumber,
  errorLineCode: ctx.errorLineCode,
  language: ctx.language,
  runtimeVersion: ctx.runtimeVersion,
});

console.log("=== 3) PROMPT sent to Claude (first 600 chars) ===");
console.log(buildPrompt(ctx).slice(0, 600));
console.log("...");

// Simulated Claude Code response (no SDK call — that needs `claude login`)
const fakeClaudeResponse = [
  "--- a/bug.py",
  "+++ b/bug.py",
  "@@ -1,6 +1,6 @@",
  " def avg(xs):",
  "     total = sum(xs)",
  "     count = len(xs)",
  "-    return total / count",
  "+    return total / count if count else 0",
  " ",
  " print(avg([]))",
  "# fix: guard against empty list causing ZeroDivisionError",
].join("\n");

const fix = parseFixOutput(fakeClaudeResponse);
console.log("=== 4) PARSED FixResult ===");
console.log({
  unfixable: fix.unfixable,
  explanation: fix.explanation,
});
console.log("diff body:");
console.log(fix.diff);

const source = fs.readFileSync(FILE, "utf8");
const cleaned = normalizeDiff(fix.diff);
const patched = applyPatch(source, cleaned);
if (patched === false) {
  console.log("PATCH REJECTED");
  process.exit(1);
}
fs.writeFileSync(FILE, patched as string);

console.log("=== 5) FILE AFTER PATCH ===");
console.log(fs.readFileSync(FILE, "utf8"));

let rerunOut = "";
let rerunExit = 0;
try {
  rerunOut = execSync(`python3 ${FILE}`, { encoding: "utf8" });
} catch (e: any) {
  rerunOut = (e.stdout || "") + (e.stderr || "");
  rerunExit = e.status || 1;
}
console.log("=== 6) RERUN ===");
console.log(`exit=${rerunExit}`);
console.log(rerunOut);
