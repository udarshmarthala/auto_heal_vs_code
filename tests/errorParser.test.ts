import { expect } from "chai";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { parseTerminalOutput, buildPrompt } from "../src/errorParser";

function tmpFile(name: string, contents: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "autoheal-"));
  const p = path.join(dir, name);
  fs.writeFileSync(p, contents);
  return p;
}

describe("parseTerminalOutput", () => {
  it("parses a Python traceback and returns the error line", () => {
    const filePath = tmpFile(
      "main.py",
      ["def avg(xs):", "    total = sum(xs)", "    count = len(xs)", "    return total / count", "", "print(avg([]))"].join(
        "\n"
      )
    );
    const output = [
      "Traceback (most recent call last):",
      `  File "${filePath}", line 6, in <module>`,
      "    print(avg([]))",
      `  File "${filePath}", line 4, in avg`,
      "    return total / count",
      "ZeroDivisionError: division by zero",
    ].join("\n");

    const ctx = parseTerminalOutput(output, "python3 main.py", path.dirname(filePath), 1);
    expect(ctx).to.not.be.null;
    expect(ctx!.language).to.equal("python");
    expect(ctx!.errorType).to.equal("ZeroDivisionError");
    expect(ctx!.errorLineNumber).to.equal(4);
    expect(ctx!.errorLineCode).to.equal("    return total / count");
    expect(ctx!.surroundingLines.length).to.be.greaterThan(0);
  });

  it("parses a Node.js TypeError stack frame", () => {
    const filePath = tmpFile(
      "app.js",
      ["function main() {", "  const u = undefined;", "  console.log(u.name);", "}", "main();"].join("\n")
    );
    const output = [
      "/tmp/foo:3",
      "  console.log(u.name);",
      "                ^",
      "",
      "TypeError: Cannot read properties of undefined (reading 'name')",
      `    at main (${filePath}:3:17)`,
      `    at Object.<anonymous> (${filePath}:5:1)`,
    ].join("\n");

    const ctx = parseTerminalOutput(output, "node app.js", path.dirname(filePath), 1);
    expect(ctx).to.not.be.null;
    expect(ctx!.language).to.equal("javascript");
    expect(ctx!.errorType).to.equal("TypeError");
    expect(ctx!.errorLineNumber).to.equal(3);
  });

  it("returns null when no file/line pattern is present", () => {
    const ctx = parseTerminalOutput("random junk output", "echo hi", "/tmp", 1);
    expect(ctx).to.be.null;
  });

  it("returns null when referenced file does not exist", () => {
    const output = `Traceback (most recent call last):\n  File "/no/such/file.py", line 1\nNameError: x`;
    const ctx = parseTerminalOutput(output, "python3 x.py", "/tmp", 1);
    expect(ctx).to.be.null;
  });

  it("buildPrompt includes traceback, file path, and error line marker", () => {
    const filePath = tmpFile("x.py", "a = 1\nb = a / 0\n");
    const output = [
      "Traceback (most recent call last):",
      `  File "${filePath}", line 2, in <module>`,
      "    b = a / 0",
      "ZeroDivisionError: division by zero",
    ].join("\n");
    const ctx = parseTerminalOutput(output, "python3 x.py", path.dirname(filePath), 1)!;
    const prompt = buildPrompt(ctx);
    expect(prompt).to.contain("ZeroDivisionError");
    expect(prompt).to.contain(filePath);
    expect(prompt).to.contain(">>> 2:");
  });
});
