import { z } from "zod";
import { SAVE_BATCH_MAX } from "./tools.js";

/**
 * The tools' inputs, as the hosted server at https://mydrops.io/mcp declares them:
 * the same fields, bounds, defaults and descriptions, and strict objects (an unknown key is
 * an invalid_request). test/hosted-parity.test.ts compares this package's tools/list with a
 * snapshot of the hosted server's, field by field, so the two cannot drift apart.
 */

/** A date, or a full ISO 8601 time with its offset. The message reads on from the field's name. */
const dayInput = z.union([z.iso.date(), z.iso.datetime({ offset: true })], {
  error: "must be a date as YYYY-MM-DD, like 2026-11-01, or a full ISO 8601 time, like 2026-11-01T09:00:00Z",
});
const day = "YYYY-MM-DD (UTC), or a full ISO 8601 time";
const kind = z.enum(["link", "image", "file", "note"]);
/** search's and ask's kind filter: note takes in text files, as the hosted server counts them. */
const kindText = "link, note, image or file. note takes in text files (Markdown, txt): the person's own writing.";
const ref = z.string().trim().min(1).max(100);
const tag = z.string().trim().min(1).max(100);
const colorName = z.string().trim().min(1).max(64);
const colorFilter = z.union([z.string().trim().min(1).max(400), z.array(colorName).min(1).max(10)], {
  error: "must be a color name, several comma-separated, or a list of 1 to 10 names",
});
const colorFilterText =
  "Row colors, any of them: a preset (red, orange, yellow, green, teal, blue, purple, pink, gray) or the library's own color by name or id (list_colors). One, comma-separated, or a list.";
const sourceFilter = z.union([z.string().trim().min(1).max(200), z.array(z.string().trim().min(1).max(40)).min(1).max(14)], {
  error: "must be a source, several comma-separated, or a list of 1 to 14 sources",
});
const sourceFilterText =
  "Where drops came from, any of them: agent (saved by an AI agent), manual, upload, import, links (saved by the person in MyDrops), extension, or a channel (slack, email, telegram, kakao, whatsapp, messenger, teams, discord). One, comma-separated, or a list. Leave agent out to keep to what the person saved.";
const ids = z.array(ref).min(1).max(100);
const NOTE_MAX = 100_000;
const unreadFilter = z
  .boolean()
  .optional()
  .describe("true: only drops the person hasn't opened yet (get_library's totals.unread); false: only ones they have.");

const readStatusFilter = z
  .enum(["pending", "full", "partial", "paywalled", "redirected", "parked", "failed"])
  .optional()
  .describe("Only drops MyDrops read this way: pending (still reading), full, partial, paywalled, redirected, parked or failed (fetch's read_status).");

const favoriteFilter = z
  .boolean()
  .optional()
  .describe("true: only the person's favourites (get_library's totals.favorite); false: only the rest.");
const pinnedFilter = z
  .boolean()
  .optional()
  .describe("true: only drops the person pinned (get_library's totals.pinned); false: only the rest.");
const byMeFilter = z
  .boolean()
  .optional()
  .describe(
    "true: only the person's own writing (a note or document they saved themselves, with no source link; a card's by_me), the best evidence for what they think or prefer; false: only the rest.",
  );

export const searchInput = z
  .object({
    query: z.string().trim().min(1).max(200).describe("What to look for, in plain words (1 to 200 characters)."),
    category: ref.optional().describe("A category slug from get_library."),
    project: ref.optional().describe("A project id from get_library."),
    tag: tag.optional().describe("Only drops with this tag."),
    kind: kind.optional().describe(kindText),
    source: sourceFilter.optional().describe(sourceFilterText),
    color: colorFilter.optional().describe(colorFilterText),
    saved_after: dayInput.optional().describe(`Saved on or after: ${day}.`),
    saved_before: dayInput.optional().describe(`Saved before: ${day}.`),
    unread: unreadFilter,
    favorite: favoriteFilter,
    pinned: pinnedFilter,
    by_me: byMeFilter,
    read_status: readStatusFilter,
    where: z
      .enum(["any", "visual"])
      .optional()
      .describe(
        'any (default): everywhere. visual: only what pictures show (a link\'s preview picture, a saved image or screenshot), described in words: "a whiteboard with a sign-up flow". A hit found there says where: "picture".',
      ),
    limit: z.number().int().min(1).max(25).default(10).describe("1 to 25 results (default 10)."),
  })
  .strict();

