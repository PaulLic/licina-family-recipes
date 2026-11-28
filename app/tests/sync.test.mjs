import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseRecipe } from "../scripts/parse.mjs";
import { recipeToMarkdown, decide } from "../scripts/sync-core.mjs";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const files = readdirSync(join(REPO, "recipes")).filter((f) => f.endsWith(".md"));
const FIELDS = ["slug", "number", "title", "alt_title", "tag", "credit", "cuisine", "course", "ingredients", "method", "notes", "tips", "reference_link", "date_added", "status", "source_image"];
const pick = (r) => Object.fromEntries(FIELDS.map((k) => [k, r[k]]));

test("every real recipe survives app -> file -> app unchanged", () => {
  assert.equal(files.length, 15);
  for (const f of files) {
    const a = parseRecipe(readFileSync(join(REPO, "recipes", f), "utf8"), f);
    const photo = a.source_image; // images/<slug>.jpg or null
    const md = recipeToMarkdown({ ...a, status: a.status }, photo);
    const b = parseRecipe(md, f);
    assert.deepEqual(pick(b), pick(a), f);
  }
});

test("awkward text survives: quotes, colons, Cyrillic, leading dash, empty fields, line breaks", () => {
  const row = {
    slug: "099-test", number: 99, title: 'Mum\'s "best" pita: the real one', alt_title: "Пита са вишњама",
    tag: "Tanya's Original", credit: "- from a card", cuisine: "", course: "Dessert",
    ingredients: ["200g flour", "1 egg: beaten"], method: ["Mix.\nThen bake.", "Cool"], tips: [],
    notes: "Makes 12.", reference_link: "", date_added: "2026-11-28", status: "draft",
  };
  const b = parseRecipe(recipeToMarkdown(row, null), "099-test.md");
  assert.equal(b.title, row.title);
  assert.equal(b.alt_title, row.alt_title);
  assert.equal(b.credit, row.credit);
  assert.deepEqual(b.ingredients, row.ingredients);
  assert.deepEqual(b.method, ["Mix. Then bake.", "Cool"]);
  assert.equal(b.notes, "Makes 12.");
  assert.deepEqual(b.tips, []);
  assert.equal(b.status, "draft");
  assert.equal(b.source_image, null);
});

const T0 = "2026-11-28T10:00:00Z";
const T1 = "2026-11-28T11:00:00Z";
const st = { repo_hash: "h0", db_updated_at: T0 };

test("first run: both sides present -> just record; one side only -> copy across", () => {
  assert.equal(decide({ hash: "h0", time: T0 }, { updated_at: T0 }, null), "record");
  assert.equal(decide({ hash: "h0", time: T0 }, null, null), "to-db");
  assert.equal(decide(null, { updated_at: T0 }, null), "to-repo");
});

test("one side changed -> copy that way; nothing changed -> nothing", () => {
  assert.equal(decide({ hash: "h0", time: T0 }, { updated_at: T0 }, st), "none");
  assert.equal(decide({ hash: "h1", time: T1 }, { updated_at: T0 }, st), "to-db");
  assert.equal(decide({ hash: "h0", time: T0 }, { updated_at: T1 }, st), "to-repo");
});

test("deletions follow the side that deleted, unless the other side changed it since", () => {
  assert.equal(decide(null, { updated_at: T0 }, st), "delete-row");
  assert.equal(decide({ hash: "h0", time: T0 }, null, st), "delete-file");
  assert.equal(decide(null, { updated_at: T1 }, st), "to-repo");
  assert.equal(decide({ hash: "h1", time: T1 }, null, st), "to-db");
});

test("both changed between syncs -> the later change wins", () => {
  assert.equal(decide({ hash: "h1", time: "2026-11-28T12:00:00Z" }, { updated_at: T1 }, st), "to-db");
  assert.equal(decide({ hash: "h1", time: T1 }, { updated_at: "2026-11-28T12:00:00Z" }, st), "to-repo");
});
