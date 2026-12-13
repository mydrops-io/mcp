# Installing mydrops-mcp

These steps are for an AI agent installing the MyDrops MCP server for a user. MyDrops keeps the
links, files and notes a person saves. This server gives the agent 13 tools to search those drops,
read them in full, and save new ones.

There are two ways to connect. Pick one.

## Option 1: the hosted server (recommended, no key)

MyDrops hosts the server at `https://mydrops.io/mcp`. The user signs in with their MyDrops account
through OAuth when the client first connects; nothing is installed.

```json
{
  "mcpServers": {
    "mydrops": {
      "url": "https://mydrops.io/mcp"
    }
  }
}
```

If the client asks the user to authenticate, tell them to choose their MyDrops workspace on the
sign-in screen. They can disconnect the agent at any time in MyDrops > Settings > AI apps.

## Option 2: this package, run locally with an API key

Requirements: Node.js 20 or later.

1. Ask the user to make an API key in MyDrops > Settings > AI apps (https://mydrops.io/app?settings=agents).
   Keys start with `mdk_`. Never invent one, and never print it back.
2. Add the server to the client's MCP settings:

```json
{
  "mcpServers": {
    "mydrops": {
      "command": "npx",
      "args": ["-y", "mydrops-mcp"],
      "env": {
        "MYDROPS_API_KEY": "mdk_your_key_here"
      }
    }
  }
}
```

Replace `mdk_your_key_here` with the user's key. The key sits in this settings file, so keep the file
in the user's own folder, never in a project repository.

## Check that it works

Restart the client, then ask:

> List my MyDrops categories.

The agent should call `get_library` and answer with the workspace's categories. If it says the key
is missing or wrong, check `MYDROPS_API_KEY` (option 2), or sign in again (option 1).

More: https://github.com/mydrops-io/mcp#readme and https://mydrops.io/docs/agents
