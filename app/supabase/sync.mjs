#!/usr/bin/env node
// Two-way link between the repository and the app's database. Run by the workflow
// "Recipes: sync" from the repository root's app/ folder, with SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY set.
//
//   Claude (Tanya's recipe-book skill) saves recipes/*.md and photos in the repository
//     -> copied into the database, so they appear in the app.
//   Tanya edits, adds or deletes in the app
//     -> copied back to recipes/*.md and images/<slug>.jpg, so Claude always reads the latest.
//   Cookbook index files (library/*.json) -> database (Claude is the only one who edits them).
//
// public.sync_state remembers what both sides looked like after the last sync, so each run
// can tell which side changed. Flags: --dry-run (only say what would happen).
// Prints one line per change; writes the list of changed repository files to sync-changed.txt.
import { readFileSync, writeFileSync, readdirSync, existsSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { parseRecipe, parseLibrary } from "../scripts/parse.mjs";
import { recipeToMarkdown, decide, sha } from "../scripts/sync-core.mjs";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = join(APP, "..");
const dryRun = process.argv.includes("--dry-run");
const MAX_DELETES = 3; // more than this in one run means something is wrong: stop and say so

const url = new URL(process.env.SUPABASE_URL.trim()).origin;
const sb = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const changedFiles = [];
const say = (s) => console.log(`${dryRun ? "[dry run] " : ""}${s}`);
const must = ({ data, error }) => {
  if (error) throw error;
  return data;
};

function repoFiles() {
  const out = new Map();
  for (const f of readdirSync(join(REPO, "recipes")).filter((f) => f.endsWith(".md")).sort()) {
    const text = readFileSync(join(REPO, "recipes", f), "utf8");
    const slug = f.replace(/\.md$/, "");
    const parsed = parseRecipe(text, f);
    const photoRel = parsed.source_image; // images/<slug>.jpg when the file says it has a photo
    const photo = photoRel && existsSync(join(REPO, photoRel)) ? readFileSync(join(REPO, photoRel)) : null;
    const photoHash = photo ? sha(photo) : "";
    let time = new Date().toISOString();
    try {
      time = execFileSync("git", ["log", "-1", "--format=%cI", "--", `recipes/${f}`], { cwd: REPO }).toString().trim() || time;
    } catch {}
    out.set(slug, { file: f, text, parsed, photo, photoHash, hash: sha(text + "\0" + photoHash), time });
  }
  return out;
}

async function toDb(slug, f, row, st) {
  const p = f.parsed;
  const fields = {
    slug, number: p.number, title: p.title, alt_title: p.alt_title, tag: p.tag, credit: p.credit,
    cuisine: p.cuisine, course: p.course, ingredients: p.ingredients, method: p.method, tips: p.tips,
    notes: p.notes, reference_link: p.reference_link, status: p.status,
    date_added: p.date_added || row?.date_added || new Date().toISOString().slice(0, 10),
    photo_path: row?.photo_path || null, updated_by: "claude",
  };
  let oldPhoto = null;
  if (f.photo && (f.photoHash !== st?.photo_hash || !row?.photo_path)) {
    const path = `${slug}-${randomUUID()}.jpg`;
    if (!dryRun) {
      must(await sb.storage.from("photos").upload(path, f.photo, { contentType: "image/jpeg", cacheControl: "31536000" }));
    }
    oldPhoto = row?.photo_path || null;
    fields.photo_path = path;
  }
  say(`to the app: ${slug}${oldPhoto !== null || (fields.photo_path && !row?.photo_path) ? " (new photo)" : ""}`);
  if (dryRun) return;
  const saved = must(await sb.from("recipes").upsert(fields).select("updated_at").single());
  if (oldPhoto) await sb.storage.from("photos").remove([oldPhoto]);
  await saveState(slug, f.hash, f.photoHash, saved.updated_at);
}

async function toRepo(slug, row) {
  let photoRel = null;
  let photo = null;
  if (row.photo_path) {
    const blob = must(await sb.storage.from("photos").download(row.photo_path));
    photo = Buffer.from(await blob.arrayBuffer());
    photoRel = `images/${slug}.jpg`;
  }
  const text = recipeToMarkdown(row, photoRel);
  say(`to Claude's copy: ${slug}${photo ? " (with photo)" : ""}`);
  if (dryRun) return;
  writeFileSync(join(REPO, "recipes", `${slug}.md`), text);
  changedFiles.push(`recipes/${slug}.md`);
  if (photo) {
    writeFileSync(join(REPO, photoRel), photo);
    changedFiles.push(photoRel);
  }
  const photoHash = photo ? sha(photo) : "";
  await saveState(slug, sha(text + "\0" + photoHash), photoHash, row.updated_at);
}

async function saveState(slug, repo_hash, photo_hash, db_updated_at) {
  must(await sb.from("sync_state").upsert({ slug, repo_hash, photo_hash, db_updated_at, synced_at: new Date().toISOString() }));
}

async function syncLibrary(state) {
  const libDir = join(REPO, "library");
  const files = readdirSync(libDir).filter((f) => f.endsWith(".json")).sort();
  const hash = sha(files.map((f) => f + "\0" + readFileSync(join(libDir, f), "utf8")).join("\0"));
  if (state.get("__library__")?.repo_hash === hash) return;
  const books = parseLibrary(files.map((name) => ({ name, data: JSON.parse(readFileSync(join(libDir, name), "utf8")) })));
  say(`cookbooks to the app: ${books.length} books`);
  if (dryRun) return;
  for (const [i, b] of books.entries()) {
    must(await sb.from("library_books").upsert({ id: b.id, title: b.title, author: b.author, cuisine: b.cuisine, notes: b.notes, indexed: b.indexed, sort: i }));
    must(await sb.from("library_entries").delete().eq("book_id", b.id));
    if (b.entries.length) {
      must(await sb.from("library_entries").insert(b.entries.map((e) => ({ book_id: b.id, title: e.title, page: e.page, tags: e.tags }))));
    }
  }
  await saveState("__library__", hash, "", new Date().toISOString());
}

async function main() {
  const rows = new Map(must(await sb.from("recipes").select("*")).map((r) => [r.slug, r]));
  const state = new Map(must(await sb.from("sync_state").select("*")).map((s) => [s.slug, s]));
  const files = repoFiles();

  const slugs = [...new Set([...files.keys(), ...rows.keys(), ...[...state.keys()].filter((k) => !k.startsWith("__"))])].sort();
  const plan = slugs.map((slug) => {
    const f = files.get(slug) || null;
    const row = rows.get(slug) || null;
    return { slug, f, row, st: state.get(slug) || null, action: decide(f, row, state.get(slug) || null) };
  });

  const deletes = plan.filter((p) => p.action.startsWith("delete"));
  if (deletes.length > MAX_DELETES) {
    throw new Error(`${deletes.length} recipes would be deleted in one go (${deletes.map((d) => d.slug).join(", ")}). Stopped to be safe.`);
  }

  for (const { slug, f, row, st, action } of plan) {
    if (action === "none") continue;
    if (action === "record") {
      if (!dryRun) await saveState(slug, f.hash, f.photoHash, row.updated_at);
    } else if (action === "to-db") {
      await toDb(slug, f, row, st);
    } else if (action === "to-repo") {
      await toRepo(slug, row);
    } else if (action === "delete-row") {
      say(`deleted in the app (removed by Claude): ${slug}`);
      if (dryRun) continue;
      must(await sb.from("recipes").delete().eq("slug", slug));
      if (row.photo_path) await sb.storage.from("photos").remove([row.photo_path]);
      must(await sb.from("sync_state").delete().eq("slug", slug));
    } else if (action === "delete-file") {
      say(`deleted from Claude's copy (removed in the app): ${slug}`);
      if (dryRun) continue;
      for (const rel of [`recipes/${slug}.md`, `images/${slug}.jpg`, `images/${slug}.png`]) {
        if (existsSync(join(REPO, rel))) {
          unlinkSync(join(REPO, rel));
          changedFiles.push(rel);
        }
      }
      must(await sb.from("sync_state").delete().eq("slug", slug));
    }
  }
  await syncLibrary(state);

  writeFileSync(join(APP, "sync-changed.txt"), changedFiles.join("\n"));
  const counts = plan.reduce((m, p) => ((m[p.action] = (m[p.action] || 0) + 1), m), {});
  say(`summary: ${JSON.stringify(counts)}`);
}

main().catch((e) => {
  console.error(`::error::Sync stopped: ${e.message || e}`);
  process.exit(1);
});
