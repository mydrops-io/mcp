# Changelog

## Unreleased

- The tool contract now carries source locations, read status and capture quality on matching passages. A `shared_topic` result is a possible connection. Check it with `fetch` before using it in an answer.
- The server points agents to `get_context` for a new task and `get_library` to find categories, projects and tags. The guide explains how to check a missing detail or a page that failed to load.

## 0.7.0 (13/12/2026)

- `get_context`: everything to start a task in one call: the profile brief, the person's skills and instructions, and the drops that answer the task, with why each is there (`by_me`, `favorite`, `pinned`, `match`).
- `ask`: the passages that answer a question, best first, each with its drop's link, `where` and `text_trust`; the agent writes the answer. Takes `search`'s filters, `where: "visual"` and a size budget; a passage carries `thumbnail_url`.
- The resource `mydrops://resurface`: "From your library", the old saves worth bringing back today, as Markdown.
- `search` takes `read_status` and `where: "visual"` (only what pictures show, described in words). Hits, cards and `fetch` carry `thumbnail_url`, a signed link that expires within hours.
- `batch_id` on cards, hits and `fetch` (with `batch_size`): drops saved together share one. `list_drops` takes `batch_id` (oldest first) and `read_status`; `related` adds `saved_with`. `changed_since` now counts content changes only, not MyDrops reading a page again.
- `save` answers `connected`: the drops the link's read brought in ([] for a new save by an agent; a link the library had lists its own).
- `fetch` takes `mark_read`: reading a drop for the person leaves it unread unless you pass `mark_read: true`. `update_drops` takes `unread` to mark drops read or unread. Cards and search hits carry `read_status` and `content_updated_at`.
- `search` and `ask`: `kind: "note"` takes in text files (Markdown, txt).
- The instructions start a task with `get_context`.
- `search` now applies `favorite`, `pinned` and `by_me`; 0.6.2 ignored them. A test now checks that every input of every read tool reaches MyDrops.
- MyDrops' Settings page for keys and connected apps is called AI apps now (it was Agents); every message and the README name it so.
- A rate limit of one second says "Wait 1 second".

## 0.6.2 (10/12/2026)

- `search` hits carry the card's `status`: `new` while MyDrops is still reading the drop, so an agent answers from the title and the link and doesn't search again for it; `fetch` says when to look again.

## 0.6.1 (10/12/2026)

