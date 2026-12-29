"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TechShell } from "@/components/tech/tech-shell";

type SopRow = { id: string; title: string; section: string };

export default function TechSopsPage() {
  const [query, setQuery] = useState("");
  const [docs, setDocs] = useState<SopRow[]>([]);
  const [mock, setMock] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/tech/sops?q=${encodeURIComponent(query)}`)
      .then((response) => response.json())
      .then((body) => {
        if (cancelled) return;
        setDocs(body.docs ?? []);
        setMock(Boolean(body.mock));
      });
    return () => {
      cancelled = true;
    };
  }, [query]);

  return (
    <TechShell title="Procedures">
      {mock ? <p className="text-sm text-accent">Mock SOP index until Drive credentials are set.</p> : null}
      <input
        value={query}
        onChange={(event) => setQuery(event.target.value)}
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