export const askInput = z
  .object({
    question: z.string().min(1).max(500).describe("The question, in the person's words (1 to 500 characters)."),
    limit: z.number().int().min(1).max(20).default(8).describe("1 to 20 passages (default 8), best first."),
    max_chars: z
      .number()
      .int()
      .min(1000)
      .max(40000)
      .default(12000)
      .describe("The size budget for all passage text together: 1,000 to 40,000 characters (default 12,000)."),
    category: ref.optional().describe("A category slug from get_library."),
    project: ref.optional().describe("A project id from get_library."),
    tag: tag.optional().describe("Only drops with this tag."),
    kind: kind.optional().describe(kindText),
    saved_after: dayInput.optional().describe(`Saved on or after: ${day}.`),
    saved_before: dayInput.optional().describe(`Saved before: ${day}.`),
    favorite: favoriteFilter,
    pinned: pinnedFilter,
    by_me: byMeFilter,
    where: z.enum(["any", "visual"]).optional().describe("any (default): everywhere. visual: only what pictures show, as search has it."),
  })
  .strict();

export const fetchInput = z
  .object({
    id: ref.describe("The drop's id, from search or a list."),
    from: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe("metadata.next_from from the previous fetch of this drop, unchanged, to read on."),
    revision: z.number().int().min(1).optional().describe("Read this revision (from history) instead of the latest."),
    raw: z
      .boolean()
      .optional()
      .describe(
        "true: the exact text to edit (a note's body or a text file's contents), whole in one answer (up to 1 MB; next_from is null), secrets as [hidden: … #n] masks, with metadata.sha256 and metadata.chars. Fetch with raw before edit_drop.",
      ),
    mark_read: z.boolean().optional().describe("true marks the drop read for the person. Left out, reading it for them leaves it unread."),
  })
  .strict();

export const listDropsInput = z
  .object({
    url: z
      .string()
      .min(1)
      .max(2048)
      .optional()
      .describe("A link: answers the drop that holds it (tracking parameters ignored), or none. Ask before saving."),
    category: ref.optional().describe("A category slug from get_library."),
    project: ref.optional().describe("A project id from get_library."),
    tag: tag.optional(),
    kind: kind.optional(),
    platform: z
      .string()
      .trim()
      .min(1)
      .max(40)
      .optional()
      .describe(
        "Where a link points (x, youtube, instagram, github, web, …), or where a note or file came from (upload, email, slack, …). agent is everything an agent saved, links included.",
      ),
    source: sourceFilter.optional().describe(sourceFilterText),
    favorite: favoriteFilter,
    pinned: pinnedFilter,
    by_me: byMeFilter,
    batch_id: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe("A card's batch_id: only the drops saved together with it (one save of several items, or one message, share or email), oldest first."),
    role: z
      .enum(["skill", "instruction", "any"])
      .optional()
      .describe("skill, instruction or any: the person's own guidance for AI apps (follow it; see owner_reviewed on fetch)."),
    read_status: readStatusFilter,
    color: colorFilter.optional().describe(colorFilterText),
    saved_after: dayInput.optional().describe(`Saved on or after: ${day}.`),
    saved_before: dayInput.optional().describe(`Saved before: ${day}.`),
    unread: unreadFilter,
    changed_since: dayInput
      .optional()
      .describe(
        `Only drops whose content changed after this time (saved, first read, or changed by a person or an agent: content_updated_at; MyDrops reading a drop again doesn't count): ${day}. Pass the last answer's changed_until to get what is new since then.`,
      ),
    sort: z
      .enum(["saved_desc", "saved_asc", "updated_desc"])
      .optional()
      .describe("saved_desc (default), saved_asc or updated_desc. With batch_id the default is saved_asc: the order they came in."),
    limit: z.number().int().min(1).max(50).default(20).describe("1 to 50 a page (default 20)."),
    cursor: z.string().trim().min(1).max(1000).optional().describe("next_cursor from the previous page, unchanged."),
    group_by: z.enum(["topic", "category", "tag", "day", "domain"]).optional(),
    per_group: z.number().int().min(1).max(10).optional(),
  })
  .strict();

export const digestInput = z
  .object({
    period: z.enum(["day", "week", "month"]).default("week").describe("day, week (default) or month (30 days), up to now."),
    saved_after: dayInput.optional().describe("Or your own range: from this day (YYYY-MM-DD)."),
    saved_before: dayInput.optional().describe("Up to this day, not including it (YYYY-MM-DD)."),
    per_group: z.number().int().min(1).max(10).default(5).describe("Top drops shown per theme, 1 to 10 (default 5); counts stay whole."),
  })
  .strict();

export const relatedInput = z
  .object({
    id: ref.describe("The drop's id, from search or a list."),
    limit: z.number().int().min(1).max(20).default(8).describe("1 to 20 drops (default 8)."),
  })
  .strict();

export const getContextInput = z
  .object({
    task: z.string().min(1).max(500).describe("What the person wants done, in their words: 'draft the Q1 pricing page'. 1 to 500 characters."),
    limit: z.number().int().min(1).max(20).optional().describe("How many drops, 1 to 20 (default 8)."),
  })
  .strict();

export const getProfileInput = z.object({}).strict();

