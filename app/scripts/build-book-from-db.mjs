#!/usr/bin/env node
/* The printable book, made from the database (the app's version of scripts/build_book.js,
   which keeps making the old site's book from recipes/*.md until the switch-over).

   Same duplex layout: p1 cover (recto) · p2 blank · p3 About (recto) · then per FINAL recipe:
   text on a left-hand (even) page, photo on the facing right-hand (odd) page.

   Run from app/ by the nightly workflow "Recipes: printable book":
     node scripts/build-book-from-db.mjs
       needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY; reads the final recipes and their photos,
       writes book-out/Licina-Family-Recipe-Book.docx, turns it into a PDF with LibreOffice
       (`soffice` on the PATH), uploads the PDF to the 'book' bucket under a new random name,
       records that name in book_settings (the app's "Printable book (PDF)" link) and removes
       the previous night's file.
     node scripts/build-book-from-db.mjs --from-seed
       for trying it out: reads public/seed/ (npm run seed) instead, writes the .docx only. */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  Document, Packer, Paragraph, TextRun, ImageRun, PageBreak, AlignmentType,
  LevelFormat, Tab, TabStopType, convertMillimetersToTwip,
} from "docx";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = join(APP, "..");
const OUT = join(APP, "book-out");
const DOCX = join(OUT, "Licina-Family-Recipe-Book.docx");
const PDF = join(OUT, "Licina-Family-Recipe-Book.pdf");
const fromSeed = process.argv.includes("--from-seed");

const BROWN = "3E2723", MID = "6D4C41", ACCENT = "8D6E63";
const FONT = "Georgia";

// ---------------------------------------------------------------- reading the book

