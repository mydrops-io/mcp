import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { changelogSection, keyShaped, packedFiles, packProblems, serverJsonProblems, tagProblems } from "../tools/release-lib.ts";

const CHANGELOG = ["# Changelog", "", "## Unreleased", "", "- next thing", "", "## 0.1.0 (06/12/2026)", "", "- First release.", "- init.", "", "## 0.0.9 (01/11/2026)", "", "- old"].join("\n");

describe("changelogSection", () => {
  it("returns a version's entries, without its heading, or null", () => {
    expect(changelogSection(CHANGELOG, "0.1.0")).toBe("- First release.\n- init.");
    expect(changelogSection(CHANGELOG, "0.2.0")).toBeNull();
  });
});

describe("tagProblems", () => {
  it("passes a tag that matches package.json and a dated changelog entry", () => {
    expect(tagProblems("v0.1.0", "0.1.0", CHANGELOG)).toEqual([]);
  });

  it("names each mismatch, and refuses an undated entry", () => {
    expect(tagProblems("v0.1.1", "0.1.0", CHANGELOG)).toEqual(["tag v0.1.1 does not match package.json version 0.1.0", "CHANGELOG.md has no entry for 0.1.1"]);
    expect(tagProblems("0.1.0", "0.1.0", CHANGELOG)).toEqual(['tag 0.1.0 must start with "v"']);
    expect(tagProblems("v0.1.0", "0.1.0", CHANGELOG.replace("(06/12/2026)", "(unreleased)"))).toEqual(["CHANGELOG.md's 0.1.0 entry has no release date (DD/MM/YYYY)"]);
  });
});

describe("serverJsonProblems", () => {
  const pkg = { version: "0.1.0", mcpName: "io.github.mydrops-io/mydrops" };
  const server = (version: string, pkgVersion: string, name = pkg.mcpName) => JSON.stringify({ name, version, packages: [{ version: pkgVersion }] });

  it("passes this repository's own server.json", () => {
    const real = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string; mcpName: string };
    expect(serverJsonProblems(readFileSync(new URL("../server.json", import.meta.url), "utf8"), real)).toEqual([]);
  });

  it("names a version or name that does not match package.json", () => {
    expect(serverJsonProblems(server("0.1.0", "0.1.0"), pkg)).toEqual([]);
    expect(serverJsonProblems(server("0.0.9", "0.1.1", "io.github.other/x"), pkg)).toEqual([
      "server.json version 0.0.9 does not match package.json version 0.1.0",
      "server.json package version 0.1.1 does not match package.json version 0.1.0",
      "server.json name io.github.other/x does not match package.json mcpName io.github.mydrops-io/mydrops",
    ]);
  });
});

describe("packProblems", () => {
  it("passes the build, the tool contract, the README and the license", () => {
    expect(packProblems(["package.json", "README.md", "LICENSE", "tools.contract.json", "dist/index.js", "dist/server.js"])).toEqual([]);
  });

  it("refuses a package without the tool contract, which the server lists its tools from", () => {
    expect(packProblems(["package.json", "README.md", "LICENSE", "dist/index.js"])).toContain("tools.contract.json is missing");
  });

  it("refuses sources, tests, env files and a package without the server", () => {
    const p = packProblems(["package.json", "README.md", "LICENSE", "src/index.ts", "test/x.test.ts", ".env"]);
    expect(p).toContain("dist/index.js is missing");
    for (const f of ["src/index.ts", "test/x.test.ts", ".env"]) expect(p).toContain(`${f} should not be published`);
  });
});

describe("keyShaped", () => {
  it("finds a string shaped like a MyDrops key, and not the placeholder", () => {
    const fake = "mdk_" + "Ab3".repeat(14) + "x";
    expect(keyShaped(`const k = "${fake}";`)).toEqual([fake]);
    expect(keyShaped("mdk_your_key_here")).toEqual([]);
  });
});

describe("packedFiles", () => {
  const entry = { name: "mydrops-mcp", version: "0.1.0", files: [{ path: "package.json" }, { path: "dist\\index.js" }] };

  it("reads npm 11's list and npm 12's object", () => {
    expect(packedFiles(JSON.stringify([entry]))).toEqual(["package.json", "dist/index.js"]);
    expect(packedFiles(JSON.stringify({ "mydrops-mcp": entry }))).toEqual(["package.json", "dist/index.js"]);
    expect(() => packedFiles("{}")).toThrow(/npm pack --json listed no package/);
  });
});
