import { useEffect, useMemo, useRef, useState } from "react";
import { newSlug } from "../data/index.js";
import { TAGS } from "../lib/text.jsx";
import { resizePhoto } from "../lib/image.js";
import { CameraIcon } from "./Icons.jsx";

const DEFAULT_COURSES = ["Main", "Dessert", "Baking", "Sweets & Biscuits", "Sauce"];
const lines = (s) =>
  s
    .split("\n")
    .map((l) => l.trim().replace(/^(?:[-•*]\s+|\d+[.)]\s+)/, ""))
    .filter(Boolean);

export default function EditRecipe({ store, recipe, recipes, back, onSaved, onDeleted, showToast }) {
  const isNew = !recipe;
  const [f, setF] = useState(() => ({
    title: recipe?.title || "",
    alt_title: recipe?.alt_title || "",
    tag: recipe?.tag || "",
    course: recipe?.course || "",
    cuisine: recipe?.cuisine || "",
    credit: recipe?.credit || "",
    ingredients: (recipe?.ingredients || []).join("\n"),
    method: (recipe?.method || []).join("\n"),
    tips: (recipe?.tips || []).join("\n"),
    notes: recipe?.notes || "",
  }));
  const [photo, setPhoto] = useState(null); // { blob, url }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const titleRef = useRef(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const courses = useMemo(() => {
    const s = new Set([...DEFAULT_COURSES, ...recipes.map((r) => r.course).filter(Boolean)]);
    if (f.course) s.add(f.course);
    return [...s];
  }, [recipes, f.course]);
  const cuisines = useMemo(() => [...new Set(recipes.map((r) => r.cuisine).filter(Boolean))].sort(), [recipes]);

  useEffect(() => () => photo && URL.revokeObjectURL(photo.url), [photo]);

  const pickPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const blob = await resizePhoto(file);
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (x) {
      setErr(x.message);
    }
  };

  const save = async (status) => {
    setErr("");
    if (!f.title.trim()) {
      setErr("Please give the recipe a name.");
      titleRef.current?.focus();
      return;
    }
    if (status === "final" && (!lines(f.ingredients).length || !lines(f.method).length)) {
      setErr("To add it to the book it needs ingredients and method. You can save it as a draft for now.");
      return;
    }
    setBusy(true);
    try {
      const ids = isNew ? newSlug(f.title, recipes) : { slug: recipe.slug, number: recipe.number };
      const next = {
        ...(recipe || {}),
        ...ids,
        title: f.title.trim(),
        alt_title: f.alt_title.trim(),
        tag: f.tag,
        course: f.course.trim(),
        cuisine: f.cuisine.trim(),
        credit: f.credit.trim(),
        ingredients: lines(f.ingredients),
        method: lines(f.method),
        tips: lines(f.tips),
        notes: f.notes.trim(),
        status,
        date_added: recipe?.date_added || new Date().toISOString().slice(0, 10),
      };
      const saved = await store.saveRecipe(next, photo?.blob || null);
      showToast(status === "final" ? "Saved in the book." : "Saved as a draft. Only you can see it.");
      onSaved(saved, { replaceTo: "#/recipe/" + saved.slug });
    } catch (x) {
      setErr(x.message || String(x));
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete “${recipe.title}” from the book? This cannot be undone.`)) return;
    setBusy(true);
    try {
      await store.deleteRecipe(recipe.slug);
      showToast("Recipe deleted.");
      onDeleted(recipe.slug);
    } catch (x) {
      setErr(x.message || String(x));
      setBusy(false);
    }
  };

  const shownPhoto = photo?.url || recipe?.photo;

  return (
    <div className="edit">
      <header className="bar">
        <button className="link-btn" onClick={back} disabled={busy}>
          Cancel
        </button>
        <h1 className="bar-title">{isNew ? "Add a recipe" : "Edit recipe"}</h1>
        <button className="pill" onClick={() => save("draft")} disabled={busy}>
          Save as draft
        </button>
        <button className="btn btn-primary" onClick={() => save("final")} disabled={busy}>
          {isNew || recipe.status !== "final" ? "Add to the book" : "Save changes"}
        </button>
      </header>

      {err && (
        <div className="form-error" role="alert">
          {err}
        </div>
      )}

      <div className="edit-body">
        <section className="edit-main">
          <div className="edit-top">
            <div className="photo-pick">
              <label className={"photo-tile" + (shownPhoto ? " has" : "")}>
                <input type="file" accept="image/*" capture="environment" onChange={pickPhoto} className="visually-hidden" />
                {shownPhoto ? (
                  <>
                    <img src={shownPhoto} alt="Photo of the dish" />
                    <span className="photo-change">Change photo</span>
                  </>
                ) : (
                  <>
                    <CameraIcon size={30} />
                    <span>Photo of the dish</span>
                    <span className="small">Take one now or choose later</span>
                  </>
                )}
              </label>
              <label className="link-btn small choose">
                <input type="file" accept="image/*" onChange={pickPhoto} className="visually-hidden" />
                or choose from your photos
              </label>
            </div>
            <div className="names">
              <label className="field">
                Name
                <input ref={titleRef} className="title-input" value={f.title} onChange={set("title")} placeholder="e.g. Sour Cherry Pita" />
              </label>
              <label className="field">
                Also known as
                <input value={f.alt_title} onChange={set("alt_title")} placeholder="Serbian or family name (optional)" />
              </label>
            </div>
          </div>

          <div className="choice-row" role="group" aria-label="This is">
            <span className="choice-label">This is</span>
            {TAGS.map((t) => (
              <button
                key={t.value}
                type="button"
                className={"chip sm" + (f.tag === t.value ? " on" : "")}
                aria-pressed={f.tag === t.value}
                onClick={() => setF((x) => ({ ...x, tag: x.tag === t.value ? "" : t.value }))}
              >
                {t.ask}
              </button>
            ))}
          </div>
          <div className="choice-row" role="group" aria-label="Course">
            <span className="choice-label">Course</span>
            {courses.map((c) => (
              <button
                key={c}
                type="button"
                className={"chip sm" + (f.course === c ? " on" : "")}
                aria-pressed={f.course === c}
                onClick={() => setF((x) => ({ ...x, course: x.course === c ? "" : c }))}
              >
                {c}
              </button>
            ))}
          </div>
          <label className="choice-row cuisine">
            <span className="choice-label">Cuisine</span>
            <input list="cuisines" value={f.cuisine} onChange={set("cuisine")} placeholder="e.g. Serbian" />
            <datalist id="cuisines">
              {cuisines.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>

          <div className="texts">
            <label className="field grow">
              Ingredients, one per line
              <textarea value={f.ingredients} onChange={set("ingredients")} rows={12} />
            </label>
            <label className="field grow wide">
              Method, one step per line
              <textarea value={f.method} onChange={set("method")} rows={12} />
            </label>
          </div>
        </section>

        <aside className="edit-side">
          <div className="claude-card">
            <div className="claude-title">Let Claude type it</div>
            <p>
              Photograph a cookbook page, a handwritten card or a screenshot. Claude fills in the form, converts to metric and
              translates from Serbian or Cyrillic. You check it before it goes in the book.
            </p>
            <button type="button" className="btn btn-primary" disabled aria-disabled="true">
              <CameraIcon size={18} />
              Coming soon
            </button>
          </div>
          <label className="side-card field">
            <span className="label">Credit</span>
            <textarea value={f.credit} onChange={set("credit")} rows={3} placeholder="e.g. From Veliki Narodni Kuvar, translated from the Cyrillic" />
          </label>
          <label className="side-card field">
            <span className="label">Tanya’s tips, one per line</span>
            <textarea value={f.tips} onChange={set("tips")} rows={4} />
          </label>
          <label className="side-card field">
            <span className="label">Makes or serves</span>
            <input value={f.notes} onChange={set("notes")} placeholder="e.g. Makes 12." />
          </label>
          <p className="side-note">
            Saved straight away. It appears in the book for the family as soon as you add it, and in the printable book the next
            morning.
          </p>
          {!isNew && (
            <button type="button" className="link-btn danger" onClick={remove} disabled={busy}>
              Delete this recipe
            </button>
          )}
        </aside>
      </div>
    </div>
  );
}
