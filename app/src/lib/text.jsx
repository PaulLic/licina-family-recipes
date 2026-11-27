import { Fragment } from "react";

/** Lower-case and strip accents so "visnjama" finds "Višnjama". */
export function fold(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .replace(/[‘’]/g, "'")
    .toLowerCase();
}

/** Render *emphasis* from the recipe files as <em>, everything else as plain text. */
export function Inline({ text }) {
  const parts = String(text || "").split(/\*([^*]+)\*/);
  return parts.map((p, i) => (i % 2 ? <em key={i}>{p}</em> : <Fragment key={i}>{p}</Fragment>));
}

/** Strip *markers* for plain-text uses (search, alt text). */
export function plain(s) {
  return String(s || "").replace(/\*([^*]+)\*/g, "$1");
}

/**
 * An ingredient line can carry a sub-heading:
 *   "*Marinade:*"                         -> heading only
 *   "*Confit garlic oil (makes…):* 3 …"   -> heading + item
 *   "Filling: 500g chestnut puree, …"     -> heading + item (short label, no digits)
 */
export function splitIngredient(line) {
  const em = line.match(/^\*([^*]+?):?\*:?\s*(.*)$/);
  if (em) return { heading: em[1].replace(/:$/, "").trim(), item: em[2].trim() };
  const lab = line.match(/^([A-Z][A-Za-z' ]{2,24}):\s+(.+)$/);
  if (lab && lab[1].trim().split(/\s+/).length <= 3) return { heading: lab[1].trim(), item: lab[2].trim() };
  return { heading: "", item: line };
}

export function capitalise(s) {
  s = String(s || "").trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const COURSE_PLURAL = { Main: "Mains", Dessert: "Desserts", Sauce: "Sauces", Side: "Sides", Salad: "Salads", Soup: "Soups" };
export const courseLabel = (c) => COURSE_PLURAL[c] || c;

/** The three tags Tanya uses, and how the add screen words them. */
export const TAGS = [
  { value: "Family Favourite", ask: "Family Favourite" },
  { value: "Tanya's Collection", ask: "From my cookbooks" },
  { value: "Tanya's Original", ask: "My own creation" },
];
export const tagLabel = (t) => String(t || "").replace(/'/g, "’");
