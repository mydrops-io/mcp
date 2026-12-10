import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SERVER_NAME, USER_AGENT, VERSION } from "../src/version.js";
import { packedFiles, packProblems } from "../tools/release-lib.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const pkg = JSON.parse(read("package.json")) as {
  name: string;
  version: string;
  type: string;
  bin: Record<string, string>;
  files: string[];
  mcpName: string;
  license: string;
  engines: { node: string };
  repository: { url: string };
  dependencies: Record<string, string>;
  scripts: Record<string, string>;
};
const server = JSON.parse(read("server.json")) as {
  $schema: string;
  name: string;
  description: string;
  version: string;
  repository: { url: string; source: string };
  remotes: Array<{ type: string; url: string; headers: Array<{ name: string; description: string; isRequired: boolean; isSecret: boolean }> }>;
  packages: Array<{
    registryType: string;
    identifier: string;
    version: string;
    transport: { type: string };
    environmentVariables: Array<{ name: string; isRequired: boolean; isSecret: boolean }>;
  }>;
};
const workflow = read(".github/workflows/release.yml");

describe("version", () => {
  it("is the same in version.ts, package.json and server.json", () => {
    expect(VERSION).toBe(pkg.version);
    expect(server.version).toBe(pkg.version);
    expect(server.packages.map((p) => p.version)).toEqual([pkg.version]);
  });

  it("names the client in the User-Agent", () => {
    expect(SERVER_NAME).toBe(pkg.name);
    expect(USER_AGENT).toBe(`mydrops-mcp/${pkg.version} (+https://github.com/mydrops-io/mcp)`);
  });

  it("has a changelog entry", () => {
    expect(read("CHANGELOG.md")).toMatch(new RegExp(`^## ${pkg.version.replace(/\./g, "\\.")} \\(\\d{2}/\\d{2}/\\d{4}\\)$`, "m"));
  });
});

describe("npm package", () => {
  it("installs the mydrops-mcp command from dist", () => {
    expect(pkg.name).toBe("mydrops-mcp");
    expect(pkg.type).toBe("module");
    expect(pkg.bin).toEqual({ "mydrops-mcp": "dist/index.js" });
    expect(pkg.files).toEqual(["dist", "tools.contract.json"]);
    expect(read("src/index.ts").startsWith("#!/usr/bin/env node\n")).toBe(true);
  });

  it("depends on the MCP SDK and zod only", () => {
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["@modelcontextprotocol/sdk", "zod"]);
  });

  it("is MIT, for Node 20 and later, from github.com/mydrops-io/mcp", () => {
    expect(pkg.license).toBe("MIT");
    expect(read("LICENSE")).toMatch(/Copyright \(c\) 2026 RIDIO LIMITED/);
    expect(pkg.engines.node).toBe(">=20");
    expect(pkg.repository.url).toBe("git+https://github.com/mydrops-io/mcp.git");
  });
});

