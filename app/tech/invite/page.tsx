"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function InviteAccept() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token") ?? "";
  const [error, setError] = useState(token ? "" : "Invite token is missing.");

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    void fetch("/api/tech/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invite: token }),
    })
      .then(async (response) => {
        if (cancelled) return;
        if (!response.ok) {
          const body = await response.json().catch(() => null);
          setError(body?.error || "Invite failed");
          return;
        }
        router.replace("/tech");
        router.refresh();
      })
      .catch(() => {
        if (!cancelled) setError("Invite failed");
      });
    return () => {
      cancelled = true;
    };
  }, [token, router]);

  return (
    <div>
      <h1 className="font-display text-3xl">Opening invite</h1>
      <p className="mt-2 text-sm text-muted">{error || "Signing you in…"}</p>
    </div>
  );
}

export default function TechInvitePage() {
  return (
    <Suspense fallback={<p className="text-muted">Opening invite…</p>}>
      <InviteAccept />
    </Suspense>
  );
}