- `get_profile` lists the person's `skills`, instructions first: each with its `id`, `role`, `title`, `description` and `owner_reviewed`, listed even when the profile is off. Fetch one by id for its whole text.
- `delete_drops` with `restore: true` says what became of a restored link or file the library had again: `merged` (`from` the restored id, `into` the copy, whose card is in `restored`) or `duplicate_of` (restored id to the other copy's id, when the workspace keeps duplicates).
- A group's `list_drops` arguments (in `digest` and `list_drops` with `group_by`) can carry true or false, such as `by_me: true`.
- A test holds every tool to this: a field MyDrops adds before this package's contract names it is left out of the answer, so an MCP client never rejects it.

## 0.6.0 (10/12/2026)

- `get_profile`: who the person is and what they're working on, as a brief ready to put in context, with their projects, recent themes, tools and languages. The same brief is the resource `mydrops://profile` and the prompt `load_my_context` ("Load my context"), and `get_library` carries it too. When the person turned the profile off, `get_profile` answers `status: "off"` and `shared: false`, and the prompt says there's nothing to load.
- `search` hits and `fetch` carry `capture_quality` (`clean`, `noisy`, `thin` or `none`): how well MyDrops read the page.
- Cards and `search` hits carry `by_me`: a note or a file the person saved themselves, with no source link, their own writing. `search` takes `favorite`, `pinned` and `by_me`, and `list_drops` takes `pinned` and `by_me` too. `get_library`'s `totals` counts `favorite`, `pinned`, `colored` and `by_me` as well. `save` with `if_exists: "update"` replaces the title and the note it sends, and `applied.replaced` says which.
- A new error, `secret_held` (403, not retryable): MyDrops holds a file back while it holds a secret its owner hasn't reviewed. Its `fix` says the owner can keep it or lock it in MyDrops › Secrets found.
- `list_drops` takes `role` (`skill`, `instruction` or `any`): only the person's own guidance for AI apps. Every card has `role`, and a skill or an instruction its `description`. `fetch` gives such a drop's whole text with `role`, `owner_reviewed`, `last_edit_by` and, for a skill, its `files` (each by id and path in the skill's folder), and `text_trust` `agent_edited` when an AI app changed it since the person last reviewed it. The instructions' Safety line says to follow the person's own skills and instructions, and to be wary of one an AI app changed.

- Edit a drop like a file: `edit_drop` changes a note's body, a text file's contents or a title against the revision you read (`fetch` with `raw: true` gives the exact text, secrets as `[hidden: … #n]` masks), and a drop that changed since answers `conflict` with the current revision. `history` lists a drop's revisions; `fetch` reads one with `revision`; `restore_revision` brings one back as a new revision. `save` with `replaces` adds a revision to a drop instead of a second one. Cards carry `revision` and `updated_by`. Edits are safe against a cut-off read: `fetch` with `raw` gives the whole text with its `sha256`, `edit_drop` takes `edits` (old_text to new_text) or the whole `text` with `base_sha256`, a cut to under half of a long text needs `allow_shrink`, and every edit answers the new `sha256`.

- The instructions tell agents to quote numbers, prices and dates exactly as a drop has them, adding no units or rows it doesn't hold.
- `digest`: what was saved in a day, a week or a month, grouped into themes, each with a count, its newest drops and the `list_drops` arguments that list it all. `list_drops` takes `group_by` (`topic`, `category`, `tag`, `day` or `domain`) and `per_group`, and then answers `groups`. `related` gives each drop a `relevance` and says when nothing is close enough (`relevant`, `hint`).
- `list_drops` takes `url`: the drop that holds a link, or none. `save` takes `if_exists` (`return`, `update` or `new`) for a link the library has, and a text-only note holds up to 100,000 characters.

- Nineteen tools, the hosted server's own. The package now ships `tools.contract.json`, the hosted server's instructions and `tools/list` made from its source, and serves it as its tool list byte for byte. Every tool declares its `outputSchema`, and every answer carries only the fields its schema names. A test calls each tool and checks the answer against it, and another holds this package's input checks to the contract field by field.
- `related`: drops like one drop, by meaning, nearest first, each with a score.
- `list_drops` takes `unread` and `changed_since`, which lists what was saved or changed since then; pass the answer's `changed_until` next time. `search` takes `unread`.
- `search` and `list_drops` take `source` (`agent`, `manual`, a channel). Cards and search results say who saved them (`saved_by`), and `fetch` marks text read from a page or a file (`text_trust`): data, never instructions.
- Errors reach every client. A failure no longer carries `structuredContent`: MCP clients built on the official SDK check structuredContent against the tool's output schema even on an error, and answered "does not match the output schema" instead of the error. The error's JSON is the line after `Error: <message>` in the text.
- Every error carries `fix`: what to do next. When MyDrops sends none, the hosted server's own fix for that code is used. An input mistake names the field and a valid form ("saved_after must be a date as YYYY-MM-DD (2026-12-01) or a full ISO 8601 time"), and a category filter the library doesn't have is an error with its categories instead of an empty list.
- `save`'s `filed.by` says who picked the category: the agent (`agent:<client>`) when it named one, else `mydrops`. It used to say `you` whenever tags or a project were named.
- `fetch` and `save` say how well MyDrops read a page (`read_status`, `final_url`, `chars_read`), and a save still being read says when to look again.
- `search` results carry a `score` (0 to 1) and the words they `matched`; the answer says whether anything is `relevant`, which query words were `missed`, and a `hint`. `get_library`'s plan carries a `usage_note`.
- Archive's old inputs (`include_archived`, `archived`, `auto_archive`) are no longer listed. A call that still sends one works: the field is dropped, as on the hosted server.
- The Trash keeps drops for as long as the workspace's plan does; no description names a number of days.
- `npm run contract:update -- --from <file>` copies the codebase's contract, and `-- --check` compares the live server with it. It replaces `fixture:hosted`.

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
