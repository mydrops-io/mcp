# Changelog

## 0.1.1 (06/12/2026)

- The package now carries the server. 0.1.0 was published without `dist/`, so `npx -y mydrops-mcp` could not start it; use 0.1.1.
- The build runs on install (`prepare`) as well as before publishing, and a test fails when the packed tarball lacks `dist/index.js`.
- Every tool carries its title in `annotations.title` too, and `save` and `upload_file` link the MyDrops API docs, as the hosted server does.

## 0.1.0 (06/12/2026)

First release, for the MyDrops agent release.

- A stdio MCP server with the same ten tools as the hosted server at `https://mydrops.io/mcp`: `search`, `fetch`, `list_drops`, `get_library`, `save`, `upload_file`, `update_drops`, `delete_drops`, `manage_projects` and `manage_categories`.
- Each tool calls the MyDrops REST API (`https://mydrops.io/api/v1`, or `MYDROPS_API_URL`) with `MYDROPS_API_KEY`.
- Results carry their JSON in `structuredContent` and as text. Failures carry `code`, `message`, `retryable`, and `fix` or `limit` when MyDrops sends them.
- An input that does not fit a tool's schema answers `invalid_request` in the same shape, with a `fix` that names the field and the form it takes. Nothing is sent to MyDrops.
- Every write sends an `Idempotency-Key`; `save` takes your own `idempotency_key` so a retry never saves twice.
- With no `MYDROPS_API_KEY` the server still starts, and every tool answers `unauthorized` with how to get a key. It never calls the API without one.
