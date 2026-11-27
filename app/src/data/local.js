// Local adapter: reads the seed generated from the repository (public/seed/),
// and keeps any additions or edits in this browser's localStorage only.
// Editor mode is a development switch: add ?editor=1 to the address (?editor=0 turns it off).
import { blobToDataUrl } from "../lib/image.js";

const OVERLAY_KEY = "lfr.local.overlay";
const EDITOR_KEY = "lfr.local.editor";

function readOverlay() {
  try {
    return JSON.parse(localStorage.getItem(OVERLAY_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeOverlay(o) {
  try {
    localStorage.setItem(OVERLAY_KEY, JSON.stringify(o));
  } catch {
    throw new Error("This browser is out of room for local recipes. (Demo mode only keeps a few photos.)");
  }
}

export function createLocalAdapter() {
  const params = new URLSearchParams(location.search);
  if (params.has("editor")) {
    try {
      localStorage.setItem(EDITOR_KEY, params.get("editor") === "1" ? "1" : "0");
    } catch {
      /* ignore */
    }
  }
  const listeners = new Set();
  const isEditor = () => {
    try {
      return localStorage.getItem(EDITOR_KEY) === "1";
    } catch {
      return false;
    }
  };

  return {
    mode: "local",

    async loadBook() {
      const [recipes, library] = await Promise.all([
        fetch("seed/recipes.json").then((r) => r.json()),
        fetch("seed/library.json").then((r) => r.json()),
      ]);
      const overlay = readOverlay();
      const map = new Map(recipes.map((r) => [r.slug, r]));
      for (const [slug, r] of Object.entries(overlay)) {
        if (r === null) map.delete(slug);
        else map.set(slug, r);
      }
      return { recipes: [...map.values()], library };
    },

    async getEditor() {
      return isEditor() ? { email: "local editor (demo)" } : null;
    },

    onAuthChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },

    async signIn() {
      throw new Error("Demo mode: add ?editor=1 to the address to try editing.");
    },

    async signOut() {
      try {
        localStorage.setItem(EDITOR_KEY, "0");
      } catch {
        /* ignore */
      }
      listeners.forEach((cb) => cb(null));
    },

    async saveRecipe(recipe, photoBlob) {
      if (!isEditor()) throw new Error("Only Tanya can change the book.");
      const saved = { ...recipe, updated_at: new Date().toISOString() };
      if (photoBlob) saved.photo = await blobToDataUrl(photoBlob);
      const o = readOverlay();
      o[saved.slug] = saved;
      writeOverlay(o);
      return saved;
    },

    async deleteRecipe(slug) {
      if (!isEditor()) throw new Error("Only Tanya can change the book.");
      const o = readOverlay();
      o[slug] = null;
      writeOverlay(o);
    },
  };
}
