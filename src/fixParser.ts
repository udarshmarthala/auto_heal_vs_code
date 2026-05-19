export interface FixResult {
  diff: string;
  explanation: string;
  unfixable: boolean;
  unfixableReason?: string;
}

/**
 * Parse the raw text returned by Claude Code into a structured FixResult.
 * Pure function — no I/O, no vscode dependency, safe to unit test.
 */
export function parseFixOutput(raw: string): FixResult {
  const unfixableMatch = raw.match(/^#\s*unfixable:\s*(.+)$/im);
  if (unfixableMatch) {
    return {
      diff: "",
      explanation: "",
      unfixable: true,
      unfixableReason: unfixableMatch[1].trim(),
    };
  }

  const fixLineMatch = raw.match(/^#\s*fix:\s*(.+)$/im);
  const explanation = fixLineMatch?.[1].trim() ?? "no explanation provided";

  const diff = raw.replace(/^#\s*fix:.*$/im, "").trim();

  if (!/^---\s/m.test(diff) && !/^@@\s/m.test(diff)) {
    return {
      diff: "",
      explanation: raw,
      unfixable: true,
      unfixableReason: "Claude did not return a valid unified diff",
    };
  }

  return { diff, explanation, unfixable: false };
}

/**
 * Strip the trailing `# fix:` / `# unfixable:` rationale line and normalize
 * trailing whitespace so `diff.applyPatch` accepts the input.
 */
export function normalizeDiff(raw: string): string {
  return raw
    .split("\n")
    .filter((l) => !/^#\s*(fix|unfixable):/i.test(l))
    .join("\n")
    .replace(/\s+$/, "\n");
}
