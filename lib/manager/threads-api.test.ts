import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { GET as listFrontDesk } from "../../app/api/manager/front-desk/threads/route.ts";
import { GET as getFrontDesk, PATCH as patchFrontDesk } from "../../app/api/manager/front-desk/threads/[threadId]/route.ts";
import { POST as postFrontDesk } from "../../app/api/manager/front-desk/threads/[threadId]/messages/route.ts";
import { POST as postTyping } from "../../app/api/manager/front-desk/threads/[threadId]/typing/route.ts";
import { GET as listThreads, POST as createThread } from "../../app/api/manager/threads/route.ts";
import { GET as getThread, PATCH as patchThread } from "../../app/api/manager/threads/[threadId]/route.ts";
import { POST as postMessage } from "../../app/api/manager/threads/[threadId]/messages/route.ts";
import { encodeTechSession, TECH_SESSION_COOKIE } from "../tech/session.ts";

const ENV_KEYS = [
  "FRONT_DESK_API_TOKEN",
  "TECH_APP_SESSION_SECRET",
  "BLOB_READ_WRITE_TOKEN",
  "MANAGER_DATA_DIR",
  "MANAGER_SAMPLE_THREADS",
  "TECH_APP_MOCK",
  "VERCEL",
  "VERCEL_ENV",
] as const;

function cookieHeader(personId: string): string {
  return `${TECH_SESSION_COOKIE}=${encodeURIComponent(encodeTechSession(personId))}`;
}

