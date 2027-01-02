import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createSentAnnouncer,
  enqueueSave,
  flushWaitingSaves,
  isStaleResponse,
  nextRetryMs,
  projectOnHand,
  sentChangesLabel,
  toSentSave,
  type QueueStore,
  type WaitingSave,
} from "@/lib/stock/offline-queue";

function memoryStore(start: WaitingSave[] = []): QueueStore & { rows: WaitingSave[] } {
  const store = {
    rows: [...start],
    read() {
      return [...store.rows];
    },
    write(rows: WaitingSave[]) {
      store.rows = [...rows];
    },
  };
  return store;
}

describe("offline queue", () => {
  it("sends waiting saves when the signal returns, without a reload", async () => {
    const store = memoryStore();
    let online = false;
    const sent: string[] = [];
    const fetcher = async (_url: string, init: { headers: Record<string, string> }) => {
      if (!online) throw new Error("offline");
      sent.push(init.headers["Idempotency-Key"] ?? "");
      return { ok: true, status: 200 };
    };

    enqueueSave(store, { id: "recv-1", url: "/api/stock/items/a/receive", body: { qty: 1 } });
    enqueueSave(store, { id: "recv-2", url: "/api/stock/items/a/receive", body: { qty: 2 } });
    const stillWaiting = await flushWaitingSaves(store, fetcher);
    assert.equal(stillWaiting.length, 2);
    assert.deepEqual(sent, []);

    online = true;
    const left = await flushWaitingSaves(store, fetcher);
    assert.equal(left.length, 0);
    assert.deepEqual(sent, ["recv-1", "recv-2"]);
    assert.equal(store.read().length, 0);
  });

  it("keeps later saves behind a failed one and reuses the same request id", async () => {
    const store = memoryStore();
    const sent: string[] = [];
    let failFirst = true;
    const fetcher = async (_url: string, init: { headers: Record<string, string> }) => {
      const id = init.headers["Idempotency-Key"] ?? "";
      if (failFirst && id === "recv-1") throw new Error("offline");
      sent.push(id);
      return { ok: true, status: 200 };
    };
    enqueueSave(store, { id: "recv-1", url: "/a", body: { qty: 1 } });
    enqueueSave(store, { id: "recv-2", url: "/a", body: { qty: 1 } });
    await flushWaitingSaves(store, fetcher);
    assert.deepEqual(
      store.read().map((row) => row.id),
      ["recv-1", "recv-2"],
    );
    failFirst = false;
    await flushWaitingSaves(store, fetcher);
    assert.deepEqual(sent, ["recv-1", "recv-2"]);
  });

  it("backs off retries from 30 seconds up to 15 minutes", () => {
    assert.equal(nextRetryMs(0), 30_000);
    assert.equal(nextRetryMs(1), 60_000);
    assert.equal(nextRetryMs(3), 240_000);
    assert.equal(nextRetryMs(8), 900_000);
  });

  it("names a finished send Sent 2 changes", () => {
    assert.equal(sentChangesLabel(1), "Sent 1 change");
    assert.equal(sentChangesLabel(2), "Sent 2 changes");
  });

  it("shows the sent notice once, after the screen has refreshed", async () => {
    const announcer = createSentAnnouncer();
    let finishRefresh = () => {};
    announcer.onRefresh(() => new Promise<void>((resolve) => (finishRefresh = resolve)));
    const announcing = announcer.announce(2, []);
    await Promise.resolve();
    assert.equal(announcer.take(), null);
    finishRefresh();
    await announcing;
    assert.equal(announcer.take(), 2);
    assert.equal(announcer.take(), null);
    assert.equal(createSentAnnouncer().take(), null);
  });

  it("never counts a save twice while a batch is sending", () => {
    const receive = { id: "k1", url: "/api/stock/items/a/receive", body: { qty: "1" } };
    const use = { id: "k2", url: "/api/stock/items/a/use", body: { qty: "1" } };
    const extra = { id: "k3", url: "/api/stock/items/a/receive", body: { qty: "2" } };
    const waiting = [receive, use, extra];
    const base = { itemId: "a", sent: [], waiting };
    assert.equal(projectOnHand({ ...base, qty: 4, revision: 10, appliedKeys: [] }).qty, 6);
    // A refresh lands mid-batch with the first save already applied.
    const mid = projectOnHand({ ...base, qty: 5, revision: 11, appliedKeys: ["k1"] });
    assert.deepEqual([mid.booked, mid.qty, mid.waiting], [5, 6, true]);

    const sent = [toSentSave(receive, { revision: 11, item: { id: "a", qtyOnHand: 5 }, movement: { id: "m1" } })];
    // Older data on screen still shows the confirmed number.
    const held = projectOnHand({ ...base, sent, qty: 4, revision: 10, appliedKeys: [] });
    assert.deepEqual([held.booked, held.qty, held.newer.length], [5, 6, 1]);
    const done = projectOnHand({ itemId: "a", sent, waiting: [], qty: 7, revision: 12, appliedKeys: ["k1"] });
    assert.deepEqual([done.qty, done.waiting, done.newer.length], [7, false, 0]);
  });

  it("ignores older item responses", () => {
    assert.equal(isStaleResponse({ revision: 12, seq: 2 }, { revision: 11, seq: 3 }), true);
    assert.equal(isStaleResponse({ revision: 12, seq: 2 }, { revision: 13, seq: 1 }), false);
    assert.equal(isStaleResponse({ revision: 12, seq: 2 }, { revision: 12, seq: 1 }), true);
    assert.equal(isStaleResponse({ revision: null, seq: 0 }, { revision: 1, seq: 1 }), false);
  });

  it("reports each sent save and keeps saves queued during a send", async () => {
    const store = memoryStore([{ id: "one", url: "/a", body: {} }]);
    const done: string[] = [];
    const left = await flushWaitingSaves(
      store,
      async () => {
        enqueueSave(store, { id: "two", url: "/a", body: {} });
        return { ok: true, status: 200 };
      },
      (row) => done.push(row.id),
    );
    assert.deepEqual(done, ["one"]);
    assert.deepEqual(left.map((row) => row.id), ["two"]);
  });
});
