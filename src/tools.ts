import { apiRequest, invalidRequest, missingKeyError, segment, type ToolError } from "./client.js";
import type { ApiContext } from "./context.js";

/**
 * The tools over the REST API, one function each. Every function answers
 * an Outcome; server.ts turns it into the MCP result. Shapes follow the
 * contract: where REST answers a list as { data }, the tool renames it.
 */

type Json = Record<string, unknown>;
export type Outcome = { ok: true; value: Json } | { ok: false; error: ToolError };

const ok = (value: Json): Outcome => ({ ok: true, value });
const fail = (error: ToolError): Outcome => ({ ok: false, error });

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The fields that are set, so an unset input is never sent as null. */
function defined<T extends Json>(fields: T): Partial<T> {
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function asObject(data: unknown): Json {
  return isObject(data) ? data : {};
}

/** A list answer ({ data, has_more, next_cursor }) under the tool's own key. */
function renameList(data: unknown, key: string): Json {
  const body = asObject(data);
  if (key in body || !Array.isArray(body.data)) return body;
  const { data: rows, ...rest } = body;
  return { [key]: rows, ...rest };
}

/** Fail closed before any request when there is no key. */
function needsKey(ctx: ApiContext): Outcome | undefined {
  return ctx.apiKey ? undefined : fail(missingKeyError());
}

/** ChatGPT's connectors need a title on every result and every fetch, as the hosted server gives. */
const UNTITLED = "Untitled drop";

/** A colour filter as the API takes it: one value, a list joined with commas. */
/** A filter that takes one value or a list (color, source), as one comma-separated query value. */
function colorQuery(color: string | string[] | undefined): string | undefined {
  return Array.isArray(color) ? color.join(",") : color;
}

// list_views

export async function listViews(ctx: ApiContext): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/views" });
  if (!res.ok) return fail(res.error);
  const body = asObject(res.data);
  return ok({ views: Array.isArray(body.data) ? body.data : Array.isArray(body.views) ? body.views : [] });
}

// list_colors and create_color

export async function listColors(ctx: ApiContext): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/colors" });
  if (!res.ok) return fail(res.error);
  const body = asObject(res.data);
  return ok({ colors: Array.isArray(body.data) ? body.data : Array.isArray(body.colors) ? body.colors : [] });
}

export interface ColorArgs {
  name: string;
  hex: string;
}

export async function createColor(ctx: ApiContext, a: ColorArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  const res = await apiRequest(ctx, { method: "POST", path: "/colors", body: { name: a.name, hex: a.hex } });
  return res.ok ? ok(wrap(res.data, "color")) : fail(res.error);
}

// search

export interface SearchArgs {
  query: string;
  category?: string;
  project?: string;
  tag?: string;
  kind?: string;
  source?: string | string[];
  color?: string | string[];
  saved_after?: string;
  saved_before?: string;
  unread?: boolean;
  favorite?: boolean;
  pinned?: boolean;
  by_me?: boolean;
  read_status?: string;
  where?: "any" | "visual";
  limit?: number;
}

export async function search(ctx: ApiContext, a: SearchArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, {
    method: "GET",
    path: "/search",
    query: {
      q: a.query,
      category: a.category,
      project: a.project,
      tag: a.tag,
      kind: a.kind,
      source: colorQuery(a.source),
      color: colorQuery(a.color),
      saved_after: a.saved_after,
      saved_before: a.saved_before,
      unread: a.unread,
      favorite: a.favorite,
      pinned: a.pinned,
      by_me: a.by_me,
      read_status: a.read_status,
      where: a.where,
      limit: a.limit,
    },
  });
  if (!res.ok) return fail(res.error);
  const body = asObject(res.data);
  const results = Array.isArray(body.results) ? body.results.map((r) => (isObject(r) ? { ...r, title: r.title ?? UNTITLED } : r)) : body.results;
  return ok({ ...body, results });
}

// ask: the passages that answer a question

export interface AskArgs {
  question: string;
  limit?: number;
  max_chars?: number;
  category?: string;
  project?: string;
  tag?: string;
  kind?: string;
  saved_after?: string;
  saved_before?: string;
  favorite?: boolean;
  pinned?: boolean;
  by_me?: boolean;
  where?: "any" | "visual";
}

