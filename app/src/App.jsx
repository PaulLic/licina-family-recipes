import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getStore, getToken, setToken, usingSupabase } from "./data/index.js";
import Home from "./components/Home.jsx";
import RecipeView from "./components/RecipeView.jsx";
import EditRecipe from "./components/EditRecipe.jsx";
import Cookbooks from "./components/Cookbooks.jsx";
import SignIn from "./components/SignIn.jsx";
import { Message } from "./components/Message.jsx";

function parseHash(hash) {
  const parts = decodeURIComponent(hash.replace(/^#\/?/, "")).split("/").filter(Boolean);
  const [a, b] = parts;
  if (a === "recipe" && b) return { name: "recipe", slug: b };
  if (a === "edit" && b) return { name: "edit", slug: b };
  if (a === "add") return { name: "add" };
  if (a === "cookbooks") return { name: "cookbooks" };
  if (a === "signin") return { name: "signin" };
  if (a === "b" && b) return { name: "token", token: b, rest: parts.slice(2).join("/") };
  return { name: "home" };
}

export default function App() {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  const [store, setStore] = useState(null);
  const [book, setBook] = useState(null);
  const [state, setState] = useState("loading"); // loading | ready | needLink | error
  const [error, setError] = useState("");
  const [editor, setEditor] = useState(null);
  const [toast, setToast] = useState("");

  // Home screen state lives here so it survives opening a recipe and coming back.
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("All");
  const homeScroll = useRef(0);
  const depth = useRef(0); // how many screens deep we are inside the app (for the back button)
  const pushing = useRef(false);
  const prevRoute = useRef(route);

  // A shared link #/b/<token>/recipe/<slug>: remember the token, then show the rest.
  useEffect(() => {
    if (route.name === "token") {
      setToken(route.token);
      if (store) load(store);
      location.replace("#/" + route.rest);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  useEffect(() => {
    const onHash = () => {
      if (prevRoute.current.name === "home") homeScroll.current = window.scrollY;
      depth.current = pushing.current ? depth.current + 1 : Math.max(0, depth.current - 1);
      pushing.current = false;
      const next = parseHash(location.hash);
      prevRoute.current = next;
      setRoute(next);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useLayoutEffect(() => {
    if (route.name === "home") window.scrollTo(0, homeScroll.current);
    else window.scrollTo(0, 0);
  }, [route.name, route.slug, state]);

  const go = useCallback((path) => {
    if (location.hash === "#" + path) return;
    pushing.current = true;
    location.hash = path;
  }, []);

  const back = useCallback(() => {
    if (depth.current > 0) history.back();
    else location.replace("#/");
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(showToast.t);
    showToast.t = setTimeout(() => setToast(""), 4000);
  }, []);

  const load = useCallback(async (s) => {
    try {
      const data = await s.loadBook(getToken());
      setBook(data);
      setState("ready");
    } catch (e) {
      if (e.code === "NEED_LINK") setState("needLink");
      else {
        setError(e.message || String(e));
        setState("error");
      }
    }
  }, []);

  useEffect(() => {
    let off = () => {};
    getStore().then(async (s) => {
      setStore(s);
      if (s.authError) setRoute({ name: "signin" });
      setEditor(await s.getEditor());
      off = s.onAuthChange((ed) => {
        setEditor(ed);
        load(s);
      });
      load(s);
    }).catch((e) => {
      // A broken setting (wrong database address or key) must show a message, not hang.
      setError(e.message || String(e));
      setState("error");
    });
    return () => off();
  }, [load]);

  const recipes = useMemo(() => {
    const all = book?.recipes || [];
    return editor ? all : all.filter((r) => r.status === "final");
  }, [book, editor]);

  const onSaved = useCallback(
    (saved, { replaceTo } = {}) => {
      setBook((b) => ({ ...b, recipes: [...b.recipes.filter((r) => r.slug !== saved.slug), saved] }));
      if (replaceTo) location.replace(replaceTo);
    },
    [],
  );

  const onDeleted = useCallback((slug) => {
    setBook((b) => ({ ...b, recipes: b.recipes.filter((r) => r.slug !== slug) }));
    depth.current = 0;
    location.replace("#/");
  }, []);

  let screen;
  if (route.name === "token" || state === "loading") {
    screen = <Message title="Opening the book…" />;
  } else if (route.name === "signin") {
    screen = <SignIn store={store} editor={editor} back={back} showToast={showToast} />;
  } else if (state === "needLink") {
    screen = (
      <Message title="This recipe book is private">
        <p>Please open it from the link the family shared with you. After that, this device remembers it.</p>
        <p>
          <a href="#/signin">Tanya’s sign-in</a>
        </p>
      </Message>
    );
  } else if (state === "error") {
    screen = (
      <Message title="The book could not be opened">
        <p>Please check the internet connection and try again.</p>
        <p className="muted small">{error}</p>
        <button className="btn" onClick={() => location.reload()}>
          Try again
        </button>
      </Message>
    );
  } else if (route.name === "recipe") {
    const r = recipes.find((x) => x.slug === route.slug);
    screen = r ? (
      <RecipeView key={r.slug} recipe={r} editor={editor} back={back} go={go} showToast={showToast} />
    ) : (
      <Message title="Recipe not found">
        <button className="btn" onClick={() => location.replace("#/")}>
          All recipes
        </button>
      </Message>
    );
  } else if (route.name === "add" || route.name === "edit") {
    const r = route.name === "edit" ? recipes.find((x) => x.slug === route.slug) : null;
    screen = !editor ? (
      <Message title="Only Tanya can add or change recipes">
        <p>
          <a href="#/signin">Sign in</a> first.
        </p>
      </Message>
    ) : route.name === "edit" && !r ? (
      <Message title="Recipe not found" />
    ) : (
      <EditRecipe
        key={route.slug || "new"}
        store={store}
        recipe={r}
        recipes={book.recipes}
        back={back}
        onSaved={onSaved}
        onDeleted={onDeleted}
        showToast={showToast}
      />
    );
  } else if (route.name === "cookbooks") {
    screen = <Cookbooks library={book.library} back={back} />;
  } else {
    screen = (
      <Home
        recipes={recipes}
        library={book.library}
        editor={editor}
        query={query}
        setQuery={setQuery}
        filter={filter}
        setFilter={setFilter}
        go={go}
        supabase={usingSupabase}
        pdf={book.pdf}
        familyToken={book.familyToken}
        showToast={showToast}
      />
    );
  }

  return (
    <>
      {screen}
      <div className={"toast" + (toast ? " show" : "")} role="status" aria-live="polite">
        {toast}
      </div>
    </>
  );
}
