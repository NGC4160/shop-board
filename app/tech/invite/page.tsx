"use client";

import { Suspense, useEffect, useState } from "react";
import { PlainPage } from "@/components/stock/plain-page";
import { ErrorNotice, Loading } from "@/components/stock/stock-ui";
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
        const session = await fetch("/api/tech/session").then((row) => row.json()).catch(() => null);
        const role = session?.person?.role;
        const next =
          role === "service_manager" || role === "admin"
            ? "/manager"
            : role === "office"
              ? "/office"
              : "/tech";
        router.replace(next);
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
    <PlainPage title="Opening invite">
      {error ? <ErrorNotice>{error}</ErrorNotice> : <Loading label="Signing you in…" rows={1} />}
    </PlainPage>
  );
}

export default function TechInvitePage() {
  return (
    <Suspense
      fallback={
        <div className="stock-frame stock-body stock-plain">
          <Loading label="Opening invite…" rows={1} />
        </div>
      }
    >
      <InviteAccept />
    </Suspense>
  );
}
