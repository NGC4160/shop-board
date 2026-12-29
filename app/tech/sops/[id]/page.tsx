"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { TechShell } from "@/components/tech/tech-shell";

function SopDetail() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const item = search.get("item");
  const [doc, setDoc] = useState<{ title: string; section: string; body: string } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch(`/api/tech/sops/${params.id}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setError(body.error || "SOP not found");
          return;
        }
        setDoc(body.doc);
      })
      .catch(() => setError("Could not load SOP"));
  }, [params.id]);

  return (
    <TechShell title={doc?.section || "Procedure"}>
      {item ? <p className="text-sm text-muted">Opened from: {item}</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {doc ? (
        <article className="rounded-xl border border-border bg-surface p-4">
          <h2 className="font-semibold">{doc.title}</h2>
          <pre className="mt-3 whitespace-pre-wrap text-sm">{doc.body}</pre>
        </article>
      ) : error ? null : (
        <p className="text-muted">Loading procedure…</p>
      )}
    </TechShell>
  );
}

export default function TechSopDetailPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading procedure…</p>}>
      <SopDetail />
    </Suspense>
  );
}