export const getLibraryInput = z.object({}).strict();

/** One drop's fields: the call's own, or each item's. */
const saveFields = {
  url: z.string().trim().min(1).max(2048).optional().describe("A link to save; MyDrops reads the page."),
  text: z
    .string()
    .optional()
    .describe(
      "A note or research text. Without url or upload_id: up to 100,000 characters is the note; longer (up to 1 MB) is saved as a Markdown file titled after title. With url or upload_id it is the drop's note (up to 4,000 characters).",
    ),
  title: z.string().trim().min(1).max(500).optional().describe("The drop's title; MyDrops picks one if left out."),
  note: z.string().max(NOTE_MAX).optional().describe("A note on the drop."),
  category: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .optional()
    .describe("A category of the library, by slug or name (get_library lists them). Only when the person named it."),
  project: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .optional()
    .describe("A project by id or name; a name that matches none creates it."),
  tags: z.array(z.string()).max(20).optional().describe("Up to 20 tags."),
  upload_id: ref.optional().describe("Finishes an upload from upload_file, after the bytes were PUT."),
  idempotency_key: z
    .string()
    .min(8)
    .max(255)
    .optional()
    .describe(
      "8 to 255 characters, such as a UUID: the same key and inputs within 24 hours answer the first save again instead of saving twice.",
    ),
  if_exists: z
    .enum(["return", "update", "new"])
    .optional()
    .describe(
      "For a link already saved: return (default) answers that drop and adds the project and tags; update also replaces its title and note (applied.replaced lists what was; empty until drops keep revisions); new keeps text and note as a new note holding the link.",
    ),
  replaces: ref
    .optional()
    .describe("A drop's id: text (or title) becomes a new revision of it instead of a second drop. Answers created false, revision and replaced."),
  base_revision: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe("With replaces: the revision you read; a stale one answers conflict. Left out, the current one."),
  base_sha256: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional()
    .describe("Required with replaces and text: metadata.sha256 from fetch with raw: true."),
  allow_shrink: z.boolean().optional().describe("With replaces: true if you mean to cut a long text to under half its length."),
};

export const saveInput = z
  .object({
    ...saveFields,
    items: z
      .array(z.object(saveFields).strict())
      .min(1)
      .max(SAVE_BATCH_MAX)
      .optional()
      .describe(
        `Several drops in one call: 1 to ${String(SAVE_BATCH_MAX)} items, each with the fields above and its own idempotency_key. Leave the other fields out when you send items. Each item is saved on its own: one that fails doesn't stop the rest. Answers results, one per item in order (the drop card, or its error), with saved and failed counts.`,
      ),
  })
  .strict();

export const uploadFileInput = z
  .object({
    name: z.string().trim().min(1).max(255).describe("The file's name, with its extension."),
    size: z.number().int().positive().describe("Its size in bytes (up to 64 MB here)."),
    sha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-f0-9]{64}$/, "must be the SHA-256 of the bytes as 64 hex characters")
      .describe("Its SHA-256, 64 hex characters."),
    mime: z.string().trim().max(255).optional().describe("Its media type, such as application/pdf."),
  })
  .strict();

export const updateDropsInput = z
  .object({
    title: z.string().trim().max(500).nullable().optional().describe("A new title (one id only)."),
    note: z.string().max(NOTE_MAX).nullable().optional().describe("The new note, replacing the old (one id only)."),
    categories: z
      .array(z.string().trim().min(1).max(64))
      .max(10)
      .optional()
      .describe("Replaces the drops' categories; each by slug or name."),
    add_tags: z.array(z.string()).min(1).max(20).optional().describe("Tags to add."),
    remove_tags: z.array(z.string()).min(1).max(20).optional().describe("Tags to take off."),
    add_to_project: ref.optional().describe("A project id to add them to."),
    remove_from_project: ref.optional().describe("A project id to take them out of."),
    favorite: z.boolean().optional(),
    pinned: z.boolean().optional(),
    unread: z.boolean().optional().describe("false marks the drops read for the person; true makes them unread again."),
    color: colorName
      .nullable()
      .optional()
      .describe(
        "A row color: a preset (red, orange, yellow, green, teal, blue, purple, pink, gray) or the library's own color by name or id (list_colors); null takes it off.",
      ),
    ids: ids.describe("1 to 100 drop ids."),
  })
  .strict();

export const deleteDropsInput = z
  .object({
    ids: ids.describe("1 to 100 drop ids."),
    restore: z
      .boolean()
      .default(false)
      .describe("true brings the drops back from the Trash (default false: moves them there)."),
  })
  .strict();

export const manageProjectsInput = z
  .object({
    action: z.enum(["create", "rename", "delete"]),
    id: z.string().optional().describe("The project's id (rename, delete), from get_library."),
    name: z.string().optional().describe("The project's name (create, rename)."),
    icon: z.string().nullable().optional().describe("An icon name, or null."),
    color: z.string().nullable().optional().describe("A color name, or null."),
  })
  .strict();

