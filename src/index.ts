#!/usr/bin/env node

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { contextFromEnv } from "./context.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  // Without MYDROPS_API_KEY the server still starts: every tool then answers
  // unauthorized with how to get a key, and nothing is sent to MyDrops.
  const server = createServer(contextFromEnv());
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error("mydrops-mcp could not start:", error);
  process.exit(1);
});
