"use client";

import { useEffect, useState } from "react";
import { TechShell } from "@/components/tech/tech-shell";

type Training = {
  modulesDone: string[];
  retakesOwed: string[];
  safetyHold: boolean;
  nextMondayTest: string;
  signOffs: { certification: string; signedBy: string }[];
};

type Lesson = { id: string; title: string; summary: string };
type MatrixPerson = { id: string; name: string; training: Training };

export default function TechTrainingPage() {
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [certs, setCerts] = useState<string[]>([]);
  const [training, setTraining] = useState<Training | null>(null);
  const [matrix, setMatrix] = useState<MatrixPerson[]>([]);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);
  const [busyKey, setBusyKey] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/tech/training")
      .then(async (response) => {
        const body = await response.json();
        if (cancelled) return;
        if (!response.ok) {
          setLoadError(body.error || "Could not load training");
          return;
        }
        setLoadError("");
        setLessons(body.lessons ?? []);
        setCerts(body.certifications ?? []);
        setTraining(body.training ?? null);
      })
      .catch(() => {
        if (!cancelled) setLoadError("Could not load training");
      });
    void fetch("/api/tech/training?matrix=1").then(async (response) => {
      if (!response.ok || cancelled) return;
      const body = await response.json();
      if (!cancelled) setMatrix(body.people ?? []);
    });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function signOff(personId: string, certification: string) {
    const key = `${personId}:${certification}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const response = await fetch("/api/tech/training", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personId, certification }),
      });
      setMessage(response.ok ? "Sign-off saved." : "Could not save sign-off.");
      if (response.ok) setReload((value) => value + 1);
    } catch {
      setMessage("Could not save sign-off.");
    } finally {
      setBusyKey("");
    }
  }

  return (
    <TechShell title="Training">
      <p className="text-sm text-muted">Your modules and sign-offs. No answer keys, lead-only docs, pay, or HR.</p>
      {loadError ? <p className="text-sm text-danger">{loadError}</p> : null}
      {training ? (
        <section className="rounded-xl border border-border bg-surface p-4">
          <p>AP-10 modules done: {training.modulesDone.join(", ") || "None yet"}</p>
          <p className="mt-1 text-sm text-muted">Next Monday: {training.nextMondayTest || "None listed"}</p>
          <p className="text-sm text-muted">Retakes: {training.retakesOwed.join(", ") || "None"}</p>
          <p className="text-sm text-muted">Safety hold: {training.safetyHold ? "Yes" : "No"}</p>
          <p className="mt-2 text-sm">
            Signed off: {training.signOffs.map((row) => row.certification).join(", ") || "None yet"}
          </p>
        </section>
      ) : null}
      <section className="grid gap-2">
        <h2 className="font-display text-2xl">Trainer lessons</h2>
        {lessons.map((lesson) => (
          <article key={lesson.id} className="rounded-xl border border-border bg-surface p-3">
            <p className="font-semibold">
              {lesson.id} · {lesson.title}
              {training?.modulesDone.includes(lesson.id) ? " · done" : ""}
            </p>
            <p className="mt-1 text-sm text-muted">{lesson.summary}</p>
          </article>
        ))}
      </section>
      {matrix.length > 0 ? (
        <section className="grid gap-3">
          <h2 className="font-display text-2xl">Certification matrix</h2>
          {matrix.map((person) => (
            <div key={person.id} className="rounded-xl border border-border bg-surface p-3">
              <p className="font-semibold">{person.name}</p>
              <div className="mt-2 grid gap-2">
                {certs.map((cert) => {
                  const signed = person.training.signOffs.some((row) => row.certification === cert);
                  return (
                    <button
                      key={cert}
                      type="button"
                      disabled={Boolean(busyKey) || signed}
                      onClick={() => void signOff(person.id, cert)}
                      className="flex h-11 items-center justify-between rounded-md border border-border px-3 text-sm disabled:opacity-60"
                    >
                      <span>{cert}</span>
                      <span>{signed ? "Signed off" : "Sign off"}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ) : null}
      {message ? <p className="text-sm text-muted">{message}</p> : null}
    </TechShell>
  );
}