/** GET /ask?q=: the answer is the tool's own shape. */
export async function ask(ctx: ApiContext, a: AskArgs): Promise<Outcome> {
  const { question, ...rest } = a;
  const res = await apiRequest(ctx, { method: "GET", path: "/ask", query: { q: question, ...rest } });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// fetch

export interface FetchArgs {
  id: string;
  from?: number;
  revision?: number;
  raw?: boolean;
  mark_read?: boolean;
}

/** Card fields that are not metadata: they are the result's own fields, or renamed. */
const NOT_METADATA = new Set(["id", "title", "text", "url", "app_url", "next_from"]);

export async function fetchDrop(ctx: ApiContext, a: FetchArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: `/drops/${segment(a.id)}`, query: { from: a.from, revision: a.revision, raw: a.raw, mark_read: a.mark_read } });
  if (!res.ok) return fail(res.error);
  const drop = asObject(res.data);
  // Already in the tool's shape: hand it back.
  if (isObject(drop.metadata)) return ok(drop);

  const metadata: Json = {};
  for (const [key, value] of Object.entries(drop)) if (!NOT_METADATA.has(key)) metadata[key] = value;
  metadata.source_url = drop.url ?? null;
  metadata.next_from = drop.next_from ?? null;

  if (isObject(drop.file)) {
    // A signed download for 10 minutes. The drop still answers without it.
    const file = await apiRequest(ctx, { method: "GET", path: `/drops/${segment(a.id)}/file` });
    if (file.ok && isObject(file.data) && typeof file.data.url === "string") {
      metadata.download_url = file.data.url;
      if (file.data.expires_at !== undefined) metadata.download_expires_at = file.data.expires_at;
    }
  }

  return ok({
    id: drop.id ?? a.id,
    title: drop.title ?? UNTITLED,
    text: drop.text ?? "",
    url: drop.app_url ?? drop.url ?? null,
    metadata,
  });
}

// list_drops

export interface ListArgs {
  category?: string;
  project?: string;
  tag?: string;
  kind?: string;
  platform?: string;
  source?: string | string[];
  favorite?: boolean;
  color?: string | string[];
  saved_after?: string;
  saved_before?: string;
  unread?: boolean;
  changed_since?: string;
  sort?: string;
  limit?: number;
  cursor?: string;
}

export async function listDrops(ctx: ApiContext, a: ListArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/drops", query: { ...a, source: colorQuery(a.source), color: colorQuery(a.color) } });
  if (!res.ok) return fail(res.error);
  return ok(renameList(res.data, "drops"));
}

// related

export interface RelatedArgs {
  id: string;
  limit?: number;
}

export async function related(ctx: ApiContext, a: RelatedArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: `/drops/${segment(a.id)}/related`, query: { limit: a.limit } });
  if (!res.ok) return fail(res.error);
  const { has_more: _more, next_cursor: _cursor, ...rest } = renameList(res.data, "drops");
  return ok(rest);
}

// get_library

export async function getLibrary(ctx: ApiContext): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/library" });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// save

export interface SaveItem {
  url?: string;
  text?: string;
  title?: string;
  note?: string;
  category?: string;
  project?: string;
  tags?: string[];
  upload_id?: string;
  idempotency_key?: string;
  if_exists?: "return" | "update" | "new";
  replaces?: string;
  base_revision?: number;
}

export interface SaveArgs extends SaveItem {
  /** Several drops in one call, each with its own idempotency_key. */
  items?: SaveItem[];
}

/** The most items one save takes. */
export const SAVE_BATCH_MAX = 20;

