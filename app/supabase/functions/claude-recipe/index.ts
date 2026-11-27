// claude-recipe: lets Tanya's Claude add or change a recipe (and its photo) in the book.
// How to call it: see ../../CLAUDE-WRITE.md.
//
// POST, with header  x-recipe-key: <CLAUDE_RECIPE_KEY>  and either
//   multipart/form-data:  recipe=<JSON file or text>  and optionally  photo=<image file>
//   application/json:     { ...recipe fields, "photo_base64"?: "..." }
// Answers JSON: { ok, slug, status, path: "#/recipe/<slug>", photo?: { bytes, sha256 } }.
//
// Runs with the service role (set by Supabase), so it checks everything itself.
// Deployed with JWT checking off: the shared key below is the only way in.
import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const TAGS = ["", "Family Favourite", "Tanya's Collection", "Tanya's Original"];
const TEXT_FIELDS: Record<string, number> = {
  title: 200, alt_title: 200, tag: 40, credit: 300, cuisine: 60, course: 60, notes: 1000, reference_link: 500,
};
const LIST_FIELDS: Record<string, number> = { ingredients: 80, method: 60, tips: 30 };
const MAX_PHOTO = 5 * 1024 * 1024;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8" } });

class Bad extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const enc = new TextEncoder();
async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Constant-time comparison: compare SHA-256 digests byte by byte without stopping early. */
async function sameKey(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(enc.encode(given)), sha256(enc.encode(expected))]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function photoType(b: Uint8Array): { ext: string; mime: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", mime: "image/png" };
  return null;
}

function slugBase(title: string): string {
  return title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "recipe";
}

/** Checks the fields that were sent and returns only the known ones, cleaned. */
function clean(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, max] of Object.entries(TEXT_FIELDS)) {
    if (input[k] === undefined) continue;
    if (typeof input[k] !== "string") throw new Bad(400, `${k} must be text`);
    const v = (input[k] as string).trim();
    if (v.length > max) throw new Bad(400, `${k} is longer than ${max} characters`);
    out[k] = v;
  }
  for (const [k, max] of Object.entries(LIST_FIELDS)) {
    if (input[k] === undefined) continue;
    const v = input[k];
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Bad(400, `${k} must be a list of text lines`);
    const lines = (v as string[]).map((x) => x.trim()).filter(Boolean);
    if (lines.length > max) throw new Bad(400, `${k} has more than ${max} lines`);
    if (lines.some((x) => x.length > 2000)) throw new Bad(400, `a line in ${k} is too long`);
    out[k] = lines;
  }
  if (out.tag !== undefined && !TAGS.includes(out.tag as string))
    throw new Bad(400, `tag must be one of: ${TAGS.filter(Boolean).join(", ")} (or empty)`);
  if (out.reference_link && !/^https?:\/\//i.test(out.reference_link as string))
    throw new Bad(400, "reference_link must start with http:// or https://");
  if (input.status !== undefined) {
    if (input.status !== "final" && input.status !== "draft") throw new Bad(400, 'status must be "final" or "draft"');
    out.status = input.status;
  }
  return out;
}

async function readRequest(req: Request): Promise<{ fields: Record<string, unknown>; photo: Uint8Array | null }> {
  const type = req.headers.get("content-type") || "";
  if (type.startsWith("multipart/form-data")) {
    const form = await req.formData();
    const raw = form.get("recipe");
    const text = raw instanceof File ? await raw.text() : typeof raw === "string" ? raw : null;
    if (!text) throw new Bad(400, "multipart needs a 'recipe' part holding the recipe JSON");
    let fields;
    try {
      fields = JSON.parse(text);
    } catch {
      throw new Bad(400, "the 'recipe' part is not valid JSON");
    }
    const p = form.get("photo");
    const photo = p instanceof File ? new Uint8Array(await p.arrayBuffer()) : null;
    return { fields, photo };
  }
  if (type.startsWith("application/json")) {
    let body;
    try {
      body = await req.json();
    } catch {
      throw new Bad(400, "the body is not valid JSON");
    }
    let photo: Uint8Array | null = null;
    if (typeof body.photo_base64 === "string" && body.photo_base64) {
      try {
        const bin = atob(body.photo_base64.replace(/^data:[^,]*,/, "").replace(/\s+/g, ""));
        photo = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      } catch {
        throw new Bad(400, "photo_base64 is not valid base64");
      }
    }
    delete body.photo_base64;
    return { fields: body, photo };
  }
  throw new Bad(415, "send multipart/form-data or application/json");
}

