import { expect } from "chai";
import { parseFixOutput, normalizeDiff } from "../src/fixParser";

describe("parseFixOutput", () => {
  it("parses a valid unified diff with fix comment", () => {
    const raw = [
      "--- a/main.py",
      "+++ b/main.py",
      "@@ -4,1 +4,1 @@",
      "-    return total / count",
      "+    return total / count if count else 0",
      "# fix: guard against empty list causing ZeroDivisionError",
    ].join("\n");

    const r = parseFixOutput(raw);
    expect(r.unfixable).to.equal(false);
    expect(r.explanation).to.contain("ZeroDivisionError");
    expect(r.diff).to.contain("--- a/main.py");
    expect(r.diff).to.not.contain("# fix:");
  });

  it("detects unfixable signal", () => {
    const raw = "# unfixable: numpy is not installed";
    const r = parseFixOutput(raw);
    expect(r.unfixable).to.equal(true);
    expect(r.unfixableReason).to.equal("numpy is not installed");
    expect(r.diff).to.equal("");
  });

  it("flags missing-diff response as unfixable", () => {
    const raw = "I would fix the bug by adding a check.";
    const r = parseFixOutput(raw);
    expect(r.unfixable).to.equal(true);
    expect(r.unfixableReason).to.contain("did not return a valid");
  });

  it("uses default explanation when no fix: line present", () => {
    const raw = ["--- a/x.py", "+++ b/x.py", "@@ -1,1 +1,1 @@", "-a", "+b"].join("\n");
    const r = parseFixOutput(raw);
    expect(r.unfixable).to.equal(false);
    expect(r.explanation).to.equal("no explanation provided");
  });
});

describe("normalizeDiff", () => {
  it("strips trailing # fix: line", () => {
    const raw =
      "--- a/x\n+++ b/x\n@@ -1,1 +1,1 @@\n-a\n+b\n# fix: rationale\n";
    const out = normalizeDiff(raw);
    expect(out).to.not.contain("# fix:");
    expect(out).to.contain("-a");
    expect(out).to.contain("+b");
    expect(out.endsWith("\n")).to.equal(true);
  });

  it("strips # unfixable: line", () => {
    const raw = "# unfixable: foo";
    const out = normalizeDiff(raw);
    expect(out.trim()).to.equal("");
  });
});
