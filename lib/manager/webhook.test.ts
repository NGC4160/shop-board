import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isFrontDeskWebhookConfigured,
  notifyFrontDeskOfServiceManagerMessage,
  signFrontDeskWebhook,
} from "./webhook.ts";

describe("front desk webhook", () => {
  it("is a no-op when URL or secret is unset", async () => {
    const previousUrl = process.env.FRONT_DESK_WEBHOOK_URL;
    const previousSecret = process.env.FRONT_DESK_WEBHOOK_SECRET;
    delete process.env.FRONT_DESK_WEBHOOK_URL;
    delete process.env.FRONT_DESK_WEBHOOK_SECRET;
    try {
      assert.equal(isFrontDeskWebhookConfigured(), false);
      let called = false;
      const result = await notifyFrontDeskOfServiceManagerMessage(
        {
          event: "service_manager.message",
          threadId: "t1",
          messageId: "m1",
          kind: "job",
          hcpNumber: "173901",
          title: "Job #173901",
          status: "waiting_on_front_desk",
          createdAt: 1,
        },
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
  });
});
