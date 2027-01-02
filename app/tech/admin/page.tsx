"use client";

import { useEffect, useState } from "react";
import { roleName } from "@/lib/plain-copy";
import { TechShell } from "@/components/tech/tech-shell";

type Person = { id: string; name: string; role: string; emailSet: boolean };

export default function TechAdminPage() {
  const [people, setPeople] = useState<Person[]>([]);
  const [link, setLink] = useState("");
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    void fetch("/api/tech/invites")
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) {
          setError(body.error || "Admin only");
          return;
        }
        setPeople(body.people ?? []);
      })
      .catch(() => setError("Could not load roster"));
  }, []);

  async function issue(personId: string) {
    if (busyId) return;
    setBusyId(personId);
    setLink("");
    setError("");
    try {
      const response = await fetch("/api/tech/invites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personId }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body.error || "Could not issue invite");
        return;
      }
      setLink(body.link);
    } catch {
      setError("Could not issue invite");
    } finally {
      setBusyId("");
    }
  }

  if (error === "Admin only") {
    return (
      <TechShell title="Admin">
        <p className="text-sm text-danger">Invites are for admins. Ask management if you need a new link.</p>
      </TechShell>
    );
  }

  return (
    <TechShell title="Invites">
      <p className="text-sm text-muted">
        An admin issues a one-time link. The person opens it on their phone and is signed in. No password is stored.
      </p>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <ul className="grid gap-2">
        {people.map((person) => (
          <li key={person.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3">
            <div>
              <p className="font-semibold">{person.name}</p>
              <p className="text-xs text-muted">
                {roleName(person.role)}
                {person.emailSet ? "" : " · no email on file"}
              </p>
            </div>
            <button
              type="button"
              disabled={Boolean(busyId)}
              onClick={() => void issue(person.id)}
              className="h-11 rounded-md bg-accent px-3 font-semibold text-accent-ink disabled:opacity-50"
            >
              {busyId === person.id ? "Issuing…" : "Issue invite"}
            </button>
          </li>
        ))}
      </ul>
      {link ? <p className="break-all text-sm text-accent">{link}</p> : null}
    </TechShell>
  );
}
