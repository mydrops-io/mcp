/** The package name, also the MCP server name. */
export const SERVER_NAME = "mydrops-mcp";

/** Kept equal to package.json's version by test/package.test.ts. */
export const VERSION = "0.3.0";

/** Sent on every request, so MyDrops can tell this client from others. */
export const USER_AGENT = `${SERVER_NAME}/${VERSION} (+https://github.com/mydrops-io/mcp)`;
