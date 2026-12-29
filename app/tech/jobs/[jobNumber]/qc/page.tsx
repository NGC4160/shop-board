"use client";

import { useParams } from "next/navigation";
import { ChecklistForm } from "@/components/tech/checklist-form";
import { QC_ITEMS } from "@/lib/tech/phase2";

export default function QcPage() {
  const params = useParams<{ jobNumber: string }>();
  return (
    <ChecklistForm
      jobNumber={params.jobNumber}
      title="Trimmed QC"
      field="qc"
      items={QC_ITEMS}
      photoKind="qc"
    />
  );
}
