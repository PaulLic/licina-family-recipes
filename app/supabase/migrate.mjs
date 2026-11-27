#!/usr/bin/env node
// Upload of the current book (recipes/*.md, library/*.json, real photos) into the Supabase project.
// Normally run by the GitHub workflow "Recipes: database setup" (action: migrate), which does:
//   npm run seed      (builds public/seed/ from ../recipes, ../library, ../images)
//   node supabase/migrate.mjs   with SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from repository secrets
// Add --dry-run to see what would be uploaded without touching anything.
//
// Safe to run again: recipes and books are upserted; a recipe that already has a photo keeps it;
// a recipe that has been changed since (in the app, or by Claude) is left alone, so a second run
// never overwrites Tanya's edits. (A recipe deleted in the app would come back, so this is for
// the first load, not for regular use.)
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const SEED = join(APP, "public", "seed");
const dryRun = process.argv.includes("--dry-run");

const url = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL.trim()).origin : "";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!dryRun && (!url || !key)) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment (see .env.example).");
  process.exit(1);
}
if (!existsSync(join(SEED, "recipes.json"))) {
  console.error("No seed data yet. Run `npm run seed` first.");
  process.exit(1);
}

const recipes = JSON.parse(readFileSync(join(SEED, "recipes.json"), "utf8"));
const library = JSON.parse(readFileSync(join(SEED, "library.json"), "utf8"));
const sb = dryRun ? null : createClient(url, key, { auth: { persistSession: false } });

async function main() {
  const existing = new Map();
  if (!dryRun) {
    const { data, error } = await sb.from("recipes").select("slug,photo_path,updated_by");
    if (error) throw error;
    for (const r of data) existing.set(r.slug, r);
  }

  for (const r of recipes) {
    const had = existing.get(r.slug);
    if (had && had.updated_by !== "migrate") {
      console.log(`kept ${r.slug} (changed since the first load)`);
      continue;
    }
    let photo_path = had?.photo_path || null;
    if (!photo_path && r.photo) {
      photo_path = `${r.slug}-${randomUUID()}.jpg`;
      if (!dryRun) {
        const body = readFileSync(join(APP, "public", r.photo));
        const up = await sb.storage.from("photos").upload(photo_path, body, {
          contentType: "image/jpeg",
          cacheControl: "31536000",
        });
        if (up.error) throw up.error;
      }
    }
    const row = {
      slug: r.slug, number: r.number, title: r.title, alt_title: r.alt_title, tag: r.tag, credit: r.credit,
      cuisine: r.cuisine, course: r.course, ingredients: r.ingredients, method: r.method, tips: r.tips,
      notes: r.notes, reference_link: r.reference_link, status: r.status, photo_path,
      date_added: r.date_added || null, updated_by: "migrate",
    };
    if (!dryRun) {
      const { error } = await sb.from("recipes").upsert(row);
      if (error) throw error;
    }
    console.log(`${dryRun ? "would upload" : "uploaded"} ${r.slug}${photo_path ? " (with photo)" : ""}`);
  }

  for (const [i, b] of library.entries()) {
    if (!dryRun) {
      const { error } = await sb.from("library_books").upsert({
        id: b.id, title: b.title, author: b.author, cuisine: b.cuisine, notes: b.notes, indexed: b.indexed, sort: i,
      });
      if (error) throw error;
      const del = await sb.from("library_entries").delete().eq("book_id", b.id);
      if (del.error) throw del.error;
      if (b.entries.length) {
        const ins = await sb.from("library_entries").insert(
          b.entries.map((e) => ({ book_id: b.id, title: e.title, page: e.page, tags: e.tags })),
        );
        if (ins.error) throw ins.error;
      }
    }
    console.log(`${dryRun ? "would upload" : "uploaded"} book ${b.title} (${b.entries.length} entries)`);
  }

  if (!dryRun) {
    const { data } = await sb.from("book_settings").select("id").eq("id", 1);
    console.log(data?.length ? "Book link token is set (see book_settings in the dashboard)." : "WARNING: no book_settings row; rerun schema.sql.");
  }
  console.log("Done.");
}

main().catch((e) => {
  console.error("::error::Migration stopped:", e.message || e);
  process.exit(1);
});
