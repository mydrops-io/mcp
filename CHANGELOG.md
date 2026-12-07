# Changelog

## 0.2.0 (07/12/2026)

- Thirteen tools, as the hosted server has: `list_colors` and `create_color` for row colors, `color` on `search`, `list_drops` and `update_drops` (null takes it off), and `list_views` for the person's saved views, each with the `list_drops` arguments that open it.
- `save` takes up to 20 drops at once in `items`, each with its own `idempotency_key`, and answers a result per item.
- Archive was removed from MyDrops. `include_archived` (`search`), `archived` (`list_drops`, `update_drops`) and `auto_archive` (`manage_categories`) are still accepted for one release but do nothing, and their descriptions say so. The next release removes them.
- Every tool's inputs are the hosted server's: the same fields, limits, defaults and descriptions. Two changes show to callers. `saved_after` and `saved_before` (`search`, `list_drops`) take a full ISO 8601 time with its offset, such as `2026-11-01T09:00:00Z`, as well as a date. An argument a tool does not take is now an `invalid_request` naming it, where 0.1.1 ignored it.
- `search` and `list_drops` send their default `limit` (and `list_drops` its `sort`), and `delete_drops` sends `restore: false`, so a call without them reads the same as on the hosted server.
- A test compares this package's `tools/list` with the hosted server's, field by field (`npm run fixture:hosted` refreshes the copy it compares with).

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
