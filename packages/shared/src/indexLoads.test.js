import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// Vitest hides a clash between two files that export the same name through `export *`; plain Node
// (the real server) refuses to start. This loads the package the way the server does.
describe("the shared package loads in plain Node", () => {
  it("has no conflicting exports", () => {
    const out = execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import * as s from ${JSON.stringify(new URL("./index.js", import.meta.url).href)}; console.log(Object.keys(s).length)`,
      ],
      { encoding: "utf8" },
    );
    expect(Number(out.trim())).toBeGreaterThan(100);
  });
});
