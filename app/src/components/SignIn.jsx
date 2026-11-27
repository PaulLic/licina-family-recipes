import { useState } from "react";
import { usingSupabase } from "../data/index.js";
import { BackIcon } from "./Icons.jsx";

export default function SignIn({ store, editor, back, showToast }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState(store?.authError || "");
  const [busy, setBusy] = useState(false);

  const send = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await store.signIn(email);
      setSent(true);
    } catch (x) {
      setErr(x.message || String(x));
    }
    setBusy(false);
  };

  const signOut = async () => {
    await store.signOut();
    showToast("Signed out.");
    back();
  };

  return (
    <div className="signin">
      <header className="bar">
        <button className="link-btn back" onClick={back}>
          <BackIcon />
          <span>Back</span>
        </button>
        <h1 className="bar-title">Tanya’s sign-in</h1>
        <div className="bar-pad" />
      </header>
      <div className="page narrow">
        {editor ? (
          <>
            <p>You are signed in as {editor.email} and can add and change recipes.</p>
            <button className="btn" onClick={signOut}>
              Sign out
            </button>
          </>
        ) : !usingSupabase ? (
          <p>This copy runs in demo mode. Add <code>?editor=1</code> to the address to try adding a recipe (it stays in this browser only).</p>
        ) : sent ? (
          <p>Check your email and tap the link in it. It brings you straight back here, signed in.</p>
        ) : (
          <form onSubmit={send} className="signin-form">
            <p>Only Tanya can add or change recipes. Enter your email and we will send you a sign-in link; no password needed.</p>
            <label className="field">
              Email
              <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            {err && (
              <div className="form-error" role="alert">
                {err}
              </div>
            )}
            <button className="btn btn-primary" disabled={busy}>
              Send me a link
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
