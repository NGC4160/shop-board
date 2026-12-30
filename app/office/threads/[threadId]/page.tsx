"use client";

import { useParams } from "next/navigation";
import { ManagerShell } from "@/components/manager/manager-shell";
import { ThreadView } from "@/components/manager/thread-view";

export default function OfficeThreadPage() {
  const params = useParams<{ threadId: string }>();
  return (
    <ManagerShell title="Thread" area="office" showGuardrail>
      <ThreadView threadId={params.threadId} area="office" />
    </ManagerShell>
  );
}
