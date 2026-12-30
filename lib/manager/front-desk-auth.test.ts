import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  authorizeFrontDeskApi,
  isFrontDeskApiConfigured,
  readFrontDeskBearerToken,
} from "./front-desk-auth.ts";

describe("front desk API token", () => {
  it("reads a Bearer token and rejects a missing or wrong token", () => {
    const previous = process.env.FRONT_DESK_API_TOKEN;
    process.env.FRONT_DESK_API_TOKEN = "front-desk-secret";
    try {
      assert.equal(isFrontDeskApiConfigured(), true);
      const ok = new Request("http://localhost/api/manager/front-desk/threads", {
        headers: { authorization: "Bearer front-desk-secret" },
      });
      const missing = new Request("http://localhost/api/manager/front-desk/threads");
      const wrong = new Request("http://localhost/api/manager/front-desk/threads", {
        headers: { authorization: "Bearer other-secret" },
      });
      assert.equal(readFrontDeskBearerToken(ok), "front-desk-secret");
      assert.equal(authorizeFrontDeskApi(ok), true);
      assert.equal(authorizeFrontDeskApi(missing), false);
      assert.equal(authorizeFrontDeskApi(wrong), false);
    } finally {
      if (previous === undefined) delete process.env.FRONT_DESK_API_TOKEN;
      else process.env.FRONT_DESK_API_TOKEN = previous;
    }
  });

  it("does not authorize when the env var is unset", () => {
    const previous = process.env.FRONT_DESK_API_TOKEN;
    delete process.env.FRONT_DESK_API_TOKEN;
    try {
      assert.equal(isFrontDeskApiConfigured(), false);
      const request = new Request("http://localhost/api/manager/front-desk/threads", {
        headers: { authorization: "Bearer front-desk-secret" },
      });
      assert.equal(authorizeFrontDeskApi(request), false);
    } finally {
      if (previous === undefined) delete process.env.FRONT_DESK_API_TOKEN;
      else process.env.FRONT_DESK_API_TOKEN = previous;
    }
  });
});
