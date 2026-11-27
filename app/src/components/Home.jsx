import { useEffect, useMemo, useState } from "react";
import { fold, courseLabel, TAGS, tagLabel, plain } from "../lib/text.jsx";
import { SearchIcon, PlusIcon, CameraIcon } from "./Icons.jsx";

const COURSE_ORDER = ["Main", "Dessert", "Baking", "Sweets & Biscuits", "Sauce"];

function buildChips(recipes) {
  const courses = [...new Set(recipes.map((r) => r.course).filter(Boolean))].sort((a, b) => {
    const ia = COURSE_ORDER.indexOf(a);
    const ib = COURSE_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
  });
  const count = {};
  for (const r of recipes) if (r.cuisine) count[r.cuisine] = (count[r.cuisine] || 0) + 1;
  // Cuisines with three or more recipes get a chip (keeps the row short); the rest are a search away.
  const cuisines = Object.keys(count)
    .filter((c) => count[c] >= 3)
    .sort((a, b) => count[b] - count[a] || a.localeCompare(b));
  return [
    { key: "All", label: "All", test: () => true, group: "all" },
    ...courses.map((c) => ({ key: "course:" + c, label: courseLabel(c), test: (r) => r.course === c, group: "course" })),
    ...cuisines.map((c) => ({ key: "cuisine:" + c, label: c, test: (r) => r.cuisine === c, group: "cuisine" })),
    ...TAGS.map((t) => ({ key: "tag:" + t.value, label: tagLabel(t.value), test: (r) => r.tag === t.value, group: "tag" })),
  ];
}

export function searchRecipes(recipes, words) {
  if (!words.length) return recipes;
  return recipes.filter((r) => {
    const hay = fold([r.title, r.alt_title, r.cuisine, r.course, r.tag, plain(r.ingredients.join(" "))].join(" "));
    return words.every((w) => hay.includes(w));
  });
}

export function searchLibrary(library, words) {
  if (!words.length) return [];
  const out = [];
  for (const b of library) {
    for (const e of b.entries || []) {
      const hay = fold([e.title, (e.tags || []).join(" "), b.cuisine, b.title, b.author].join(" "));
      if (words.every((w) => hay.includes(w))) out.push({ ...e, book: b.title });
    }
  }
  const titleHit = (e) => words.every((w) => fold(e.title).includes(w));
  return out.sort((a, b) => titleHit(b) - titleHit(a));
}

/** The link the family open once (#/b/<token>); after that their device remembers it. */
async function copyFamilyLink(token, showToast) {
  const link = location.origin + location.pathname + "#/b/" + token;
  try {
    await navigator.clipboard.writeText(link);
    showToast("Family link copied. Send it only to family.");
  } catch {
    window.prompt("Copy the family link:", link);
  }
}

function byNewest(a, b) {
  return String(b.date_added || "").localeCompare(String(a.date_added || "")) || (b.number || 0) - (a.number || 0);
}

function useNarrow(px) {
  const q = `(max-width: ${px}px)`;
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [q]);
  return narrow;
}

