import { createHmac } from "node:crypto";
import type { AuthorKind, ThreadKind } from "@/lib/manager/threads";
import { AUTHOR_KIND_LABELS } from "@/lib/manager/threads";

export type FrontDeskWebhookPayload = {
  event: "thread.message";
  threadId: string;
  messageId: string;
  author: {
    kind: AuthorKind;
    name: string;
    label: string;
  };
  body: string;
  kind: ThreadKind;
  hcpNumber: string | null;
  jobNumber: string | null;
  estimateNumber: string | null;
  title: string;
  status: string;
  createdAt: number;
  /** Last ~10 messages so the bot can answer without another API call. */
  messages: Array<{
    id: string;
    body: string;
    authorKind: AuthorKind;
    authorName: string;
    authorLabel: string;
    createdAt: number;
  }>;
};

export function frontDeskWebhookUrl(env: NodeJS.ProcessEnv = process.env): string {
  return env.FRONT_DESK_WEBHOOK_URL?.trim() ?? "";
}

export function frontDeskWebhookSecret(env: NodeJS.ProcessEnv = process.env): string {
  return env.FRONT_DESK_WEBHOOK_SECRET?.trim() ?? "";
}

export function isFrontDeskWebhookConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(frontDeskWebhookUrl(env) && frontDeskWebhookSecret(env));
}

export function signFrontDeskWebhook(body: string, timestamp: string, secret: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Stripe-style header: `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">`. */
export function stripeSignatureHeader(body: string, unixSeconds: string, secret: string): string {
  return `t=${unixSeconds},v1=${signFrontDeskWebhook(body, unixSeconds, secret)}`;
}

export function buildFrontDeskWebhookPayload(input: {
  threadId: string;
  messageId: string;
  authorKind: AuthorKind;
  authorName: string;
  body: string;
  kind: ThreadKind;
  hcpNumber: string | null;
  title: string;
  status: string;
  createdAt: number;
  messages?: Array<{
    id: string;
    body: string;
    authorKind: AuthorKind;
    authorName: string;
    createdAt: number;
  }>;
}): FrontDeskWebhookPayload {
  const history = (input.messages ?? []).slice(-10).map((message) => ({
    id: message.id,
    body: message.body,
    authorKind: message.authorKind,
    authorName: message.authorName,
    authorLabel: AUTHOR_KIND_LABELS[message.authorKind],
    createdAt: message.createdAt,
  }));
  return {
    event: "thread.message",
    threadId: input.threadId,
    messageId: input.messageId,
    author: {
      kind: input.authorKind,
      name: input.authorName,
      label: AUTHOR_KIND_LABELS[input.authorKind],
    },
    body: input.body,
    kind: input.kind,
    hcpNumber: input.hcpNumber,
    jobNumber: input.kind === "job" ? input.hcpNumber : null,
    estimateNumber: input.kind === "estimate" ? input.hcpNumber : null,
    title: input.title,
    status: input.status,
    createdAt: input.createdAt,
    messages: history,
  };
}

/** No-op when FRONT_DESK_WEBHOOK_URL or FRONT_DESK_WEBHOOK_SECRET is unset. */
export async function notifyFrontDeskOfThreadMessage(
  payload: FrontDeskWebhookPayload,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: boolean; skipped: boolean; error?: string }> {
  const url = frontDeskWebhookUrl(env);
  const secret = frontDeskWebhookSecret(env);
  if (!url || !secret) return { sent: false, skipped: true };

  const body = JSON.stringify(payload);
  const unixSeconds = String(Math.floor(Date.now() / 1000));
  const signature = signFrontDeskWebhook(body, unixSeconds, secret);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Stripe-Signature": stripeSignatureHeader(body, unixSeconds, secret),
        "X-NGC-Timestamp": unixSeconds,
        "X-NGC-Signature": `sha256=${signature}`,
      },
      body,
    });
    if (!response.ok) return { sent: false, skipped: false, error: `Webhook ${response.status}` };
    return { sent: true, skipped: false };
  } catch (error) {
    return {
      sent: false,
      skipped: false,
      error: error instanceof Error ? error.message : "Webhook failed",
    };
  }
}

/**
 * Schedule the webhook after the response is sent so the user's post returns
 * immediately. Falls back to fire-and-forget outside a Next.js request.
 */
export function scheduleFrontDeskThreadMessage(payload: FrontDeskWebhookPayload): void {
  void import("next/server")
    .then(({ after }) => {
      after(() => notifyFrontDeskOfThreadMessage(payload));
    })
    .catch(() => {
      void notifyFrontDeskOfThreadMessage(payload);
    });
}

/** Fire-and-forget so a slow webhook cannot delay the user's post. */
export function queueFrontDeskThreadMessage(payload: FrontDeskWebhookPayload): void {
  scheduleFrontDeskThreadMessage(payload);
}

/** @deprecated Use notifyFrontDeskOfThreadMessage. Kept for older call sites. */
export const notifyFrontDeskOfServiceManagerMessage = notifyFrontDeskOfThreadMessage;