export const manageCategoriesInput = z
  .object({
    action: z.enum(["create", "update", "delete"]),
    slug: z.string().optional().describe("The category's slug (update, delete), from get_library."),
    name: z.string().optional().describe("Its name (create, update)."),
    description: z.string().optional().describe("What belongs in it: MyDrops reads this when it files drops."),
  })
  .strict();

export const listColorsInput = z.object({}).strict();

export const createColorInput = z
  .object({
    name: z.string().trim().min(1).max(32).describe("Its name, 1 to 32 characters, not one the library has."),
    hex: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .describe("Its color as #rrggbb, not one the library has."),
  })
  .strict();

export const listViewsInput = z.object({}).strict();

const commitMessage = (what: string) => z.string().min(1).max(200).optional().describe(what);

export const editDropInput = z
  .object({
    id: ref.describe("The drop's id."),
    base_revision: z.number().int().min(1).describe("metadata.revision from the fetch you edited: a stale one answers conflict."),
    edits: z
      .array(z.object({ old_text: z.string().min(1).max(1_048_576), new_text: z.string().max(1_048_576) }))
      .min(1)
      .max(50)
      .optional()
      .describe(
        "The usual way: [{ old_text, new_text }], applied in order to the raw text. Each old_text must occur exactly once (copy it from the raw fetch, masks included); one that doesn't refuses the call and changes nothing.",
      ),
    text: z
      .string()
      .max(1_048_576)
      .optional()
      .describe(
        "Instead of edits: the whole new text, from fetch with raw: true, with base_sha256. Keep each [hidden: … #n] mask as it is, or delete it to remove that secret.",
      ),
    base_sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional()
      .describe(
        "Required with text: metadata.sha256 from the raw fetch (or sha256 from your last edit's answer), so a part of the text can't replace the whole.",
      ),
    allow_shrink: z
      .boolean()
      .optional()
      .describe("true if you mean to cut a text of 1,000 characters or more to under half its length; otherwise that is refused."),
    title: z.string().max(500).nullable().optional().describe("A new title; null clears it."),
    message: commitMessage("What changed and why, like a commit message (up to 200 characters)."),
    idempotency_key: z
      .string()
      .min(8)
      .max(255)
      .optional()
      .describe("8 to 255 characters: the same key and inputs within 24 hours answer the first edit again."),
  })
  .strict();

export const historyInput = z
  .object({
    id: ref.describe("The drop's id."),
    limit: z.number().int().min(1).max(50).default(20).describe("1 to 50 a page (default 20)."),
    cursor: z.string().min(1).max(40).optional().describe("next_cursor from the previous page, unchanged."),
  })
  .strict();

export const restoreRevisionInput = z
  .object({
    id: ref.describe("The drop's id."),
    revision: z.number().int().min(1).describe("The revision to bring back, from history."),
    base_revision: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("The drop's revision you read; a stale one answers conflict. Left out, the current one."),
    message: commitMessage("Why, like a commit message (up to 200 characters)."),
  })
  .strict();

/**
 * Inputs an earlier release took and this one doesn't (Archive was removed), as on the hosted
 * server: no schema lists them, and a call that still sends one isn't refused. The key is dropped
 * before the strict check, so any other unknown key is still an invalid_request.
 */
const RETIRED_INPUTS: Readonly<Partial<Record<string, readonly string[]>>> = {
  search: ["include_archived"],
  list_drops: ["archived"],
  update_drops: ["archived"],
  manage_categories: ["auto_archive"],
};

/** A call's arguments without the retired keys of RETIRED_INPUTS. */
export function withoutRetiredInputs(tool: string, raw: unknown): unknown {
  const retired = RETIRED_INPUTS[tool];
  if (!retired || typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  return Object.fromEntries(Object.entries(raw).filter(([key]) => !retired.includes(key)));
}

/** Each tool's input, in the contract's order: what tools/call checks a call with. */
export const TOOL_INPUTS: Readonly<Record<string, z.ZodObject>> = {
  search: searchInput,
  ask: askInput,
  fetch: fetchInput,
  list_drops: listDropsInput,
  digest: digestInput,
  related: relatedInput,
  get_context: getContextInput,
  get_profile: getProfileInput,
  get_library: getLibraryInput,
  save: saveInput,
  upload_file: uploadFileInput,
  update_drops: updateDropsInput,
  delete_drops: deleteDropsInput,
  manage_projects: manageProjectsInput,
  manage_categories: manageCategoriesInput,
  list_colors: listColorsInput,
  create_color: createColorInput,
  list_views: listViewsInput,
  edit_drop: editDropInput,
  history: historyInput,
  restore_revision: restoreRevisionInput,
};
