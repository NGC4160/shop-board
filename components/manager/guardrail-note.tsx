import { GUARDRAIL_NOTE } from "@/lib/manager/threads";

export function GuardrailNote() {
  return <p className="manager-guardrail">{GUARDRAIL_NOTE}</p>;
}

export function GuardrailBanner() {
  return (
    <p className="rounded-lg border border-[#182b6d] bg-[#e7fcd4] px-3 py-2 text-sm">
      This app does not send customer messages, change prices, or delete Housecall Pro records. {GUARDRAIL_NOTE}
    </p>
  );
}
