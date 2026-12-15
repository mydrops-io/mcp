import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** U+2014, spelled out so this file passes its own check. */
const EM_DASH = String.fromCharCode(0x2014);
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP_DIRS = new Set(["node_modules", "dist", ".git", "coverage"]);
const SKIP_FILES = new Set(["package-lock.json"]);
const TEXT = /\.(md|ts|mjs|js|json|ya?ml)$|^(LICENSE|\.gitignore)$/;

/** Every text file this repository publishes on GitHub or npm. */
function textFiles(dir = ROOT): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name)) out.push(...textFiles(path));
    } else if (TEXT.test(name) && !SKIP_FILES.has(name)) {
      out.push(path);
    }
  }
  return out;
}

const files = textFiles().map((path) => ({ path: relative(ROOT, path).replace(/\\/g, "/"), text: readFileSync(path, "utf8") }));
const readme = readFileSync(join(ROOT, "README.md"), "utf8");

describe("house style and public surface", () => {
  it("finds the files it checks", () => {
    const paths = files.map((f) => f.path);
    for (const p of ["README.md", "CHANGELOG.md", "server.json", "src/server.ts", ".github/workflows/release.yml", "RELEASING.md", "tools/release.ts"]) expect(paths).toContain(p);
  });

  it("has no em dash in any file", () => {
    const offenders = files.filter((f) => f.text.includes(EM_DASH)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("names no environment variable but MYDROPS_API_KEY and MYDROPS_API_URL", () => {
    const names = new Set(files.flatMap((f) => f.text.match(/\bMYDROPS_[A-Z_]+\b/g) ?? []));
    expect([...names].sort()).toEqual(["MYDROPS_API_KEY", "MYDROPS_API_URL"]);
  });

  it("imports nothing from the private codebase", () => {
    const offenders = files.filter((f) => /@repo\//.test(f.text)).map((f) => f.path);
    expect(offenders).toEqual([]);
  });

  it("gives no contact address but mydrops@ridio.io", () => {
    const emails = new Set(files.flatMap((f) => f.text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []));
    const real = [...emails].filter((e) => !/@example\.(com|test)$/.test(e) && !/^noreply@/.test(e));
    expect(real.filter((e) => /\.(io|com|dev|net|org)$/.test(e))).toEqual(["mydrops@ridio.io"]);
  });
});

describe("README", () => {
  it("installs the hosted server before the stdio package", () => {
    const hosted = readme.indexOf("https://mydrops.io/mcp");
    const stdio = readme.indexOf("npx -y mydrops-mcp");
    expect(hosted).toBeGreaterThan(-1);
    expect(stdio).toBeGreaterThan(hosted);
  });

  it("carries a Cursor install link with the hosted URL only", () => {
    const link = readme.match(/cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?[^)\s"]+/)?.[0];
    expect(link).toBeDefined();
    const params = new URL(link!).searchParams;
    expect(params.get("name")).toBe("mydrops");
    expect(JSON.parse(Buffer.from(params.get("config")!, "base64").toString("utf8"))).toEqual({ url: "https://mydrops.io/mcp" });
  });

  it("uses VS Code's current mcpServers files, not the deprecated link or servers map", () => {
    expect(readme).not.toMatch(/vscode:mcp\/install/);
    expect(readme).toContain("~/.copilot/mcp-config.json");
    expect(readme).not.toMatch(/"servers"\s*:/);
  });

  it("names Windsurf as Devin Desktop, with no serverUrl or ~/.codeium", () => {
    expect(readme).toMatch(/Devin Desktop \(formerly Windsurf\)/);
    expect(readme).not.toMatch(/serverUrl|\.codeium/);
  });

  it("shows the sign-in commands for every agent", () => {
    for (const cmd of [
      "claude mcp add --scope user --transport http mydrops https://mydrops.io/mcp",
      "claude mcp login mydrops",
      "codex mcp add mydrops --url https://mydrops.io/mcp",
      "codex mcp login mydrops",
      "gemini mcp add -s user --transport http mydrops https://mydrops.io/mcp",
      "opencode mcp add mydrops --url https://mydrops.io/mcp --global",
      "opencode mcp auth mydrops",
      "devin mcp add -s user mydrops https://mydrops.io/mcp",
      "devin mcp login mydrops",
      "agy mcp add --type http mydrops https://mydrops.io/mcp",
      "https://claude.ai/plugins",
      "https://chatgpt.com/plugins",
    ]) {
      expect(readme, cmd).toContain(cmd);
    }
  });

  it("uses mdk_your_key_here as the only placeholder key", () => {
    const keys = new Set(readme.match(/mdk_\w+/g) ?? []);
    expect([...keys]).toEqual(["mdk_your_key_here"]);
  });

  it("never puts a key on a command line: commands read MYDROPS_API_KEY from the environment", () => {
    const commands = readme.split("\n").filter((l) => /^\s*(claude|codex|gemini|agy|opencode|devin|npx|npm) /.test(l));
    expect(commands.length).toBeGreaterThan(5);
    for (const line of commands) expect(line).not.toMatch(/mdk_/);
    expect(readme).toContain('--header "Authorization: Bearer ${MYDROPS_API_KEY}"');
    expect(readme).toContain('-H "Authorization: Bearer ${MYDROPS_API_KEY}"');
    expect(readme).toContain("--bearer-token-env-var MYDROPS_API_KEY");
    expect(readme).toContain('"Authorization": "Bearer ${env:MYDROPS_API_KEY}"');
    // The one place the placeholder is typed: a line in the shell profile.
    expect(readme).toContain("export MYDROPS_API_KEY=mdk_your_key_here");
  });

  it("uses the agreed wording", () => {
    expect(readme).toContain("**Search, read and save what you keep in MyDrops, from any MCP client**");
    // Agent access is live (06/12/2026).
    expect(readme).not.toContain("Not live yet");
    expect(readme).toContain("## What you can ask");
    expect(readme).not.toMatch(/docs\/images\//);
    expect(readme).toContain("MyDrops keeps the links, posts and files you save from Slack, Telegram, Discord, KakaoTalk, email and your phone, and finds them when you ask.");
    // One account's successful test does not establish availability on every plan.
    expect(readme).toContain("one ChatGPT Free account");
    expect(readme).not.toContain("it works on the Free plan, saves included");
    expect(readme).not.toContain("can only read");
    expect(readme).toContain("filed into a category and the project you name");
    expect(readme).not.toMatch(/the right category and project|any AI agent|licence/i);
    expect(readme).toMatch(/^## License$/m);
  });

  it("has no Grok block", () => {
    expect(readme).not.toMatch(/grok/i);
  });

  it("lists all twenty-one tools", () => {
    for (const tool of ["search", "ask", "get_context", "fetch", "list_drops", "digest", "related", "list_views", "get_profile", "get_library", "save", "upload_file", "update_drops", "delete_drops", "manage_projects", "manage_categories", "list_colors", "create_color", "edit_drop", "history", "restore_revision"]) {
      expect(readme, tool).toMatch(new RegExp(`^\\| \`${tool}\` \\|`, "m"));
    }
  });

  it("guides an agent through source checks and a single follow-up", () => {
    for (const field of ["read_status", "capture_quality", "shared_topic", "where"]) expect(readme).toContain("`" + field + "`");
    expect(readme).toMatch(/retry once|try once more/i);
    expect(readme).not.toContain("MyDrops runs no model");
  });

  it("never shows a key that looks real", () => {
    for (const f of files) expect(f.text, f.path).not.toMatch(/mdk_(?!your_key_here)[A-Za-z0-9]{20,}/);
  });
});
