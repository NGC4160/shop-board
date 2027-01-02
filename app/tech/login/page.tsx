"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import { PasteInvite, useInstalledApp } from "@/components/stock/paste-invite";
import { PlainPage } from "@/components/stock/plain-page";
import { Loading, Notice } from "@/components/stock/stock-ui";
import { useRouter, useSearchParams } from "next/navigation";
import { roleName, TEST_SIGN_IN_NOTE } from "@/lib/plain-copy";
import { isStockPath, STOCK_APP_NAME } from "@/lib/stock/display";

type RosterRow = { id: string; name: string; role: string };

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [mock, setMock] = useState(false);
  const [busy, setBusy] = useState(false);
  const installed = useInstalledApp();

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => {
        setRoster(body.roster ?? []);
        setMock(Boolean(body.mock));
        if (body.person) router.replace(params.get("next") || "/tech");
      })
      .catch(() => undefined);
  }, [params, router]);

  async function requestLink(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    setLink("");
    try {
      const response = await fetch("/api/tech/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = await response.json();
      setMessage(body.message || body.error || "Could not create invite");
      if (body.link) setLink(body.link);
    } catch {
      setMessage("Could not create invite");
    } finally {
      setBusy(false);
    }
  }

  async function mockSignIn(personId: string) {
    if (busy) return;
    setBusy(true);
    try {
      const response = await fetch("/api/tech/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mock: true, personId }),
      });
      if (response.ok) {
        router.replace(params.get("next") || "/tech");
        router.refresh();
        return;
      }
      setMessage("Could not sign in");
    } catch {
      setMessage("Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PlainPage
      title={isStockPath(params.get("next")) ? `${STOCK_APP_NAME} sign-in` : "Tech sign-in"}
      intro="Private app. Each person signs in with their own invite from management. No shared passwords."
    >
      {installed ? <PasteInvite next={params.get("next")} /> : null}
      {installed && !mock ? null : (
        <form onSubmit={(event) => void requestLink(event)} className="stock-card stock-stack">
          <div className="stock-field">
            <label className="stock-label" htmlFor="email">
              Work email
            </label>
            <input id="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="stock-input" autoComplete="email" />
          </div>
          <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
            Continue
          </button>
          {message ? (
            <Notice tone="info">
              <p>{message}</p>
            </Notice>
          ) : null}
          {link ? (
            <a href={link} className="stock-link stock-link-wrap">
              {link}
            </a>
          ) : null}
        </form>
      )}
      {mock ? (
        <div className="stock-card stock-stack-tight">
          <p className="stock-muted">{TEST_SIGN_IN_NOTE}</p>
          {roster.map((person) => (
            <button
              key={person.id}
              type="button"
              disabled={busy}
              onClick={() => void mockSignIn(person.id)}
              className="stock-btn stock-btn-secondary stock-btn-start"
            >
              {person.name} · {roleName(person.role)}
            </button>
          ))}
        </div>
      ) : null}
    </PlainPage>
  );
}

export default function TechLoginPage() {
  return (
    <Suspense
      fallback={
        <div className="stock-frame stock-body stock-plain">
          <Loading label="Loading sign-in…" rows={1} />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
