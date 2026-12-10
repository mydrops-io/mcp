# Releasing `mydrops-mcp`

No npm token is stored anywhere. Once trusted publishing is set up on npmjs.com, pushing a tag is the whole release and nothing is published from a laptop. Agents and scripts never publish: the owner does.

A release goes to two places: npm (`mydrops-mcp`) and the MCP Registry (`io.github.mydrops-io/mydrops`). The release workflow publishes to the Registry through GitHub's OIDC sign-in, after npm serves the new version.

## Every release

1. Take the tool contract of the commit that is live on https://mydrops.io: in the MyDrops codebase at that commit, run its `agent-contract:update` script (its test fails while the file is stale; this rewrites it), then here `npm run contract:update -- --from <the codebase's tools.contract.json>`, then `npm test`. If the hosted tools changed, `test/hosted-parity.test.ts` names each tool and field that differs: change `src/inputs.ts` (the input checks) and `src/tools.ts` (the call to the REST API) to match before going on. Titles, descriptions, hints, output schemas and the instructions come from the file itself. With `MYDROPS_API_KEY` set in your environment (never typed into the command), `npm run contract:update -- --check` then confirms the live server lists exactly the contract's tools. Commit the refreshed `tools.contract.json` with the release.
   In `CHANGELOG.md`, add and date the entry: `## 0.3.0 (DD/MM/YYYY)`. Set the same version in `package.json`, `package-lock.json` (its first two `"version"` fields), `src/version.ts` and `server.json` (both `version` fields). A test fails if they differ. Commit and push. CI must be green.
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
   git tag -a v0.3.0 -m "mydrops-mcp 0.3.0" && git push origin v0.3.0
   ```

   The release workflow runs the tests and checks again, publishes to npm with provenance, publishes to the MCP Registry, and creates the GitHub release from the changelog entry. A version already on npm is not published again, and a version already in the Registry is skipped, so a re-run finishes whatever is missing.
4. Check: `npm view mydrops-mcp version`, `npx -y --prefer-online mydrops-mcp@0.3.0` starts (npx caches, and `--prefer-online` avoids a stale "no matching version"), and the Registry lists the version at `https://registry.modelcontextprotocol.io/v0/servers?search=io.github.mydrops-io/mydrops`.
5. Delete the clone: `cd .. && rm -rf mydrops-mcp-release`.

## Until trusted publishing is set up

The workflow cannot publish to npm yet, so the owner publishes by hand from the clone of step 2, before step 3:

```bash
npm publish --access public --auth-type=web
```

npm opens a browser page to approve with the owner's passkey. It builds first (`prepublishOnly`), so `dist/` is always in the package. Never add `--ignore-scripts`: 0.1.0 went out that way with no `dist/`. To see what it will publish, run `npm pack --dry-run` first: `dist/index.js` must be in the list. The tag of step 3 then skips npm (the version is there) and still publishes to the MCP Registry.

To set up trusted publishing, once: on npmjs.com open the `mydrops-mcp` package, Settings, Trusted publishing, and add GitHub Actions with organization `mydrops-io`, repository `mcp`, workflow `release.yml`. From then on, skip the manual publish.
