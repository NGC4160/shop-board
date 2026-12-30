"use client";

import { Suspense, useEffect, useState } from "react";
import Image from "next/image";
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
    <div className="grid gap-3">
      <Image
        src="/brand/logo-color-transparent.png"
        alt="Neighborhood Golf Carts"
        width={80}
        height={80}
        className="h-20 w-20 object-contain"
        priority
      />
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