async function loadFromDatabase() {
  const { createClient } = await import("@supabase/supabase-js");
  const { SUPABASE_URL: rawUrl, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
const url = rawUrl ? new URL(rawUrl.trim()).origin : "";
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed.");
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await sb.from("recipes").select("*").eq("status", "final").order("number");
  if (error) throw error;
  for (const r of data) {
    r.photoData = null;
    if (!r.photo_path) continue;
    const dl = await sb.storage.from("photos").download(r.photo_path);
    if (dl.error) {
      console.warn(`photo for ${r.slug} could not be read; page left for a photo`);
      continue;
    }
    r.photoData = Buffer.from(await dl.data.arrayBuffer());
  }
  return { sb, recipes: data };
}

function loadFromSeed() {
  const seed = join(APP, "public", "seed");
  if (!existsSync(join(seed, "recipes.json"))) throw new Error("No seed yet: run `npm run seed` first.");
  const recipes = JSON.parse(readFileSync(join(seed, "recipes.json"), "utf8"))
    .filter((r) => r.status === "final")
    .sort((a, b) => (a.number || 0) - (b.number || 0));
  for (const r of recipes) r.photoData = r.photo ? readFileSync(join(APP, "public", r.photo)) : null;
  return { sb: null, recipes };
}

// ---------------------------------------------------------------- the document

const P = (opts) => new Paragraph(opts);
const T = (text, o = {}) => new TextRun({ text, font: FONT, ...o });
const spacer = (n) => Array.from({ length: n }, () => P({ children: [] }));
const brk = () => P({ children: [new PageBreak()] });
const plain = (s) => String(s || "").replace(/\*/g, "").trim();

/* Pixel dimensions straight from the file header, so portrait and landscape
   photos both keep their true proportions instead of being stretched. */
function imageInfo(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return { type: "png", w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return null; // not JPEG or PNG
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { type: "jpg", h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    i += 2 + len;
  }
  return { type: "jpg", w: 0, h: 0 };
}

function img(data, maxWMM, maxHMM) {
  const info = imageInfo(data);
  if (!info) return null;
  let wMM = maxWMM, hMM = maxHMM;
  if (info.w > 0 && info.h > 0) {
    const scale = Math.min(maxWMM / info.w, maxHMM / info.h);
    wMM = info.w * scale; hMM = info.h * scale;
  }
  return new ImageRun({ type: info.type, data, transformation: { width: wMM * 3.7795, height: hMM * 3.7795 } });
}

function numbered(n, text) {
  return P({
    spacing: { after: 140 },
    indent: { left: 400, hanging: 400 },
    tabStops: [{ type: TabStopType.LEFT, position: 400 }],
    children: [T(`${n}.`, { size: 22, color: ACCENT }), new TextRun({ children: [new Tab()] }), T(plain(text), { size: 22 })],
  });
}

function buildDocument(recipes) {
  const children = [];

  // p1 Cover
  children.push(...spacer(2));
  children.push(P({ alignment: AlignmentType.CENTER, children: [T("THE", { size: 28, color: MID, characterSpacing: 60 })] }));
  children.push(P({ alignment: AlignmentType.CENTER, children: [T("LICINA", { size: 72, bold: true, color: BROWN })] }));
  children.push(P({ alignment: AlignmentType.CENTER, children: [T("FAMILY", { size: 72, bold: true, color: BROWN })] }));
  children.push(P({ alignment: AlignmentType.CENTER, children: [T("RECIPE COLLECTION", { size: 36, bold: true, color: BROWN, characterSpacing: 60 })] }));
  children.push(...spacer(1));
  const coverFile = readdirSync(join(REPO, "images")).find((f) => /^cover\.(jpe?g|png)$/i.test(f));
  const cover = coverFile && img(readFileSync(join(REPO, "images", coverFile)), 85, 113);
  if (cover) children.push(P({ alignment: AlignmentType.CENTER, children: [cover] }));
  children.push(...spacer(1));
  for (const line of [
    "Recipes gathered with love,",
    "from Tatjana’s kitchen",
    "for the kitchens of",
    "future generations of Licinas",
  ]) children.push(P({ alignment: AlignmentType.CENTER, children: [T(line, { italics: true, size: 24, color: MID })] }));
  children.push(brk());

  // p2 blank (back of cover)
  children.push(P({ children: [T("")] }));
  children.push(brk());

  // p3 About (recto)
  children.push(...spacer(3));
  children.push(P({ alignment: AlignmentType.CENTER, children: [T("About This Collection", { size: 40, bold: true, color: BROWN })] }));
  children.push(...spacer(1));
  for (const para of [
    "My beautiful daughters Natasha and Bianca asked me to write a recipe book of all their favourite meals they enjoyed as children and continue to enjoy as young adults. This collection includes those recipes, recipes from my favourite chefs, and my own creations.",
    "Cooking has always been an expression of my creativity and how I show love to my family and friends. My husband encourages my passion for cooking; often joining me in designing menus, sourcing ingredients and preparing dinners for social occasions with our friends and family.",
  ]) children.push(P({ spacing: { after: 240 }, children: [T(para, { size: 24 })] }));
  children.push(...spacer(1));
  children.push(P({ children: [T("How Recipes Are Tagged", { size: 28, bold: true, color: BROWN })] }));
  for (const tag of [
    "Family Favourite — dishes from Natasha and Bianca’s childhood",
    "Tanya’s Collection — recipes gathered from my cookbook library, credited to the original author",
    "Tanya’s Original — my own creations",
  ]) children.push(P({ numbering: { reference: "bullets", level: 0 }, children: [T(tag, { size: 24 })] }));
  children.push(brk());

  // Recipes: text on verso (even), photo on recto (odd)
  recipes.forEach((r, i) => {
    children.push(P({ children: [T(`RECIPE ${r.number ?? ""}`.trim(), { size: 20, color: ACCENT, characterSpacing: 40 })] }));
    children.push(P({ spacing: { after: 60 }, children: [T(r.title, { size: 40, bold: true, color: BROWN })] }));
    if (r.alt_title) children.push(P({ children: [T(r.alt_title, { italics: true, size: 24, color: MID })] }));
    const byline = [r.tag, r.credit].filter(Boolean).join(" — ");
    children.push(P({ spacing: { after: 240 }, children: [T(byline, { italics: true, size: 22, color: MID })] }));
    children.push(P({ spacing: { after: 120 }, children: [T("Ingredients", { size: 26, bold: true, color: BROWN })] }));
    for (const ing of r.ingredients || [])
      children.push(P({ numbering: { reference: "bullets", level: 0 }, children: [T(plain(ing), { size: 22 })] }));
    children.push(P({ spacing: { before: 240, after: 120 }, children: [T("Method", { size: 26, bold: true, color: BROWN })] }));
    (r.method || []).forEach((step, n) => children.push(numbered(n + 1, step)));
    if (r.notes) children.push(P({ spacing: { after: 180 }, children: [T(plain(r.notes), { size: 22 })] }));
    if (r.tips?.length) {
      children.push(P({ spacing: { before: 240, after: 120 }, children: [T("Chef’s Tips", { size: 26, bold: true, color: BROWN })] }));
      r.tips.forEach((tip, n) => children.push(numbered(n + 1, tip)));
    }
    children.push(brk());
    // facing photo page; fits inside this box, portrait or landscape
    children.push(...spacer(3));
    const photo = r.photoData && img(r.photoData, 150, 195);
    if (photo) children.push(P({ alignment: AlignmentType.CENTER, children: [photo] }));
    else children.push(...spacer(8), P({ alignment: AlignmentType.CENTER, children: [T("(photograph to come)", { italics: true, size: 18, color: ACCENT })] }));
    if (i < recipes.length - 1) children.push(brk());
  });

  return new Document({
    numbering: { config: [{ reference: "bullets", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", style: { paragraph: { indent: { left: 360, hanging: 200 } } } }] }] },
    sections: [{
      properties: { page: { margin: { top: convertMillimetersToTwip(22), bottom: convertMillimetersToTwip(22), left: convertMillimetersToTwip(24), right: convertMillimetersToTwip(24) } } },
      children,
    }],
  });
}

// ---------------------------------------------------------------- main

async function main() {
  const { sb, recipes } = fromSeed ? loadFromSeed() : await loadFromDatabase();
  mkdirSync(OUT, { recursive: true });
  writeFileSync(DOCX, await Packer.toBuffer(buildDocument(recipes)));
  console.log(`book docx written, ${recipes.length} recipes`);
  if (fromSeed) return;

  const conv = spawnSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", OUT, DOCX], { stdio: "inherit" });
  if (conv.status !== 0 || !existsSync(PDF)) throw new Error("LibreOffice could not make the PDF.");
  const pdf = readFileSync(PDF);

  const { data: settings, error: e1 } = await sb.from("book_settings").select("book_pdf_path").eq("id", 1).single();
  if (e1) throw e1;
  // A new unguessable name every time: old copies of the address stop working after a day.
  const path = `licina-family-recipes-${randomUUID()}.pdf`;
  const up = await sb.storage.from("book").upload(path, pdf, { contentType: "application/pdf", cacheControl: "3600" });
  if (up.error) throw up.error;
  const { error: e2 } = await sb.from("book_settings").update({ book_pdf_path: path, book_built_at: new Date().toISOString() }).eq("id", 1);
  if (e2) {
    await sb.storage.from("book").remove([path]);
    throw e2;
  }
  if (settings.book_pdf_path && settings.book_pdf_path !== path) await sb.storage.from("book").remove([settings.book_pdf_path]);
  console.log(`book PDF uploaded (${Math.round(pdf.length / 1024)} KB); the app's link now points at it`);
}

main().catch((e) => {
  console.error("Printable book stopped:", e.message || e);
  process.exit(1);
});
