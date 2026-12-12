import { useEffect, useState } from "react";
import { publicApi, setStudentToken } from "../api";
import { navigate } from "../router";
import { ErrorNote } from "../components/ui";

export function Join() {
  const fromLink = new URLSearchParams(location.search).get("code") ?? "";
  const [code, setCode] = useState(fromLink.toUpperCase());
  const [klass, setKlass] = useState<{ name: string; consent_text: string } | null>(null);
  const [nickname, setNickname] = useState("");
  const [pin, setPin] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setKlass(null);
    if (code.trim().length < 6) return;
    publicApi
      .get<{ name: string; consent_text: string }>(`/api/class/${encodeURIComponent(code.trim().toUpperCase())}`)
      .then((k) => {
        setKlass(k);
        setError(null);
      })
      .catch((e) => setError(e.message));
  }, [code]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await publicApi.post<{ token: string }>("/api/student/join", { code: code.trim(), nickname, pin, consent });
      setStudentToken(r.token);
      navigate("/student");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page narrow">
      <h1>Join your class</h1>
      <form onSubmit={submit} className="stack">
        <label>
          Class code
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="e.g. K7M3QP" maxLength={10} autoFocus={!fromLink} required />
        </label>
        {klass && <p className="ok">Class: {klass.name}</p>}
        <label>
          Nickname
          <input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={30} required autoFocus={!!fromLink} placeholder="Not your full name" />
        </label>
        <label>
          4-digit PIN
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" required placeholder="Any 4 numbers. You'll use it to sign back in" />
        </label>
        {klass && (
          <div className="consent">
            <h3>How your work is used</h3>
            <p>{klass.consent_text}</p>
            <label className="check">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> I understand and agree. (Returning? Just enter your nickname and PIN.)
            </label>
          </div>
        )}
        <ErrorNote error={error} />
        <button className="primary" disabled={busy || !klass || pin.length !== 4 || !nickname}>
          {busy ? "Joining…" : "Join or sign in"}
        </button>
      </form>
    </div>
  );
}