Deno.serve(async (req) => {
  try {
    if (req.method !== "POST") throw new Bad(405, "POST only");
    const expected = Deno.env.get("CLAUDE_RECIPE_KEY") || "";
    if (expected.length < 32) throw new Bad(503, "CLAUDE_RECIPE_KEY is not set up");
    if (!(await sameKey(req.headers.get("x-recipe-key") || "", expected))) throw new Bad(401, "wrong or missing x-recipe-key");

    const { fields: input, photo } = await readRequest(req);
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Bad(400, "the recipe must be a JSON object");
    const fields = clean(input as Record<string, unknown>);

    let kind: { ext: string; mime: string } | null = null;
    if (photo) {
      if (photo.length > MAX_PHOTO) throw new Bad(413, "the photo is larger than 5 MB; shrink it first");
      kind = photoType(photo);
      if (!kind) throw new Bad(400, "the photo must be a JPEG or PNG file (the printable book cannot use other kinds)");
    }

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Existing recipe (change it) or a new one.
    let slug = typeof input.slug === "string" ? input.slug.trim() : "";
    let existing: Record<string, unknown> | null = null;
    if (slug) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Bad(400, "slug is not valid");
      const { data, error } = await sb.from("recipes").select("*").eq("slug", slug).maybeSingle();
      if (error) throw error;
      if (!data) throw new Bad(404, `no recipe with slug ${slug}; leave slug out to add a new recipe`);
      existing = data;
    } else {
      if (!fields.title) throw new Bad(400, "title is needed for a new recipe");
      const { data: same, error: e1 } = await sb.from("recipes").select("slug").ilike("title", (fields.title as string).replace(/[%_\\]/g, "\\$&")).limit(1);
      if (e1) throw e1;
      if (same?.length && input.new !== true)
        throw new Bad(409, `a recipe called this already exists (slug ${same[0].slug}); send that slug to change it, or "new": true to add another`);
      const { data: top, error: e2 } = await sb.from("recipes").select("number").order("number", { ascending: false, nullsFirst: false }).limit(1);
      if (e2) throw e2;
      const number = ((top?.[0]?.number as number) || 0) + 1;
      slug = `${String(number).padStart(3, "0")}-${slugBase(fields.title as string)}`;
      fields.number = number;
    }

    const row = { ...(existing || { status: "draft" }), ...fields, slug, updated_by: "claude" };
    if (row.status === "final") {
      if (!(row.ingredients as string[] | undefined)?.length || !(row.method as string[] | undefined)?.length)
        throw new Bad(400, "a final recipe needs ingredients and method; send status \"draft\" to save it unfinished");
    }

    // Photo first, under an unguessable name; the old one is removed once the recipe points at the new one.
    const oldPhoto = (existing?.photo_path as string) || null;
    let photoInfo: { bytes: number; sha256: string } | undefined;
    if (photo && kind) {
      const path = `${slug}-${crypto.randomUUID()}.${kind.ext}`;
      const up = await sb.storage.from("photos").upload(path, photo, { contentType: kind.mime, cacheControl: "31536000" });
      if (up.error) throw up.error;
      row.photo_path = path;
      photoInfo = { bytes: photo.length, sha256: hex(await sha256(photo)) };
    }

    delete (row as Record<string, unknown>).created_at;
    delete (row as Record<string, unknown>).updated_at;
    const { data: saved, error } = await sb.from("recipes").upsert(row).select("slug,title,status,number,photo_path").single();
    if (error) {
      if (photoInfo) await sb.storage.from("photos").remove([row.photo_path as string]);
      throw error;
    }
    if (photoInfo && oldPhoto && oldPhoto !== saved.photo_path) await sb.storage.from("photos").remove([oldPhoto]);

    return json(existing ? 200 : 201, {
      ok: true,
      action: existing ? "changed" : "added",
      slug: saved.slug,
      number: saved.number,
      title: saved.title,
      status: saved.status,
      path: `#/recipe/${saved.slug}`,
      has_photo: Boolean(saved.photo_path),
      ...(photoInfo ? { photo: photoInfo } : {}),
    });
  } catch (e) {
    if (e instanceof Bad) return json(e.status, { ok: false, error: e.message });
    console.error("claude-recipe failed:", e instanceof Error ? e.message : e);
    return json(500, { ok: false, error: "the book could not be saved; try again later" });
  }
});
