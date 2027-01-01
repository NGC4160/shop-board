import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { enqueueSave, flushWaitingSaves, nextRetryMs, sentChangesLabel, type QueueStore, type WaitingSave } from "@/lib/stock/offline-queue";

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

  it("backs off retries up to 8 seconds", () => {
    assert.equal(nextRetryMs(0), 1000);
    assert.equal(nextRetryMs(3), 8000);
    assert.equal(nextRetryMs(8), 8000);
  });

  it("names a finished send Sent 2 changes", () => {
    assert.equal(sentChangesLabel(1), "Sent 1 change");
    assert.equal(sentChangesLabel(2), "Sent 2 changes");
  });
});