describe("manager thread API", () => {
  const previous = new Map<string, string | undefined>();
  let tempDir = "";

  before(async () => {
    for (const key of ENV_KEYS) previous.set(key, process.env[key]);
    tempDir = await mkdtemp(path.join(tmpdir(), "ngc-manager-"));
    process.env.MANAGER_DATA_DIR = tempDir;
    process.env.MANAGER_SAMPLE_THREADS = "0";
    process.env.TECH_APP_SESSION_SECRET = "manager-test-session";
    process.env.FRONT_DESK_API_TOKEN = "front-desk-secret";
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.TECH_APP_MOCK;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
  });

  after(async () => {
    for (const key of ENV_KEYS) {
      const value = previous.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(tempDir, { recursive: true, force: true });
  });

  it("requires auth to list or post threads", async () => {
    const listed = await listThreads(new Request("http://localhost/api/manager/threads"));
    assert.equal(listed.status, 401);
    const created = await createThread(
      new Request("http://localhost/api/manager/threads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "general", body: "Hello" }),
      }),
    );
    assert.equal(created.status, 401);
  });

  it("requires the Front Desk bearer token", async () => {
    const missing = await listFrontDesk(new Request("http://localhost/api/manager/front-desk/threads"));
    assert.equal(missing.status, 401);
    const wrong = await listFrontDesk(
      new Request("http://localhost/api/manager/front-desk/threads", {
        headers: { authorization: "Bearer nope" },
      }),
    );
    assert.equal(wrong.status, 401);
  });

  it("posts, lists, replies, and changes status", async () => {
    const created = await createThread(
      new Request("http://localhost/api/manager/threads?area=manager", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: cookieHeader("service-manager"),
        },
        body: JSON.stringify({
          kind: "job",
          hcpNumber: "173901",
          body: "SAMPLE: please confirm the hold with Ryan.",
        }),
      }),
    );
    assert.equal(created.status, 200);
    const createdBody = await created.json();
    assert.equal(createdBody.ok, true);
    assert.equal(createdBody.thread.status, "waiting_on_front_desk");
    const threadId = createdBody.thread.id as string;

    const listed = await listThreads(
      new Request("http://localhost/api/manager/threads", {
        headers: { cookie: cookieHeader("christine-white") },
      }),
    );
    assert.equal(listed.status, 200);
    const listedBody = await listed.json();
    assert.equal(listedBody.threads.length, 1);
    assert.equal(listedBody.threads[0].id, threadId);

    const needsReply = await listFrontDesk(
      new Request("http://localhost/api/manager/front-desk/threads", {
        headers: { authorization: "Bearer front-desk-secret" },
      }),
    );
    assert.equal(needsReply.status, 200);
    const needsBody = await needsReply.json();
    assert.equal(needsBody.threads.length, 1);

    const botReply = await postFrontDesk(
      new Request(`http://localhost/api/manager/front-desk/threads/${threadId}/messages`, {
        method: "POST",
        headers: {
          authorization: "Bearer front-desk-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: "SAMPLE: Front Desk bot drafted a hold. No customer send." }),
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(botReply.status, 200);
    const botBody = await botReply.json();
    assert.equal(botBody.thread.status, "waiting_on_service_manager");
    assert.equal(botBody.thread.messages.at(-1).authorKind, "front_desk_bot");

    const officeReply = await postMessage(
      new Request(`http://localhost/api/manager/threads/${threadId}/messages?area=office`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: cookieHeader("christine-white"),
        },
        body: JSON.stringify({ body: "SAMPLE: office staff joined the thread." }),
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(officeReply.status, 200);
    const officeBody = await officeReply.json();
    assert.equal(officeBody.thread.messages.at(-1).authorLabel, "office staff");

    const resolved = await patchFrontDesk(
      new Request(`http://localhost/api/manager/front-desk/threads/${threadId}`, {
        method: "PATCH",
        headers: {
          authorization: "Bearer front-desk-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ status: "resolved" }),
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(resolved.status, 200);
    const resolvedBody = await resolved.json();
    assert.equal(resolvedBody.thread.status, "resolved");

    const uiStatus = await patchThread(
      new Request(`http://localhost/api/manager/threads/${threadId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          cookie: cookieHeader("service-manager"),
        },
        body: JSON.stringify({ status: "waiting_on_front_desk" }),
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(uiStatus.status, 200);

    const detail = await getThread(
      new Request(`http://localhost/api/manager/threads/${threadId}`, {
        headers: { cookie: cookieHeader("service-manager") },
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(detail.status, 200);
    const detailBody = await detail.json();
    assert.equal(detailBody.thread.messages.length, 3);

    const botDetail = await getFrontDesk(
      new Request(`http://localhost/api/manager/front-desk/threads/${threadId}`, {
        headers: { authorization: "Bearer front-desk-secret" },
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(botDetail.status, 200);
  });

  it("sets Front Desk typing and clears it when the bot replies", async () => {
    const created = await createThread(
      new Request("http://localhost/api/manager/threads?area=manager", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: cookieHeader("service-manager"),
        },
        body: JSON.stringify({
          kind: "estimate",
          hcpNumber: "3258",
          body: "SAMPLE: need a Front Desk read.",
        }),
      }),
    );
    const createdBody = await created.json();
    const threadId = createdBody.thread.id as string;

    const missing = await postTyping(
      new Request(`http://localhost/api/manager/front-desk/threads/${threadId}/typing`, {
        method: "POST",
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(missing.status, 401);

    const typing = await postTyping(
      new Request(`http://localhost/api/manager/front-desk/threads/${threadId}/typing`, {
        method: "POST",
        headers: { authorization: "Bearer front-desk-secret" },
      }),
      { params: Promise.resolve({ threadId }) },
    );
    assert.equal(typing.status, 200);
    const typingBody = await typing.json();
    assert.equal(typingBody.thread.typing, true);
    assert.equal(typingBody.thread.typingLabel, "Front Desk is typing…");

    const polled = await getThread(
      new Request(`http://localhost/api/manager/threads/${threadId}?poll=1`, {
        headers: { cookie: cookieHeader("service-manager") },
      }),
      { params: Promise.resolve({ threadId }) },
    );
    const polledBody = await polled.json();
    assert.equal(polledBody.thread.typing, true);

    const reply = await postFrontDesk(
      new Request(`http://localhost/api/manager/front-desk/threads/${threadId}/messages`, {
        method: "POST",
        headers: {
          authorization: "Bearer front-desk-secret",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ body: "SAMPLE: Front Desk reply." }),
      }),
      { params: Promise.resolve({ threadId }) },
    );
    const replyBody = await reply.json();
    assert.equal(replyBody.thread.typing, false);
  });

  it("blocks a tech from the thread API", async () => {
    const listed = await listThreads(
      new Request("http://localhost/api/manager/threads", {
        headers: { cookie: cookieHeader("marlon-gray") },
      }),
    );
    assert.equal(listed.status, 403);
  });
});
