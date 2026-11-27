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
      const m = x.message || String(x);
      setErr(
        /signups not allowed/i.test(m)
          ? "That email is not on the list. Check it is the one Paul set up."
          : /rate limit/i.test(m)
            ? "Too many emails have been sent this hour. Please try again in an hour."
            : m,
      );
    }
    setBusy(false);
  };

  const [code, setCode] = useState("");

  const verify = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      await store.verifyCode(email, code);
      showToast("Signed in.");
      back();
    } catch (x) {
      setErr(/expired|invalid/i.test(x.message || "") ? "That code did not work. Check it, or ask for a new one." : x.message || String(x));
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
          <form onSubmit={verify} className="signin-form">
            <p>We have emailed a code to {email.trim()}. It can take a few minutes; check Junk too. Type the code here.</p>
            <label className="field">
              Code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
            {err && (
              <div className="form-error" role="alert">
                {err}
              </div>
            )}
            <button className="btn btn-primary" disabled={busy}>
              Sign in
            </button>
            <button type="button" className="link-btn" onClick={() => { setSent(false); setCode(""); setErr(""); }}>
              Use a different email or ask for a new code
            </button>
          </form>
        ) : (
          <form onSubmit={send} className="signin-form">
            <p>Only Tanya can add or change recipes. Enter your email and we will send you a code; no password needed.</p>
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
              Send me a code
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