describe("MCP Registry entry", () => {
  it("has mcpName equal to server.json's name, under the repository owner's namespace", () => {
    expect(server.name).toBe("io.github.mydrops-io/mydrops");
    expect(pkg.mcpName).toBe(server.name);
    expect(server.repository).toEqual({ url: "https://github.com/mydrops-io/mcp", source: "github" });
    expect(server.name.startsWith(`io.github.${server.repository.url.split("/")[3]}/`)).toBe(true);
  });

  it("uses the 2025-12-11 schema and keeps the description within the Registry's 100 characters", () => {
    expect(server.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    expect(server.description.length).toBeLessThanOrEqual(100);
  });

  it("lists the hosted server with an optional key header beside the OAuth sign-in", () => {
    expect(server.remotes).toHaveLength(1);
    expect(server.remotes[0]).toMatchObject({ type: "streamable-http", url: "https://mydrops.io/mcp" });
    expect(server.remotes[0]!.headers).toEqual([
      {
        name: "Authorization",
        description: "Bearer <MYDROPS_API_KEY>, optional: clients that support OAuth sign in instead",
        isRequired: false,
        isSecret: true,
      },
    ]);
  });

  it("lists this npm package over stdio with MYDROPS_API_KEY as a required secret", () => {
    expect(server.packages).toHaveLength(1);
    expect(server.packages[0]).toMatchObject({ registryType: "npm", identifier: pkg.name, transport: { type: "stdio" } });
    expect(server.packages[0]!.environmentVariables).toEqual([expect.objectContaining({ name: "MYDROPS_API_KEY", isRequired: true, isSecret: true })]);
  });

  it("has a glama.json naming the maintainer", () => {
    expect(JSON.parse(read("glama.json"))).toMatchObject({ maintainers: ["RidioDevelopment"] });
  });
});

describe("release workflow", () => {
  const step = (name: string): string => {
    const start = workflow.indexOf(`- name: ${name}\n`);
    expect(start, name).toBeGreaterThan(-1);
    const next = workflow.indexOf("\n      - ", start + 1);
    return workflow.slice(start, next === -1 ? undefined : next);
  };
  const condition = (name: string) => step(name).split("\n").find((l) => l.trim().startsWith("if:")) ?? "";
  const stepNames = [...workflow.matchAll(/^ {6}- name: (.+)$/gm)].map((m) => m[1]!.trim());

  it("runs on a v* tag only, never on a push to main", () => {
    expect(workflow).toMatch(/on:\n {2}push:\n {4}tags: \["v\*"\]\n/);
    expect(workflow).not.toMatch(/branches:/);
    expect(existsSync(new URL("../.github/workflows/publish.yml", import.meta.url))).toBe(false);
  });

  it("publishes to npm through trusted publishing, with provenance and no stored token", () => {
    expect(workflow).toMatch(/id-token: write/);
    expect(workflow).not.toMatch(/NPM_TOKEN|NODE_AUTH_TOKEN/);
    expect(step("Publish to npm")).toMatch(/npm publish --provenance --access public/);
    expect(workflow).toMatch(/npm install -g npm@latest/);
    expect(condition("Publish to npm")).toMatch(/steps\.published\.outputs\.exists != 'true'/);
  });

  it("checks the tag, server.json and the package before publishing", () => {
    expect(step("Check the release")).toMatch(/node tools\/release\.ts --ci --tag "\$GITHUB_REF_NAME" --notes release-notes\.md/);
    for (const cmd of ["npm ci", "npm run typecheck", "npm test", "npm run build"]) expect(workflow).toContain(cmd);
    expect(stepNames.indexOf("Check the release")).toBeLessThan(stepNames.indexOf("Publish to npm"));
  });

  it("publishes to the MCP Registry through GitHub OIDC after npm, only when the Registry lacks this version", () => {
    expect(step("Authenticate to MCP Registry")).toMatch(/mcp-publisher login github-oidc/);
    for (const n of ["Wait for npm to serve this version", "Install mcp-publisher", "Authenticate to MCP Registry", "Publish to MCP Registry"]) {
      expect(condition(n), n).toMatch(/steps\.registry\.outputs\.publish == 'true'/);
    }
    expect(step("Check the MCP Registry")).toMatch(/require\('\.\/server\.json'\)\.version/);
    expect(step("Check the MCP Registry")).toMatch(/io\.github\.\$\{\{ github\.repository_owner \}\}\//);
    const at = (n: string) => stepNames.indexOf(n);
    expect(at("Publish to npm")).toBeLessThan(at("Wait for npm to serve this version"));
    expect(at("Wait for npm to serve this version")).toBeLessThan(at("Publish to MCP Registry"));
  });

  it("creates the GitHub release from the changelog entry", () => {
    expect(step("Create the GitHub release")).toMatch(/gh release create "\$GITHUB_REF_NAME" --title "\$GITHUB_REF_NAME" --notes-file release-notes\.md/);
  });

  it("runs CI on Node 20, 22 and 24", () => {
    const ci = read(".github/workflows/ci.yml");
    expect(ci).toMatch(/node: \[20, 22, 24\]/);
    for (const cmd of ["npm ci", "npm run typecheck", "npm run build", "npm test"]) expect(ci).toContain(cmd);
  });
});

describe("the package that npm gets", () => {
  // 0.1.0 went to npm with no dist/ (published with --ignore-scripts, so the build never ran).
  it("builds on install as well as before publishing, so a publish with --ignore-scripts still carries dist", () => {
    expect(pkg.scripts.prepare).toBe("npm run build");
    expect(pkg.scripts.prepublishOnly).toBe("npm run build");
  });

  it("packs dist/index.js and the files it needs, and nothing else", () => {
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    const json = execFileSync(npm, ["pack", "--dry-run", "--json", "--ignore-scripts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    const files = packedFiles(json);
    expect(packProblems(files)).toEqual([]);
    expect(files).toContain("dist/index.js");
    expect(files).toContain("tools.contract.json");
    // npm pack takes several seconds on a busy machine.
  }, 30_000);
});

describe("RELEASING.md", () => {
  const releasing = read("RELEASING.md");

  it("runs the leak gate locally before tagging, since CI can't", () => {
    expect(releasing).toContain("npm run release:check -- --gate <codebase>/scripts/scan-public-repos.mjs");
    expect(releasing).toMatch(/node <codebase>\/scripts\/scan-public-repos\.mjs \./);
    expect(pkg.scripts["release:check"]).toBe("node tools/release.ts");
  });

  it("says how the owner publishes until trusted publishing is set up, and how to set it up", () => {
    expect(releasing).toContain("npm publish --access public --auth-type=web");
    expect(releasing).not.toMatch(/npm publish[^\n]*--ignore-scripts/);
    expect(releasing).toMatch(/repository `mcp`, workflow `release\.yml`/);
    expect(releasing).toMatch(/tag -a v\d/);
  });
});
