"use client";

import { GuardrailBanner } from "@/components/manager/guardrail-note";
import { ManagerShell } from "@/components/manager/manager-shell";
import { NewThreadForm } from "@/components/manager/new-thread-form";
import { ThreadList } from "@/components/manager/thread-list";

export default function OfficeHomePage() {
  return (
    <ManagerShell title="Front desk" area="office">
      <GuardrailBanner />
      <p className="text-sm text-muted">
        Office staff can read every thread and join it. The Front Desk bot uses the API, not this screen.
      </p>
      <NewThreadForm area="office" />
      <ThreadList area="office" />
    </ManagerShell>
  );
}
