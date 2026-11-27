// Parsing rules for the repository's recipes/*.md and library/*.json.
// These mirror scripts/build_site.py so the app and the old site read the
// same files the same way. Kept free of file-system access so tests can use it.

const STEP_RE = /^\d+[.)]\s+(.*)$/;

/** Split "front matter" and body exactly as build_site.py does. */
export function parseRecipe(text, filename = "") {
  text = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const m = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!m) throw new Error(`No front matter in ${filename}`);
  const [, front, body] = m;

  const meta = {};
  for (const line of front.split("\n")) {
    const i = line.indexOf(":");
    const k = (i < 0 ? line : line.slice(0, i)).trim();
    let v = (i < 0 ? "" : line.slice(i + 1)).trim();
    if (!k) continue;
    if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) v = JSON.parse(v);
    meta[k] = v;
  }

  // "## Name\n\n content" sections, up to the next "## " heading.
  const sections = {};
  const re = /## ([\w][\w &'’-]*)\n\n([\s\S]*?)(?=\n## |$(?![\s\S]))/g;
  let s;
  while ((s = re.exec(body))) sections[s[1].toLowerCase()] = s[2].trim();

  const ingredients = (sections.ingredients || "")
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2).trim());

  const method = splitSteps(sections.method || "");
  const tipsRaw = sections["chef's tips"] ?? sections["chef’s tips"] ?? "";
  const tips = splitSteps(tipsRaw);

  const slug = filename.replace(/\.md$/, "") || meta.image?.replace(/^images\//, "").replace(/\.\w+$/, "");
  const hasPhoto = meta.image_status === "photo" && /\.jpe?g$/i.test(meta.image || "");

  return {
    slug,
    number: Number(meta.number) || null,
    title: meta.title || "",
    alt_title: meta.alt_title || "",
    tag: meta.tag || "",
    credit: meta.credit || "",
    cuisine: meta.cuisine || "",
    course: meta.course || "",
    ingredients,
    method: method.steps,
    // Loose paragraphs in the method ("Makes 12.") are kept as a short note.
    notes: method.paras.join(" "),
    tips: [...tips.steps, ...tips.paras],
    reference_link: meta.reference_link || "",
    date_added: meta.date_added || "",
    // The repository uses "final" and "in-progress"; the app uses final/draft.
    status: meta.status === "final" ? "final" : "draft",
    source_image: hasPhoto ? meta.image : null,
  };
}

function splitSteps(md) {
  const steps = [];
  const paras = [];
  for (let block of md.split("\n\n")) {
    block = block.trim();
    if (!block) continue;
    const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
    if (lines.every((l) => STEP_RE.test(l))) steps.push(...lines.map((l) => l.match(STEP_RE)[1]));
    else paras.push(lines.join(" "));
  }
  return { steps, paras };
}

export function slugify(s) {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * library/*.json -> list of books. Files starting with "_" are the shelf list
 * (books not yet indexed); a shelf entry whose title matches an indexed book is dropped.
 * @param {{name: string, data: any}[]} files
 */
export function parseLibrary(files) {
  const books = [];
  const shelf = [];
  for (const { name, data } of [...files].sort((a, b) => a.name.localeCompare(b.name))) {
    if (name.startsWith("_")) {
      for (const b of data.books || []) shelf.push(b);
    } else {
      books.push({
        id: name.replace(/\.json$/, ""),
        title: data.title || "",
        author: data.author || "",
        cuisine: data.cuisine || "",
        notes: data.notes || "",
        indexed: true,
        entries: (data.recipes || []).map((r) => ({
          title: r.title,
          page: r.page == null ? "" : String(r.page),
          tags: r.tags || [],
        })),
      });
    }
  }
  const have = new Set(books.map((b) => b.title.toLowerCase()));
  for (const b of shelf) {
    if (have.has((b.title || "").toLowerCase())) continue;
    books.push({
      id: slugify(b.title),
      title: b.title,
      author: b.author || "",
      cuisine: b.cuisine || "",
      notes: "",
      indexed: false,
      entries: [],
    });
  }
  return books;
}
