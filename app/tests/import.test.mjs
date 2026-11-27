import { test } from "node:test";
import assert from "node:assert/strict";
import { importRepo } from "../scripts/import-from-repo.mjs";
import { parseRecipe } from "../scripts/parse.mjs";

const { recipes, library } = importRepo();
const bySlug = Object.fromEntries(recipes.map((r) => [r.slug, r]));

test("all 15 recipes parse with a title, ingredients and method", () => {
  assert.equal(recipes.length, 15);
  for (const r of recipes) {
    assert.ok(r.title, `${r.slug} has a title`);
    assert.ok(r.ingredients.length > 0, `${r.slug} has ingredients`);
    assert.ok(r.method.length > 0, `${r.slug} has method steps`);
    assert.ok(["final", "draft"].includes(r.status));
  }
});

test("Lamb Cutlets with Orzo: 10 method steps and 4 tips", () => {
  const r = bySlug["015-lamb-cutlets-with-orzo"];
  assert.equal(r.title, "Lamb Cutlets with Orzo");
  assert.equal(r.alt_title, "Mama's Lamb Manestra");
  assert.equal(r.method.length, 10);
  assert.equal(r.tips.length, 4);
  assert.equal(r.ingredients.length, 13);
  assert.match(r.ingredients[11], /^\*Confit garlic oil/);
  assert.equal(r.source_image, "images/015-lamb-cutlets-with-orzo.jpg");
});

test("Sour Cherry Pita alt title is UTF-8 'Pita s Višnjama'", () => {
  const r = bySlug["002-sour-cherry-pita"];
  assert.equal(r.alt_title, "Pita s Višnjama");
  assert.equal(r.method.length, 6);
  assert.equal(r.source_image, null, "placeholder .png is not a photo");
  assert.match(r.credit, /— from Veliki Narodni Kuvar \("The Great Folk Cookbook"\)/);
});

test("loose method paragraphs become notes, not steps", () => {
  assert.equal(bySlug["011-moist-blueberry-muffins"].notes, "Makes 12.");
});

test("CRLF files parse the same as LF files", () => {
  const lf = "---\ntitle: X\nstatus: final\n---\n\n## Ingredients\n\n- a\n- b\n\n## Method\n\n1. one\n2. two\n";
  const a = parseRecipe(lf, "x.md");
  const b = parseRecipe(lf.replace(/\n/g, "\r\n"), "x.md");
  assert.deepEqual(a, b);
  assert.deepEqual(a.method, ["one", "two"]);
});

test("library: three indexed cookbooks plus the shelf", () => {
  const indexed = library.filter((b) => b.indexed);
  assert.equal(indexed.length, 3);
  assert.ok(indexed.every((b) => b.entries.length > 50));
  assert.ok(library.some((b) => !b.indexed && b.title === "Savouring Provence"));
});
