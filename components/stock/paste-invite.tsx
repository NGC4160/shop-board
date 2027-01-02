"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState, useSyncExternalStore } from "react";
import { ErrorNotice } from "@/components/stock/stock-ui";
import { afterSignIn, inviteFromPaste } from "@/lib/tech/invite-link";

const never = () => () => undefined;

function isInstalled(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

/** True inside an app opened from the home screen. */
export function useInstalledApp(): boolean {
  return useSyncExternalStore(never, isInstalled, () => false);
}

/**
 * A home screen app keeps its own sign-in, and a tapped invite link opens in
 * the browser. Pasting the link here signs in the app itself.
 */
export function PasteInvite({ next }: { next: string | null }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const invite = inviteFromPaste(text);
    if (!invite) {
      setError("That does not look like an invite link. Copy the whole link and paste it here.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/tech/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invite }),
      });
      if (response.ok) {
        router.replace(afterSignIn(next));
        router.refresh();
        return;
      }
      const body = await response.json().catch(() => null);
      setError(body?.error || "Could not open this invite. Try again.");
    } catch {
      setError("Could not open this invite. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="stock-card stock-stack">
      <h2 className="stock-h2">Sign in with your invite link</h2>
      <p className="stock-text">Ask management for a new invite link. Press and hold the link, copy it, and paste it here. Opening the link first uses it up.</p>
      <div className="stock-field">
        <label className="stock-label" htmlFor="invite-link">
          Invite link
        </label>
        <input
          id="invite-link"
          type="text"
          inputMode="url"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="stock-input"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
