"use client";

import { ManagerShell } from "@/components/manager/manager-shell";
import { NewThreadForm } from "@/components/manager/new-thread-form";
import { ThreadList } from "@/components/manager/thread-list";

export default function ManagerThreadsPage() {
  return (
    <ManagerShell title="Threads" area="manager">
      <NewThreadForm area="manager" />
      <ThreadList area="manager" />
    </ManagerShell>
  );
}
