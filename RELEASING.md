# Releasing `mydrops-mcp`

No npm token is stored anywhere. Once trusted publishing is set up on npmjs.com, pushing a tag is the whole release and nothing is published from a laptop. Agents and scripts never publish: the owner does.

A release goes to two places: npm (`mydrops-mcp`) and the MCP Registry (`io.github.mydrops-io/mydrops`). The release workflow publishes to the Registry through GitHub's OIDC sign-in, after npm serves the new version.

## Every release

1. Refresh the copy of the hosted server's tools: with `MYDROPS_API_KEY` set in your environment to an API key or a MyDrops sign-in token (never typed into the command), run `npm run fixture:hosted`, then `npm test`. If the hosted tools changed, `test/hosted-parity.test.ts` names each field that differs: change `src/inputs.ts` and `src/server.ts` to match, word for word, before going on. Commit the refreshed `test/fixtures/hosted-tools.json` with the release. Without a key, take the copy from the hosted server's code instead: list the tools of the MyDrops codebase's MCP module (its `createMcpServer`) with an in-memory MCP client and save them in the same shape. 0.2.0's copy was made that way, from the codebase's `main`, and then checked live: `npm run fixture:hosted` against `https://mydrops.io/mcp` (07/12/2026, signed in to a test account with the CLI's own sign-in instead of an API key) saved a byte-identical file, and the parity test found no differences.
   In `CHANGELOG.md`, add and date the entry: `## 0.2.0 (DD/MM/YYYY)`. Set the same version in `package.json`, `package-lock.json` (its first two `"version"` fields), `src/version.ts` and `server.json` (both `version` fields). A test fails if they differ. Commit and push. CI must be green.
2. Check it from a clean copy of `main`, since a working folder may hold changes that are not committed. Clone into your temp folder, never next to the other repositories:

   ```bash
   cd "$(node -p "require('os').tmpdir()")"
   git clone https://github.com/mydrops-io/mcp mydrops-mcp-release && cd mydrops-mcp-release
   npm ci
   npm run release:check -- --gate <codebase>/scripts/scan-public-repos.mjs
   ```

   `<codebase>` is your copy of the private MyDrops codebase. The leak gate lives only there, so CI can't run it: this step is the only place it runs before a release. It is the same as running `node <codebase>/scripts/scan-public-repos.mjs .` in the repository folder. `release:check` runs the leak gate, the whole suite and the build, then checks the version, the changelog entry, `server.json` and the files the package would publish. Go on only when it ends with "is ready".
3. Tag and push:

   ```bash
   git tag -a v0.2.0 -m "mydrops-mcp 0.2.0" && git push origin v0.2.0
   ```

   The release workflow runs the tests and checks again, publishes to npm with provenance, publishes to the MCP Registry, and creates the GitHub release from the changelog entry. A version already on npm is not published again, and a version already in the Registry is skipped, so a re-run finishes whatever is missing.
4. Check: `npm view mydrops-mcp version`, `npx -y --prefer-online mydrops-mcp@0.2.0` starts (npx caches, and `--prefer-online` avoids a stale "no matching version"), and the Registry lists the version at `https://registry.modelcontextprotocol.io/v0/servers?search=io.github.mydrops-io/mydrops`.
5. Delete the clone: `cd .. && rm -rf mydrops-mcp-release`.

## Not the same yet

The hosted server declares an `outputSchema` for every tool; this package declares none, and `test/hosted-parity.test.ts` exempts that one field by name. Whether to add them is still open: with them, the SDK checks every answer the REST API gives against its schema.

## Until trusted publishing is set up

The workflow cannot publish to npm yet, so the owner publishes by hand from the clone of step 2, before step 3:

```bash
npm publish --access public --auth-type=web
```

npm opens a browser page to approve with the owner's passkey. It builds first (`prepublishOnly`), so `dist/` is always in the package. Never add `--ignore-scripts`: 0.1.0 went out that way with no `dist/`. To see what it will publish, run `npm pack --dry-run` first: `dist/index.js` must be in the list. The tag of step 3 then skips npm (the version is there) and still publishes to the MCP Registry.

To set up trusted publishing, once: on npmjs.com open the `mydrops-mcp` package, Settings, Trusted publishing, and add GitHub Actions with organization `mydrops-io`, repository `mcp`, workflow `release.yml`. From then on, skip the manual publish.
