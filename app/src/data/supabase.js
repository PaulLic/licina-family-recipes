// Supabase adapter: the real shared book. See supabase/schema.sql for the rules.
//  - Family members read through get_book(token): no sign-in, but the secret book link is needed.
//  - Tanya signs in with an emailed magic link; the database lets her edit only because her
//    email is in the editors table. The browser only ever holds the public "anon" key.
import { createClient } from "@supabase/supabase-js";
import { NeedLinkError } from "./index.js";

const COLUMNS = [
  "slug", "number", "title", "alt_title", "tag", "credit", "cuisine", "course",
  "ingredients", "method", "tips", "notes", "reference_link", "status", "photo_path", "date_added",
];

export function createSupabaseAdapter() {
  // Use only the origin: a Project URL pasted with a path (e.g. ".../rest/v1/") breaks sign-in.
  const url = new URL(import.meta.env.VITE_SUPABASE_URL.trim()).origin;
  const sb = createClient(url, import.meta.env.VITE_SUPABASE_ANON_KEY.trim(), {
    // Implicit, not PKCE: the emailed link then signs Tanya in whichever browser opens it
    // (Mail on an iPad may open it somewhere other than where she asked for it).
    auth: { flowType: "implicit", detectSessionInUrl: true, persistSession: true, autoRefreshToken: true },
  });
  // If the emailed link failed (expired, already used), Supabase says why in the address.
  const authError = readAuthError();
  const photoUrl = (path) => (path ? sb.storage.from("photos").getPublicUrl(path).data.publicUrl : null);
  const toApp = (row) => ({ ...row, photo: photoUrl(row.photo_path) });

  let editorCache;
  async function getEditor() {
    const { data } = await sb.auth.getSession();
    const email = data.session?.user?.email;
    if (!email) return null;
    if (editorCache?.email === email) return editorCache;
    const { data: ok, error } = await sb.rpc("is_editor");
    editorCache = !error && ok ? { email } : null;
    return editorCache;
  }

  return {
    mode: "supabase",
    authError,

    async loadBook(token) {
      // One call for everyone. The database decides what comes back: readers with the
      // right token get the final recipes; Tanya, signed in, also gets her drafts and
      // the family link's token (so she can copy the link to share it).
      const editor = await getEditor();
      // Open to everyone since 28 Nov 2026 (Paul Licina); the database decides.
      const { data, error } = await sb.rpc("get_book", { token: token || null });
      if (error) throw error;
      if (!data) throw new NeedLinkError();
      return {
        recipes: (data.recipes || []).map(toApp),
        library: data.library || [],
        pdf: data.book_pdf_path ? sb.storage.from("book").getPublicUrl(data.book_pdf_path).data.publicUrl : null,
        familyToken: data.family_token || null,
      };
    },

    getEditor,

    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange(() => {
        editorCache = undefined;
        // Defer: supabase-js warns against awaiting its own calls inside this callback.
        setTimeout(() => getEditor().then(cb), 0);
      });
      return () => data.subscription.unsubscribe();
    },

    async signIn(email) {
      const { error } = await sb.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        // Tanya's account is created once by the owner; nobody else can sign up from here.
        options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname },
      });
      if (error) throw error;
    },

    async verifyCode(email, code) {
      const { error } = await sb.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: code.replace(/\s+/g, ""),
        type: "email",
      });
      if (error) throw error;
    },

    async signOut() {
      await sb.auth.signOut();
      editorCache = null;
    },

    async saveRecipe(recipe, photoBlob) {
      const row = Object.fromEntries(COLUMNS.map((k) => [k, recipe[k] ?? null]));
      const oldPath = recipe.photo_path || null;
      if (photoBlob) {
        // Unguessable file name: the bucket is publicly readable but cannot be listed.
        const path = `${recipe.slug}-${crypto.randomUUID()}.jpg`;
        const up = await sb.storage.from("photos").upload(path, photoBlob, {
          contentType: "image/jpeg",
          cacheControl: "31536000",
        });
        if (up.error) throw up.error;
        row.photo_path = path;
      }
      const { data, error } = await sb.from("recipes").upsert(row).select(COLUMNS.join(",")).single();
      if (error) throw error;
      if (photoBlob && oldPath && oldPath !== row.photo_path) await sb.storage.from("photos").remove([oldPath]);
      return toApp(data);
    },

    async deleteRecipe(slug) {
      const { data, error } = await sb.from("recipes").delete().eq("slug", slug).select("photo_path");
      if (error) throw error;
      const paths = (data || []).map((r) => r.photo_path).filter(Boolean);
      if (paths.length) await sb.storage.from("photos").remove(paths);
    },
  };
}

function readAuthError() {
  const params = new URLSearchParams(location.hash.replace(/^#/, "") + "&" + location.search.replace(/^\?/, ""));
  const msg = params.get("error_description") || params.get("error");
  if (!msg) return null;
  history.replaceState(null, "", location.pathname + "#/signin");
  return params.get("error_code") === "otp_expired"
    ? "That sign-in link had expired or was already used. Please ask for a new one."
    : msg.replace(/\+/g, " ");
}
