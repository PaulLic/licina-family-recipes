// The one place the app gets and saves recipes.
// Two interchangeable adapters with the same shape:
//   local    - seed files built from the repository + changes kept in this browser (development, demo)
//   supabase - the real shared book; chosen automatically when VITE_SUPABASE_URL is set
//
// Adapter shape:
//   mode                      "local" | "supabase"
//   loadBook(token)           -> { recipes, library, pdf?, familyToken? }
//                                (throws NeedLinkError when the secret link is missing or wrong)
//                                pdf: address of the printable book, if one has been made
//                                familyToken: only for Tanya, to copy the family link
//   getEditor()               -> { email } | null       (signed in AND allowed to edit)
//   onAuthChange(cb)          -> unsubscribe function
//   signIn(email), signOut()
//   saveRecipe(recipe, photoBlob | null) -> saved recipe
//   deleteRecipe(slug)

export class NeedLinkError extends Error {
  constructor() {
    super("This recipe book opens from its private link.");
    this.code = "NEED_LINK";
  }
}

const TOKEN_KEY = "lfr.bookToken";

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode: the link still works for this visit */
  }
}

export const usingSupabase = Boolean(import.meta.env.VITE_SUPABASE_URL);

let adapterPromise;
export function getStore() {
  if (!adapterPromise) {
    adapterPromise = usingSupabase
      ? import("./supabase.js").then((m) => m.createSupabaseAdapter())
      : import("./local.js").then((m) => m.createLocalAdapter());
  }
  return adapterPromise;
}

/** Next number and a slug like "016-sour-cherry-pita" for a new recipe. */
export function newSlug(title, recipes) {
  const next = Math.max(0, ...recipes.map((r) => Number(r.number) || 0)) + 1;
  const base = String(title)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return { number: next, slug: `${String(next).padStart(3, "0")}-${base || "recipe"}` };
}
