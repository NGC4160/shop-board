"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TechShell } from "@/components/tech/tech-shell";

type SopRow = { id: string; title: string; section: string };

export default function TechSopsPage() {
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState<SopRow[]>([]);
  const [mock, setMock] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tech/sops?q=${encodeURIComponent(query)}`)
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setError(body.error || "Could not load procedures");
          setDocs([]);
          return;
        }
        setError("");
        setDocs(body.docs ?? []);
        setMock(Boolean(body.mock));
      })
      .catch(() => {
        if (!cancelled) setError("Could not load procedures");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  return (
    <TechShell title="Procedures">
      {mock ? <p className="text-sm text-accent">Showing sample procedures. Google Drive is not connected.</p> : null}
      {loading ? <p className="text-sm text-muted">Loading procedures…</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {!loading && !error && docs.length === 0 ? <p className="text-sm text-muted">No procedures match that search.</p> : null}
      <input
        value={query}
        onChange={(event) => {
          setLoading(true);
          setQuery(event.target.value);
        }}
        placeholder="Search procedures"
        className="h-12 rounded-md border border-border bg-surface px-3"
      />
      <ul className="grid gap-2">
        {docs.map((doc) => (
          <li key={doc.id}>
            <Link href={`/tech/sops/${doc.id}`} className="block rounded-xl border border-border bg-surface p-4">
              <p className="font-semibold">{doc.title}</p>
              <p className="text-sm text-muted">{doc.section}</p>
            </Link>
          </li>
        ))}
      </ul>
    </TechShell>
  );
}
