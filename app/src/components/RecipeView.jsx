import { useCallback, useEffect, useRef, useState } from "react";
import { Inline, splitIngredient, capitalise, plain } from "../lib/text.jsx";
import { getToken, usingSupabase } from "../data/index.js";
import { BackIcon, SunIcon, ShareIcon } from "./Icons.jsx";

const SIZE_KEY = "lfr.textSize";
const SIZES = ["A", "A+", "A++"];

function useStored(key, initial) {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(key);
      return s == null ? initial : JSON.parse(s);
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next) =>
      setV((prev) => {
        const val = typeof next === "function" ? next(prev) : next;
        try {
          localStorage.setItem(key, JSON.stringify(val));
        } catch {
          /* private mode: ticks last for this visit only */
        }
        return val;
      }),
    [key],
  );
  return [v, set];
}

/** Keeps the screen on while cooking, using the Screen Wake Lock API where the device has it. */
function useWakeLock(showToast) {
  const [on, setOn] = useState(false);
  const lock = useRef(null);
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;

  const acquire = useCallback(async () => {
    try {
      lock.current = await navigator.wakeLock.request("screen");
      lock.current.addEventListener?.("release", () => {
        lock.current = null;
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  const toggle = useCallback(async () => {
    if (on) {
      setOn(false);
      await lock.current?.release().catch(() => {});
      lock.current = null;
      return;
    }
    if (!supported) {
      showToast("This device can’t keep the screen awake from here. Turn off Auto-Lock in Settings while you cook.");
      return;
    }
    if (await acquire()) {
      setOn(true);
      showToast("Cooking mode on: the screen will stay awake.");
    } else showToast("The screen could not be kept awake. Try again, or turn off Auto-Lock in Settings.");
  }, [on, supported, acquire, showToast]);

  // The lock drops when the iPad sleeps or the app is switched away; take it again on return.
  useEffect(() => {
    if (!on) return;
    const onVis = () => {
      if (document.visibilityState === "visible" && !lock.current) acquire();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [on, acquire]);

  useEffect(() => () => lock.current?.release().catch(() => {}), []);
  return [on, toggle];
}

export default function RecipeView({ recipe: r, editor, back, go, showToast }) {
  const [size, setSize] = useStored(SIZE_KEY, 0);
  const [ticks, setTicks] = useStored("lfr.ticks." + r.slug, { i: [], s: [] });
  const [cooking, toggleCooking] = useWakeLock(showToast);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") back();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back]);

  useEffect(() => {
    document.title = `${r.title} · Licina Family Recipes`;
    return () => {
      document.title = "Licina Family Recipes";
    };
  }, [r.title]);

  const flip = (kind, k) =>
    setTicks((t) => {
      const list = t[kind] || [];
      return { ...t, [kind]: list.includes(k) ? list.filter((x) => x !== k) : [...list, k] };
    });
  const anyTicked = (ticks.i || []).length + (ticks.s || []).length > 0;

  const share = async () => {
    const token = usingSupabase ? getToken() : "";
    const path = (token ? `#/b/${token}` : "#") + `/recipe/${r.slug}`;
    const url = location.origin + location.pathname + path;
    if (navigator.share) {
      try {
        await navigator.share({ title: r.title, text: r.title, url });
        return;
      } catch (e) {
        if (e.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast("Link copied. Paste it into a message.");
    } catch {
      window.prompt("Copy this link:", url);
    }
  };

  const metaLine = [capitalise(r.credit), r.cuisine, r.course].filter(Boolean).join(" · ");

  // Ingredient lines, with sub-headings pulled out (they are not ticked).
  const ingredientRows = [];
  r.ingredients.forEach((line, k) => {
    const { heading, item } = splitIngredient(line);
    if (heading) ingredientRows.push({ type: "h", text: heading, key: "h" + k });
    if (item) ingredientRows.push({ type: "i", text: item, k, key: "i" + k });
  });

  return (
    <div className={"recipe size-" + size}>
      <header className="bar">
        <button className="link-btn back" onClick={back} aria-label="All recipes">
          <BackIcon />
          <span className="long">All recipes</span>
          <span className="short">Recipes</span>
        </button>
        <div className="spacer" />
        <button
          className={"pill" + (cooking ? " pill-on" : "")}
          onClick={toggleCooking}
          aria-pressed={cooking}
          aria-label={cooking ? "Cooking mode on: screen stays awake. Tap to turn off." : "Cooking mode: keep the screen awake"}
        >
          <SunIcon />
          <span className="long">{cooking ? "Cooking mode on: screen stays awake" : "Cooking mode"}</span>
          <span className="short">{cooking ? "Awake" : "Cook"}</span>
        </button>
        <button
          className="pill size-btn"
          onClick={() => setSize((s) => (s + 1) % 3)}
          aria-label={`Text size ${SIZES[size]}. Tap to change.`}
        >
          {SIZES[size]}
        </button>
        <button className="pill" onClick={share} aria-label="Share this recipe">
          <ShareIcon />
          <span className="long">Share</span>
        </button>
        {editor && (
          <a className="pill" href={"#/edit/" + r.slug} onClick={(e) => (e.preventDefault(), go("/edit/" + r.slug))} aria-label="Edit this recipe">
            Edit
          </a>
        )}
      </header>

      <div className="recipe-body">
        <aside className="recipe-side">
          {r.photo && <img className="hero" src={r.photo} alt={`${plain(r.title)}`} />}
          <div className="titles">
            <h1>{r.title}</h1>
            {r.alt_title && <div className="alt">{r.alt_title}</div>}
            {metaLine && <div className="meta">{metaLine}</div>}
            {r.status === "draft" && <div className="badge">Draft: only Tanya can see this</div>}
          </div>
          <section className="ingredients" aria-labelledby="ing-h">
            <div className="label-row">
              <h2 id="ing-h" className="label">
                Ingredients
              </h2>
              {anyTicked ? (
                <button className="link-btn small" onClick={() => setTicks({ i: [], s: [] })}>
                  Clear ticks
                </button>
              ) : (
                <div className="hint">Tap to tick off</div>
              )}
            </div>
            <ul>
              {ingredientRows.map((row) =>
                row.type === "h" ? (
                  <li key={row.key} className="ing-head">
                    {row.text}
                  </li>
                ) : (
                  <li key={row.key}>
                    <button
                      className={"ing" + (ticks.i?.includes(row.k) ? " done" : "")}
                      aria-pressed={!!ticks.i?.includes(row.k)}
                      onClick={() => flip("i", row.k)}
                    >
                      <span className="box" aria-hidden="true">
                        {ticks.i?.includes(row.k) ? "✓" : ""}
                      </span>
                      <span className="txt">
                        <Inline text={row.text} />
                      </span>
                    </button>
                  </li>
                ),
              )}
            </ul>
          </section>
        </aside>

        <main className="recipe-main">
          <h2 className="label">Method</h2>
          {r.notes && <p className="notes">{r.notes}</p>}
          <ol className="steps">
            {r.method.map((s, k) => {
              const done = ticks.s?.includes(k);
              return (
                <li key={k}>
                  <button className={"step" + (done ? " done" : "")} aria-pressed={!!done} onClick={() => flip("s", k)}>
                    <span className="num" aria-hidden="true">
                      {done ? "✓" : k + 1}
                    </span>
                    <span className="visually-hidden">Step {k + 1}. </span>
                    <span className="txt">
                      <Inline text={s} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {r.tips?.length > 0 && (
            <section className="tips">
              <h2 className="tips-label">{r.tips.length === 1 ? "Tanya’s tip" : "Tanya’s tips"}</h2>
              {r.tips.length === 1 ? (
                <p>
                  <Inline text={r.tips[0]} />
                </p>
              ) : (
                <ul>
                  {r.tips.map((t, k) => (
                    <li key={k}>
                      <Inline text={t} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
