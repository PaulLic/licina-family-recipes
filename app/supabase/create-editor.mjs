#!/usr/bin/env node
// Creates Tanya's sign-in (email already confirmed, no password: she signs in by emailed
// magic link) and lists her email in public.editors. Safe to run again.
// Run by the GitHub workflow "Recipes: database setup" (action: create-editor) with
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and EDITOR_EMAIL (from the TANYA_EMAIL secret).
// The address is never printed: the repository is public, and so are its workflow logs.
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL: rawUrl, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
// Keep only https://<ref>.supabase.co, whatever was pasted (a trailing slash or path breaks sign-in calls).
const url = rawUrl ? new URL(rawUrl.trim()).origin : "";
if (rawUrl && rawUrl.trim().replace(/\/+$/, "") !== url) console.log("Note: SUPABASE_URL had extra text after the address; using the address only.");
const email = (process.env.EDITOR_EMAIL || "").trim().toLowerCase();
if (!url || !key) {
  console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (repository secrets).");
  process.exit(1);
}
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("The TANYA_EMAIL secret is missing or is not an email address.");
  process.exit(1);
}

const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const { error: createError } = await sb.auth.admin.createUser({ email, email_confirm: true });
if (createError) {
  const exists = createError.code === "email_exists" || /already (been )?registered|already exists/i.test(createError.message);
  if (!exists) {
    console.error("::error::Could not create the sign-in:", createError.status || "", createError.code || "", (createError.message || "").replace(/[^\s@]+@[^\s@]+/g, "<email>"));
    process.exit(1);
  }
  console.log("Tanya's sign-in already existed; left as it is.");
} else {
  console.log("Tanya's sign-in created (email confirmed, magic link only).");
}

const { error: editorError } = await sb.from("editors").upsert({ email });
if (editorError) {
  console.error("::error::Could not add her to the editors table:", editorError.code || "error", (editorError.message || "").replace(/[^\s@]+@[^\s@]+/g, "<email>"), "(has the schema action run?)");
  process.exit(1);
}
console.log("Tanya is listed as the editor.");
