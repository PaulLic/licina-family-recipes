import { useEffect, useState } from "react";
import { fold } from "../lib/text.jsx";
import { searchLibrary } from "./Home.jsx";
import { BackIcon, SearchIcon } from "./Icons.jsx";

export default function Cookbooks({ library, back }) {
  const [q, setQ] = useState("");
  const words = fold(q).split(/\s+/).filter(Boolean);
  const hits = searchLibrary(library, words);
  const indexed = library.filter((b) => b.indexed);
  const shelf = library.filter((b) => !b.indexed);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && back();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back]);

  return (
    <div className="cookbooks">
      <header className="bar">
        <button className="link-btn back" onClick={back}>
          <BackIcon />
          <span>All recipes</span>
        </button>
        <h1 className="bar-title">Tanya’s cookbooks</h1>
        <div className="bar-pad" />
      </header>
      <div className="page">
        <label className="search">
          <SearchIcon />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Which book has… (e.g. chicken mushroom)"
            aria-label="Search Tanya’s cookbooks"
          />
        </label>
        {words.length > 0 ? (
          <>
            <h2 className="page-h">{hits.length} found</h2>
            <ul className="hit-list">
              {hits.slice(0, 200).map((h, i) => (
                <li key={i}>
                  <span className="hit-title">{h.title}</span>
                  <span className="hit-where">
                    {h.book}
                    {h.page ? `, p. ${h.page}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <h2 className="page-h">Indexed: search inside these</h2>
            <ul className="book-list">
              {indexed.map((b) => (
                <li key={b.id}>
                  <span className="hit-title">{b.title}</span>
                  <span className="hit-where">
                    {[b.author, b.cuisine, `${b.entries.length} recipes`].filter(Boolean).join(" · ")}
                  </span>
                </li>
              ))}
            </ul>
            <h2 className="page-h">On the shelf, not yet indexed</h2>
            <ul className="book-list">
              {shelf.map((b) => (
                <li key={b.id}>
                  <span className="hit-title">{b.title}</span>
                  <span className="hit-where">{[b.author, b.cuisine].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
