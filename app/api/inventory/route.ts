import { isReadOnlyStorage, READ_ONLY_MESSAGE } from "@/lib/storage-mode";
import { authorizePartsWrite, isPartsWriteConfigured } from "@/lib/parts-auth";
import { partsRevisionConflict } from "@/lib/parts-revision";
import { softDeleteInventoryItem, upsertInventoryItem } from "@/lib/inventory";
import {
  applyIncomingInventoryPut,
  emptySharedPartsDocument,
  replaceInventoryItems,
  type SharedPartsDocument,
} from "@/lib/parts-board";
import {
  enqueuePartsMutation,
  isPartsStoreConfigured,
  readSharedParts,
  writeSharedParts,
} from "@/lib/parts-board-backend";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noStore });
}

function partsWriteUnauthorized(request: Request): Response | null {
  if (!isPartsWriteConfigured()) {
    return json(
      {
        ok: false,
        error: "PARTS_WRITE_TOKEN is not configured on this deployment.",
      },
      503,
    );
  }
  if (!authorizePartsWrite(request)) {
    return json({ ok: false, error: "Unauthorized" }, 401);
  }
  return null;
}

function revisionConflict(request: Request, current: SharedPartsDocument | null): Response | null {
  const conflict = partsRevisionConflict(request, current);
  if (!conflict.conflict) return null;
  return json(
    {
      ok: false,
      error: "Revision conflict",
      revision: conflict.revision,
      updatedAt: conflict.updatedAt,
    },
    409,
  );
}

function partsStoreUnavailable(): Response | null {
  if (isPartsStoreConfigured()) return null;
  if (isReadOnlyStorage()) return json({ ok: false, configured: false, readOnly: true, error: READ_ONLY_MESSAGE }, 403);
  return json(
    {
      ok: false,
      configured: false,
      error:
        "Shared parts store is not configured. Add a Vercel Blob store and set BLOB_READ_WRITE_TOKEN.",
    },
    503,
  );
}

/** Prefer `?id=`; otherwise the JSON body (same `{ id }` shape as POST). */
async function readDeleteTarget(request: Request): Promise<
  { ok: true; incoming: unknown } | { ok: false; response: Response }
> {
  const queryId = new URL(request.url).searchParams.get("id");
  const raw = await request.text();
  let body: unknown = null;
  if (raw.trim()) {
    try {
      body = JSON.parse(raw);
    } catch {
      if (!queryId?.trim()) return { ok: false, response: json({ ok: false, error: "Invalid JSON" }, 400) };
    }
  }
  return { ok: true, incoming: queryId?.trim() ? queryId : body };
}

export async function GET() {
  if (!isPartsStoreConfigured()) {
    return json({ ok: true, empty: true, configured: false, inventory: [], parts: [], ...(isReadOnlyStorage() ? { readOnly: true } : {}) });
  }
  try {
    const doc = await readSharedParts();
    if (!doc) {
      return json({ ok: true, empty: true, configured: true, inventory: [], parts: [] });
    }
    return json({ ok: true, empty: doc.inventory.length === 0, configured: true, ...doc });
  } catch (error) {
    console.error("Shared inventory read failed", error);
    return json(
      {
        ok: false,
        empty: false,
        configured: true,
        error: "Shared parts store could not be read",
      },
      502,
    );
  }
}

/**
 * Shop-floor inventory edit. Same open PUT as the parts board, revision-aware
 * via updatedAt (and If-Match when the client sends it). Writes the shared
 * parts document only — parts lines are left as stored, and this does not
 * re-sync links. Qty, mins, unit value, and part number stay inventory-owned.
 */
export async function PUT(request: Request) {
  if (!isPartsStoreConfigured()) {
    if (isReadOnlyStorage()) return json({ ok: false, configured: false, readOnly: true, error: READ_ONLY_MESSAGE }, 403);
    return json(
      {
        ok: false,
        configured: false,
        error:
          "Shared parts store is not configured. Add a Vercel Blob store and set BLOB_READ_WRITE_TOKEN.",
      },
      503,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }

  return enqueuePartsMutation(async () => {
    try {
      const current = await readSharedParts();
      const conflict = revisionConflict(request, current);
      if (conflict) return conflict;
      const result = applyIncomingInventoryPut(current, body);
      if (!result.ok) return json({ ok: false, error: result.error }, 400);
      const next = result.doc;
      await writeSharedParts(next);
      return json({
        ok: true,
        empty: next.inventory.length === 0,
        configured: true,
        wrote: true,
        ...next,
      });
    } catch (error) {
      console.error("Shared inventory write failed", error);
      return json(
        {
          ok: false,
          configured: true,
          error: "Shared parts store could not be written",
        },
        502,
      );
    }
  });
}

/**
 * Token-gated upsert for one inventory row.
 * Authorization: Bearer $PARTS_WRITE_TOKEN
 */
export async function POST(request: Request) {
  const denied = partsWriteUnauthorized(request);
  if (denied) return denied;
  const unavailable = partsStoreUnavailable();
  if (unavailable) return unavailable;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }

  return enqueuePartsMutation(async () => {
    try {
      const current = (await readSharedParts()) ?? emptySharedPartsDocument();
      const conflict = revisionConflict(request, current);
      if (conflict) return conflict;
      const result = upsertInventoryItem(current.inventory, body);
      if (!result.ok) return json({ ok: false, error: result.error }, 400);
      const next = replaceInventoryItems(current, result.items, Date.now());
      await writeSharedParts(next);
      return json({
        ok: true,
        empty: next.inventory.length === 0,
        configured: true,
        wrote: true,
        upserted: result.item,
        ...next,
      });
    } catch (error) {
      console.error("Inventory upsert failed", error);
      return json(
        {
          ok: false,
          configured: true,
          error: "Shared parts store could not be written",
        },
        502,
      );
    }
  });
}

/**
 * Token-gated soft-delete (sets deletedAt). Same Bearer token as POST.
 * Target: `?id=` or JSON `{ "id": "…" }`.
 */
export async function DELETE(request: Request) {
  const denied = partsWriteUnauthorized(request);
  if (denied) return denied;
  const unavailable = partsStoreUnavailable();
  if (unavailable) return unavailable;

  const target = await readDeleteTarget(request);
  if (!target.ok) return target.response;

  return enqueuePartsMutation(async () => {
    try {
      const current = (await readSharedParts()) ?? emptySharedPartsDocument();
      const conflict = revisionConflict(request, current);
      if (conflict) return conflict;
      const result = softDeleteInventoryItem(current.inventory, target.incoming);
      if (!result.ok) {
        return json({ ok: false, error: result.error }, result.missing ? 404 : 400);
      }
      const next = replaceInventoryItems(current, result.items, Date.now());
      await writeSharedParts(next);
      return json({
        ok: true,
        empty: next.inventory.length === 0,
        configured: true,
        wrote: true,
        removed: result.removed,
        ...next,
      });
    } catch (error) {
      console.error("Inventory delete failed", error);
      return json(
        {
          ok: false,
          configured: true,
          error: "Shared parts store could not be written",
        },
        502,
      );
    }
  });
}
