"use client";

import { useParams } from "next/navigation";
import { ChecklistForm } from "@/components/tech/checklist-form";
import { SEVEN_POINT_ITEMS } from "@/lib/tech/phase2";

export default function InspectPage() {
  const params = useParams<{ jobNumber: string }>();
  return (
    <ChecklistForm
      jobNumber={params.jobNumber}
      title="7-Point inspection"
      field="inspection"
      items={SEVEN_POINT_ITEMS}
      photoKind="inspection"
    />
  );
}
