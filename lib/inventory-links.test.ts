import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as inventoryApi from "../app/api/inventory/route.ts";
import { PartsApp } from "../components/parts/parts-app";
import { BoardNav } from "../components/shop/board-nav";
import nextConfig from "../next.config.ts";
import { DOC_KEYS, openTarget, storedDoc } from "./supabase/cli.ts";
import { setSupabaseFetchForTests } from "./supabase/client.ts";
import { fakePartsResponse } from "./testing/fake-snapshots.ts";
import { fakeSupabase, liveEnv } from "./testing/fake-supabase.ts";
import { useEnv } from "./testing/fakes.ts";

const noop = () => undefined;
const render = (element: ReactElement) =>
  renderToStaticMarkup(h(AppRouterContext.Provider, { value: { push: noop, replace: noop, refresh: noop, prefetch: noop } as never }, h(PathnameContext.Provider, { value: "/tech" }, element)));

describe("one inventory app", () => {
  it("links to NGC Inventory from the boards", () => {
    for (const current of ["aging", "parts"] as const) assert.match(render(h(BoardNav, { current })), /href="\/stock"[^>]*>NGC Inventory</);
    assert.match(render(h(PartsApp)), /href="\/stock"[^>]*>(<svg[\s\S]*?<\/svg>)?Open NGC Inventory</);
  });

  it("retires the old page and sends its address to /stock", async () => {
    for (const gone of ["app/inventory", "components/inventory", "lib/inventory-store.ts"]) assert.equal(existsSync(gone), false, gone);
    assert.deepEqual(await nextConfig.redirects!(), [{ source: "/inventory", destination: "/stock", permanent: false }]);
    for (const dir of ["app", "components"]) {
      for (const file of (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.(tsx|css)$/.test(f))) {
        assert.doesNotMatch(readFileSync(path.join(dir, file), "utf8"), /"\/inventory"|inventory-sheet|inventory-col/, file);
      }
    }
  });

  it("keeps /api/inventory and its records working", async () => {
    const fake = await fakeSupabase();
    setSupabaseFetchForTests(fake.fetcher);
    const restore = useEnv({ ...liveEnv, PARTS_WRITE_TOKEN: "t" });
    try {
      const store = await openTarget("live", liveEnv);
      const { version, updatedAt, revision, parts, inventory } = fakePartsResponse();
      await store.write(DOC_KEYS.parts, { version, updatedAt, revision, parts, inventory }, null);
      assert.equal((await (await inventoryApi.GET()).json()).inventory.length, 57);
      const wrote = await inventoryApi.POST(new Request("http://localhost/api/inventory", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ id: "fake-inv-50", partName: "Fake item 50", qtyOnHand: 99 }) }));
      assert.equal(wrote.status, 200);
      const saved = storedDoc(await store.read(DOC_KEYS.parts)) as { inventory: { id: string; qtyOnHand: number }[] };
      assert.equal(saved.inventory.find((row) => row.id === "fake-inv-50")!.qtyOnHand, 99);
    } finally {
      restore();
      setSupabaseFetchForTests(null);
      await fake.close();
    }
  });
});