export async function save(ctx: ApiContext, a: SaveArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  if (a.items) {
    // Each item keeps its key in the body; MyDrops checks each item, and refuses fields beside items.
    const { items, ...rest } = a;
    const res = await apiRequest(ctx, { method: "POST", path: "/drops", body: { ...defined(rest), items: items.map(({ ...item }) => defined(item)) } });
    return res.ok ? ok(asObject(res.data)) : fail(res.error);
  }
  if (!a.url && !a.text && !a.upload_id) {
    return fail(invalidRequest("Nothing to save.", "Pass at least one of url, text or upload_id."));
  }
  const { idempotency_key, ...fields } = a;
  const res = await apiRequest(ctx, { method: "POST", path: "/drops", body: defined(fields), idempotencyKey: idempotency_key });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// upload_file

export interface UploadArgs {
  name: string;
  size: number;
  sha256: string;
  /** Optional, as on the hosted server. */
  mime?: string;
}

/** The most upload_file takes in one PUT; larger files go up in parts, over REST or with the CLI. */
export const SINGLE_UPLOAD_MAX = 64 * 1024 * 1024;

export async function uploadFile(ctx: ApiContext, a: UploadArgs): Promise<Outcome> {
  if (a.size > SINGLE_UPLOAD_MAX) {
    return fail(
      invalidRequest(
        `${a.name} is larger than 64 MB, the most upload_file takes.`,
        `Upload it in parts with the REST API (POST ${ctx.baseUrl}/uploads, then /parts and /complete) or with the MyDrops CLI (npx mydrops save --file <path>).`,
      ),
    );
  }
  const res = await apiRequest(ctx, { method: "POST", path: "/uploads", body: { name: a.name, size: a.size, sha256: a.sha256, mime: a.mime } });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// update_drops

export interface UpdateArgs {
  ids: string[];
  /** null clears it. */
  title?: string | null;
  /** null clears it. */
  note?: string | null;
  categories?: string[];
  add_tags?: string[];
  remove_tags?: string[];
  add_to_project?: string;
  remove_from_project?: string;
  favorite?: boolean;
  pinned?: boolean;
  /** A preset key, the library's own colour by name or id; null takes it off. */
  color?: string | null;
}

export async function updateDrops(ctx: ApiContext, a: UpdateArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  const { ids, ...changes } = a;
  const patch = defined(changes);
  const unique = [...new Set(ids)];
  if (Object.keys(patch).length === 0) {
    return fail(
      invalidRequest(
        "Nothing to change.",
        "Pass at least one of title, note, categories, add_tags, remove_tags, add_to_project, remove_from_project, favorite, pinned, unread or color.",
      ),
    );
  }
  if ((patch.title !== undefined || patch.note !== undefined) && unique.length > 1) {
    return fail(invalidRequest("title and note change one drop at a time.", "Pass one id with title or note, or leave them out."));
  }
  const res = await apiRequest(ctx, { method: "POST", path: "/drops/bulk", body: { ids: unique, patch } });
  return res.ok ? ok(renameList(res.data, "drops")) : fail(res.error);
}

// delete_drops

export interface DeleteArgs {
  ids: string[];
  restore?: boolean;
}

/** One POST /drops/bulk-delete for every id, with one Idempotency-Key; the answer is passed through. */
export async function deleteDrops(ctx: ApiContext, a: DeleteArgs): Promise<Outcome> {
  const body = a.restore === undefined ? { ids: [...new Set(a.ids)] } : { ids: [...new Set(a.ids)], restore: a.restore };
  const res = await apiRequest(ctx, { method: "POST", path: "/drops/bulk-delete", body });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// manage_projects

export interface ProjectArgs {
  action: "create" | "rename" | "delete";
  id?: string;
  name?: string;
  /** null clears it. */
  icon?: string | null;
  /** null clears it. */
  color?: string | null;
}

function wrap(data: unknown, key: string): Json {
  const body = asObject(data);
  return isObject(body[key]) ? body : { [key]: body };
}

export async function manageProjects(ctx: ApiContext, a: ProjectArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  const fields = defined({ name: a.name, icon: a.icon, color: a.color });
  if (a.action === "create") {
    if (!a.name) return fail(invalidRequest("A new project needs a name.", "Pass name."));
    const res = await apiRequest(ctx, { method: "POST", path: "/projects", body: fields });
    return res.ok ? ok(wrap(res.data, "project")) : fail(res.error);
  }
  if (!a.id) return fail(invalidRequest(`${a.action} needs the project's id.`, "Pass id: get_library lists every project with its id."));
  if (a.action === "rename") {
    if (Object.keys(fields).length === 0) return fail(invalidRequest("Nothing to change.", "Pass name, and icon or color if they change too."));
    const res = await apiRequest(ctx, { method: "PATCH", path: `/projects/${segment(a.id)}`, body: fields });
    return res.ok ? ok(wrap(res.data, "project")) : fail(res.error);
  }
  const res = await apiRequest(ctx, { method: "DELETE", path: `/projects/${segment(a.id)}` });
  return res.ok ? ok({ deleted: a.id }) : fail(res.error);
}

// manage_categories

export interface CategoryArgs {
  action: "create" | "update" | "delete";
  slug?: string;
  name?: string;
  description?: string;
}

export async function manageCategories(ctx: ApiContext, a: CategoryArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  const fields = defined({ name: a.name, description: a.description });
  if (a.action === "create") {
    if (!a.name) return fail(invalidRequest("A new category needs a name.", "Pass name, and a description of what belongs in it."));
    const res = await apiRequest(ctx, { method: "POST", path: "/categories", body: fields });
    return res.ok ? ok(wrap(res.data, "category")) : fail(res.error);
  }
  if (!a.slug) return fail(invalidRequest(`${a.action} needs the category's slug.`, "Pass slug: get_library lists every category with its slug."));
  if (a.action === "update") {
    if (Object.keys(fields).length === 0) return fail(invalidRequest("Nothing to change.", "Pass name or description."));
    const res = await apiRequest(ctx, { method: "PATCH", path: `/categories/${segment(a.slug)}`, body: fields });
    return res.ok ? ok(wrap(res.data, "category")) : fail(res.error);
  }
  const res = await apiRequest(ctx, { method: "DELETE", path: `/categories/${segment(a.slug)}` });
  if (!res.ok) return fail(res.error);
  const body = asObject(res.data);
  return ok({ deleted: a.slug, moved_to: typeof body.moved_to === "string" ? body.moved_to : "other" });
}

// edit_drop, history and restore_revision: a drop's revisions

export interface EditArgs {
  id: string;
  base_revision: number;
  edits?: { old_text: string; new_text: string }[];
  text?: string;
  base_sha256?: string;
  allow_shrink?: boolean;
  /** null clears it. */
  title?: string | null;
  message?: string;
  idempotency_key?: string;
}

/** POST /drops/:id/revisions: a new revision, refused with conflict when base_revision is stale. */
export async function editDrop(ctx: ApiContext, a: EditArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  const { id, idempotency_key, ...body } = a;
  const res = await apiRequest(ctx, { method: "POST", path: `/drops/${segment(id)}/revisions`, body: defined(body), idempotencyKey: idempotency_key });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

export interface HistoryArgs {
  id: string;
  limit?: number;
  cursor?: string;
}

/** GET /drops/:id/revisions, newest first, under the tool's own key. */
export async function history(ctx: ApiContext, a: HistoryArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: `/drops/${segment(a.id)}/revisions`, query: { limit: a.limit, cursor: a.cursor } });
  return res.ok ? ok(renameList(res.data, "revisions")) : fail(res.error);
}

export interface RestoreRevisionArgs {
  id: string;
  revision: number;
  base_revision?: number;
  message?: string;
}

/** POST /drops/:id/revisions/:revision/restore: that revision back, as a new one. */
export async function restoreRevision(ctx: ApiContext, a: RestoreRevisionArgs): Promise<Outcome> {
  const noKey = needsKey(ctx);
  if (noKey) return noKey;
  const res = await apiRequest(ctx, {
    method: "POST",
    path: `/drops/${segment(a.id)}/revisions/${a.revision}/restore`,
    body: defined({ base_revision: a.base_revision, message: a.message }),
  });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// digest: what was saved in a period, by theme

export interface DigestArgs {
  period?: "day" | "week" | "month";
  saved_after?: string;
  saved_before?: string;
  per_group?: number;
}

/** GET /digest: the answer is the tool's own shape, not a list. */
export async function digest(ctx: ApiContext, a: DigestArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/digest", query: { ...a } });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// get_context: everything to start a task, in one call

export interface ContextArgs {
  task: string;
  limit?: number;
}

/** GET /context: the profile brief, the skills and the drops for a task. */
export async function getContext(ctx: ApiContext, a: ContextArgs): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/context", query: { task: a.task, limit: a.limit } });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

/** GET /resurface: "From your library" for today; markdown is what the resource serves. */
export async function resurface(ctx: ApiContext): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/resurface" });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}

// get_profile: who the person is and what they're working on

/** GET /profile: the person's profile, its brief ready to put in context. */
export async function getProfile(ctx: ApiContext): Promise<Outcome> {
  const res = await apiRequest(ctx, { method: "GET", path: "/profile" });
  return res.ok ? ok(asObject(res.data)) : fail(res.error);
}
