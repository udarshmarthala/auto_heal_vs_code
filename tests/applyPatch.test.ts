import { expect } from "chai";
import { applyPatch } from "diff";
import { normalizeDiff } from "../src/fixParser";

describe("diff.applyPatch via normalizeDiff", () => {
  it("applies a single-line edit to a small file", () => {
    const source =
      "def avg(xs):\n    total = sum(xs)\n    count = len(xs)\n    return total / count\n";
    const patch = [
      "--- a/main.py",
      "+++ b/main.py",
      "@@ -4,1 +4,1 @@",
      "-    return total / count",
      "+    return total / count if count else 0",
      "# fix: guard divide by zero",
    ].join("\n");

    const cleaned = normalizeDiff(patch);
    const result = applyPatch(source, cleaned);
    expect(result).to.be.a("string");
    expect(result as string).to.contain("if count else 0");
  });

  it("returns false on context mismatch", () => {
    const source = "line one\nline two\n";
    const patch = [
      "--- a/x",
      "+++ b/x",
      "@@ -1,1 +1,1 @@",
      "-totally different",
      "+replacement",
    ].join("\n");
    const cleaned = normalizeDiff(patch);
    const result = applyPatch(source, cleaned);
    expect(result).to.equal(false);
  });
});
