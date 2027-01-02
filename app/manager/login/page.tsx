"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { roleName, TEST_SIGN_IN_NOTE } from "@/lib/plain-copy";
import { homePathForRole } from "@/lib/tech/roster";

type RosterRow = { id: string; name: string; role: string };

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [mock, setMock] = useState(false);

  useEffect(() => {
    void fetch("/api/tech/session")
      .then((response) => response.json())
      .then((body) => {
        setRoster((body.roster ?? []).filter((row: RosterRow) => row.role !== "tech"));
        setMock(Boolean(body.mock));
        if (body.person) {
          router.replace(params.get("next") || homePathForRole(body.person.role));
        }
      })
      .catch(() => undefined);
  }, [params, router]);

  async function requestLink(event: FormEvent) {
    event.preventDefault();
    setMessage("");
    setLink("");
    const response = await fetch("/api/tech/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const body = await response.json();
    setMessage(body.message || body.error || "Could not create invite");
    if (body.link) setLink(body.link);
  }

  async function mockSignIn(personId: string) {
    const response = await fetch("/api/tech/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mock: true, personId }),
    });
    const body = await response.json();
    if (response.ok) {
      router.replace(params.get("next") || homePathForRole(body.person?.role));
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="manager-login-hero -mx-4 -mt-4 px-4 py-5">
        <Image
          src="/brand/logo-white-transparent.png"
          alt="Neighborhood Golf Carts"
          width={112}
          height={112}
          className="mx-auto h-28 w-28 object-contain"
          priority
        />
        <h1 className="font-display mt-3 text-4xl leading-none text-white">Service sign-in</h1>
        <p className="mt-2 text-sm text-white">
          Same invite sign-in as the tech app. Management issues a one-time link. No shared passwords.
        </p>
      </div>
      <form onSubmit={(event) => void requestLink(event)} className="flex flex-col gap-3">
        <label className="text-sm text-muted" htmlFor="email">
          Work email
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="h-12 rounded-md border border-border bg-surface px-3 text-base"
          autoComplete="email"
        />
        <button type="submit" className="h-12 rounded-md bg-[#8cf675] font-semibold text-[#182b6d]">
          Continue
        </button>
      </form>
      {message ? <p className="text-sm text-muted">{message}</p> : null}
      {link ? (
        <a href={link} className="break-all text-sm text-accent">
          {link}
        </a>
      ) : null}
      {mock ? (
        <div className="rounded-lg border border-border bg-surface p-3">
          <p className="mb-2 text-sm text-muted">
            {TEST_SIGN_IN_NOTE}
          </p>
          <div className="grid gap-2">
            {roster.map((person) => (
              <button
                key={person.id}
                type="button"
                onClick={() => void mockSignIn(person.id)}
                className="h-12 rounded-md border border-border bg-surface-2 px-3 text-left"
              >
                {person.name} · {roleName(person.role)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function ManagerLoginPage() {
  return (
    <Suspense fallback={<p className="text-muted">Loading sign-in…</p>}>
      <LoginForm />
    </Suspense>
  );
}
