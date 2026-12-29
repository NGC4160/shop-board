import { createHmac } from "node:crypto";

export type FrontDeskWebhookPayload = {
  event: "service_manager.message";
  threadId: string;
  messageId: string;
  kind: string;
  hcpNumber: string | null;
  title: string;
  status: string;
  createdAt: number;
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

export function signFrontDeskWebhook(
  body: string,
  timestamp: string,
  secret: string,
): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** No-op when FRONT_DESK_WEBHOOK_URL or FRONT_DESK_WEBHOOK_SECRET is unset. */
export async function notifyFrontDeskOfServiceManagerMessage(
  payload: FrontDeskWebhookPayload,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<{ sent: boolean; skipped: boolean; error?: string }> {
  const url = frontDeskWebhookUrl(env);
  const secret = frontDeskWebhookSecret(env);
  if (!url || !secret) return { sent: false, skipped: true };

  const body = JSON.stringify(payload);
  const timestamp = String(Date.now());
  const signature = signFrontDeskWebhook(body, timestamp, secret);
  try {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-NGC-Timestamp": timestamp,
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