export default function Home({ recipes, library, editor, query, setQuery, filter, setFilter, go, supabase, pdf, familyToken, showToast }) {
  const chips = useMemo(() => buildChips(recipes), [recipes]);
  const chip = chips.find((c) => c.key === filter) || chips[0];
  const words = fold(query).split(/\s+/).filter(Boolean);
  const list = useMemo(
    () => searchRecipes(recipes.filter(chip.test), words).sort(byNewest),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recipes, chip, query],
  );
  const bookHits = useMemo(() => searchLibrary(library, words), [library, query]); // eslint-disable-line react-hooks/exhaustive-deps
  const [showAllBooks, setShowAllBooks] = useState(false);
  const indexed = library.filter((b) => b.indexed).length;
  const narrow = useNarrow(600);
  const placeholder = narrow ? "Recipes, ingredients, cookbooks" : "Search recipes, ingredients or Tanya’s cookbooks";

  const heading = words.length
    ? `Recipes with “${query.trim()}”${chip.key === "All" ? "" : " in " + chip.label}`
    : chip.key === "All"
      ? "Recently added"
      : chip.label;

  const open = (e, slug) => {
    e.preventDefault();
    go("/recipe/" + slug);
  };

  return (
    <div className="home">
      <header className="home-header">
        <div className="brand">
          <h1>Licina Family Recipes</h1>
          <div className="sub">From Tatjana’s kitchen</div>
        </div>
        <label className="search">
          <SearchIcon />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label="Search recipes, ingredients or Tanya’s cookbooks"
            enterKeyHint="search"
          />
        </label>
        {editor && (
          <a className="btn btn-primary add-btn" href="#/add" onClick={(e) => (e.preventDefault(), go("/add"))}>
            <PlusIcon />
            <span>Add a recipe</span>
          </a>
        )}
      </header>

      <nav className="filters" aria-label="Filter recipes">
        <div className="chips">
          {chips.map((c, i) => (
            <button
              key={c.key}
              className={"chip" + (c.key === chip.key ? " on" : "") + (i > 0 && chips[i - 1].group !== c.group ? " gap" : "")}
              aria-pressed={c.key === chip.key}
              onClick={() => setFilter(c.key)}
            >
              {c.label}
            </button>
          ))}
        </div>
        <div className="nav-links">
          <a className="books-link" href="#/cookbooks" onClick={(e) => (e.preventDefault(), go("/cookbooks"))}>
            Tanya’s cookbooks ({indexed} indexed)
          </a>
          {pdf && (
            <a className="books-link" href={pdf} target="_blank" rel="noopener noreferrer">
              Printable book (PDF)
            </a>
          )}
        </div>
      </nav>

      <div className="section-head">
        <h2>{heading}</h2>
        <div className="count">
          {list.length} {list.length === 1 ? "recipe" : "recipes"}
        </div>
      </div>

      {list.length > 0 ? (
        <ul className="grid">
          {list.map((r) => (
            <li key={r.slug}>
              <a className="card" href={"#/recipe/" + r.slug} onClick={(e) => open(e, r.slug)}>
                {r.photo ? (
                  <img className="card-img" src={r.photo} alt="" loading="lazy" />
                ) : (
                  <div className="card-img no-photo">
                    <CameraIcon />
                    <span>Photo to come</span>
                  </div>
                )}
                <div className="card-body">
                  <div className="card-title">{r.title}</div>
                  <div className="card-meta">
                    {[r.cuisine, r.course].filter(Boolean).join(" · ")}
                    {r.status === "draft" && <span className="badge">Draft</span>}
                  </div>
                </div>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">
          {words.length ? "No family recipes match yet." : "No recipes here yet."}
          {words.length > 0 && bookHits.length > 0 && " Tanya’s cookbooks have some below."}
        </p>
      )}

      {words.length > 0 && (
        <section className="book-hits" aria-labelledby="book-hits-h">
          <div className="section-head">
            <h2 id="book-hits-h">In Tanya’s cookbooks</h2>
            <div className="count">{bookHits.length} found</div>
          </div>
          {bookHits.length === 0 ? (
            <p className="empty">Nothing in the indexed cookbooks for that.</p>
          ) : (
            <ul className="hit-list">
              {(showAllBooks ? bookHits : bookHits.slice(0, 12)).map((h, i) => (
                <li key={i}>
                  <span className="hit-title">{h.title}</span>
                  <span className="hit-where">
                    {h.book}
                    {h.page ? `, p. ${h.page}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!showAllBooks && bookHits.length > 12 && (
            <button className="btn" onClick={() => setShowAllBooks(true)}>
              Show all {bookHits.length}
            </button>
          )}
        </section>
      )}

      <footer className="home-foot">
        {supabase ? (
          editor ? (
            <span className="foot-row">
              <a href="#/signin">Signed in as {editor.email}</a>
              {familyToken && (
                <button className="link-btn" onClick={() => copyFamilyLink(familyToken, showToast)}>
                  Copy the family link
                </button>
              )}
            </span>
          ) : (
            <a href="#/signin">Tanya’s sign-in</a>
          )
        ) : editor ? (
          <span>Demo mode, editing on (this browser only). <a href="?editor=0">Turn off</a></span>
        ) : (
          <span>Demo mode</span>
        )}
      </footer>
    </div>
  );
}
