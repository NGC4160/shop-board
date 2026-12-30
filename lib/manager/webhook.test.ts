import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFrontDeskWebhookPayload,
  isFrontDeskWebhookConfigured,
  notifyFrontDeskOfThreadMessage,
  signFrontDeskWebhook,
  stripeSignatureHeader,
} from "./webhook.ts";

const samplePayload = buildFrontDeskWebhookPayload({
  threadId: "t1",
  messageId: "m1",
  authorKind: "service_manager",
  authorName: "Service Manager",
  body: "SAMPLE: hold for Ryan",
  kind: "job",
  hcpNumber: "173901",
  title: "Job #173901",
  status: "waiting_on_front_desk",
  createdAt: 1,
  messages: [
    {
      id: "m1",
      body: "SAMPLE: hold for Ryan",
      authorKind: "service_manager",
      authorName: "Service Manager",
      createdAt: 1,
    },
  ],
});

describe("front desk webhook", () => {
  it("is a no-op when URL or secret is unset", async () => {
    const previousUrl = process.env.FRONT_DESK_WEBHOOK_URL;
    const previousSecret = process.env.FRONT_DESK_WEBHOOK_SECRET;
    delete process.env.FRONT_DESK_WEBHOOK_URL;
    delete process.env.FRONT_DESK_WEBHOOK_SECRET;
    try {
      assert.equal(isFrontDeskWebhookConfigured(), false);
      let called = false;
      const result = await notifyFrontDeskOfThreadMessage(
        samplePayload,
        process.env,
        (async () => {
          called = true;
          return new Response("ok");
        }) as typeof fetch,
      );
      assert.equal(result.skipped, true);
      assert.equal(called, false);
    } finally {
      if (previousUrl === undefined) delete process.env.FRONT_DESK_WEBHOOK_URL;
      else process.env.FRONT_DESK_WEBHOOK_URL = previousUrl;
      if (previousSecret === undefined) delete process.env.FRONT_DESK_WEBHOOK_SECRET;
      else process.env.FRONT_DESK_WEBHOOK_SECRET = previousSecret;
    }
  });

  it("signs the body with the timestamp", () => {
    const signature = signFrontDeskWebhook('{"ok":true}', "100", "webhook-secret");
    assert.equal(signature.length, 64);
    assert.notEqual(signature, signFrontDeskWebhook('{"ok":true}', "101", "webhook-secret"));
    assert.equal(stripeSignatureHeader('{"ok":true}', "100", "webhook-secret"), `t=100,v1=${signature}`);
  });

  it("sends a Stripe-Signature header and the last messages", async () => {
    const previousUrl = process.env.FRONT_DESK_WEBHOOK_URL;
    const previousSecret = process.env.FRONT_DESK_WEBHOOK_SECRET;
    process.env.FRONT_DESK_WEBHOOK_URL = "https://example.test/front-desk";
    process.env.FRONT_DESK_WEBHOOK_SECRET = "webhook-secret";
    try {
      let captured: { headers: Headers; body: string } | null = null;
      const result = await notifyFrontDeskOfThreadMessage(
        samplePayload,
        process.env,
        (async (_url, init) => {
          captured = {
            headers: new Headers(init?.headers),
            body: String(init?.body ?? ""),
          };
          return new Response("ok");
        }) as typeof fetch,
      );
      assert.equal(result.sent, true);
      assert.ok(captured);
      const header = captured!.headers.get("stripe-signature") ?? "";
      assert.match(header, /^t=\d+,v1=[0-9a-f]{64}$/);
      const parsed = JSON.parse(captured!.body) as typeof samplePayload;
      assert.equal(parsed.threadId, "t1");
      assert.equal(parsed.jobNumber, "173901");
      assert.equal(parsed.messages.length, 1);
      assert.equal(parsed.author.kind, "service_manager");
    } finally {
      if (previousUrl === undefined) delete process.env.FRONT_DESK_WEBHOOK_URL;
      else process.env.FRONT_DESK_WEBHOOK_URL = previousUrl;
      if (previousSecret === undefined) delete process.env.FRONT_DESK_WEBHOOK_SECRET;
      else process.env.FRONT_DESK_WEBHOOK_SECRET = previousSecret;
    }
  });
});
