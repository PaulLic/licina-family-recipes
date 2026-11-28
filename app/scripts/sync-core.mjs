// The two-way link between the repository (where Tanya's Claude works) and the app's
// database (where Tanya edits in the app). Pure functions only, so tests can run them.
//
//  - recipeToMarkdown(row, photoFile) writes a recipe in the repository's own format,
//    the one parse.mjs (and scripts/build_site.py) read.
//  - decide(...) says, for one recipe, which side changed since the last sync.
import { createHash } from "node:crypto";

const QUOTE_IF = /^[\s"'#[\]{}&*!|>%@`-]|[\s]$|"|: |\n/;

function fm(key, value) {
  const v = value == null ? "" : String(value);
  return `${key}: ${v === "" || QUOTE_IF.test(v) ? JSON.stringify(v) : v}`;
}

/**
 * A database row -> recipes/<slug>.md text.
 * photoFile: "images/<slug>.jpg" when the recipe has a photo, otherwise null.
 */
export function recipeToMarkdown(row, photoFile) {
  const lines = [
    "---",
    fm("number", row.number ?? ""),
    fm("title", row.title),
    fm("alt_title", row.alt_title),
    fm("tag", row.tag),
    fm("credit", row.credit),
    fm("cuisine", row.cuisine),
    fm("course", row.course),
    fm("image", photoFile || `images/${row.slug}.png`),
    fm("image_status", photoFile ? "photo" : "placeholder"),
    fm("reference_link", row.reference_link),
    fm("date_added", row.date_added || ""),
    fm("status", row.status === "final" ? "final" : "in-progress"),
    "---",
    "",
    "## Ingredients",
    "",
    ...(row.ingredients || []).map((i) => `- ${oneLine(i)}`),
    "",
    "## Method",
    "",
  ];
  const method = (row.method || []).map((s, i) => `${i + 1}. ${oneLine(s)}`);
  if (row.notes) method.push(oneLine(row.notes));
  lines.push(method.join("\n\n"));
  if ((row.tips || []).length) {
    lines.push("", "## Chef's Tips", "", row.tips.map((t, i) => `${i + 1}. ${oneLine(t)}`).join("\n\n"));
  }
  return lines.join("\n") + "\n";
}

const oneLine = (s) => String(s ?? "").replace(/\s*\n\s*/g, " ").trim();

export const sha = (data) => createHash("sha256").update(data).digest("hex");

/**
 * Which way to copy one recipe.
 *   file:  { hash, time } | null      the recipe file now (hash covers text and photo)
 *   row:   { updated_at, updated_by } | null   the database row now
 *   state: { repo_hash, db_updated_at } | null  what both sides looked like after the last sync
 * Returns one of: "none", "record" (same on both sides; just note it), "to-db", "to-repo",
 * "delete-row", "delete-file".
 */
export function decide(file, row, state) {
  if (!state) {
    if (file && row) return "record"; // first run: both came from the same first load
    if (file) return "to-db"; // new from Claude
    if (row) return "to-repo"; // new from the app
    return "none";
  }
  const fileChanged = file ? file.hash !== state.repo_hash : true;
  const rowChanged = row ? new Date(row.updated_at).getTime() > new Date(state.db_updated_at).getTime() + 1000 : true;

  if (!file && !row) return "none";
  if (!file) return rowChanged ? "to-repo" : "delete-row"; // file removed by Claude, unless the app changed it since
  if (!row) return fileChanged ? "to-db" : "delete-file"; // row deleted in the app, unless Claude changed it since
  if (fileChanged && rowChanged) {
    // Both changed between two syncs: the later change wins.
    return new Date(file.time).getTime() >= new Date(row.updated_at).getTime() ? "to-db" : "to-repo";
  }
  if (fileChanged) return "to-db";
  if (rowChanged) return "to-repo";
  return "none";
}
