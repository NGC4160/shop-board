import { isReadOnlyStorage, READ_ONLY_MESSAGE } from "@/lib/storage-mode";
import { authorizePartsWrite, isPartsWriteConfigured } from "@/lib/parts-auth";
import { partsRevisionConflict } from "@/lib/parts-revision";
import { removePartLine, upsertPartLine } from "@/lib/parts";
import {
  applyIncomingPartsPut,
  emptySharedPartsDocument,
  replacePartsLines,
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

function revisionConflictResponse(
  request: Request,
  current: SharedPartsDocument | null,
): Response | null {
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
    return json({ ok: true, empty: true, configured: false, parts: [], ...(isReadOnlyStorage() ? { readOnly: true } : {}) });
  }
  try {
    const doc = await readSharedParts();
    if (!doc) return json({ ok: true, empty: true, configured: true, parts: [], revision: 0 });
    return json({ ok: true, empty: false, configured: true, ...doc });
  } catch (error) {
    console.error("Shared parts read failed", error);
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
 * Shop-floor snapshot write. No PARTS_WRITE_TOKEN — same open pattern as
 * PUT /api/board — so Ryan/Jesse can edit in a browser. Putting the bot token
 * on this page would also unlock POST/DELETE. Merges by line so a stale
 * tablet cannot wipe rows added after it loaded. Optional If-Match uses
 * revision or the legacy updatedAt. Writes ngc-parts-board.json only.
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
      const conflict = revisionConflictResponse(request, current);
      if (conflict) return conflict;
      const result = applyIncomingPartsPut(current, body);
      if (!result.ok) return json({ ok: false, error: result.error }, 400);
      const next = result.doc;
      await writeSharedParts(next);
      return json({
        ok: true,
        empty: next.parts.length === 0,
        configured: true,
        wrote: true,
        ...next,
      });
    } catch (error) {
      console.error("Shared parts write failed", error);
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

async function upsertFromRequest(request: Request) {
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
      const conflict = revisionConflictResponse(request, current);
      if (conflict) return conflict;
      const result = upsertPartLine(current.parts, body);
      if (!result.ok) return json({ ok: false, error: result.error }, 400);
      const next = replacePartsLines(current, result.parts, Date.now());
      await writeSharedParts(next);
      return json({
        ok: true,
        empty: next.parts.length === 0,
        configured: true,
        wrote: true,
        upserted: result.line,
        ...next,
      });
    } catch (error) {
      console.error("Parts upsert failed", error);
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
 * Token-gated upsert for the Parts process.
 * Authorization: Bearer $PARTS_WRITE_TOKEN
 * Also accepted: Authorization: Token …, X-Parts-Write-Token, X-Api-Key.
 * Body: one part line with a stable `id`. Merges into the parts store only.
 * Optional If-Match: current `revision` or legacy `updatedAt`. Mismatch → 409.
 */
export async function POST(request: Request) {
  return upsertFromRequest(request);
}

/**
 * Same token and body as POST. Partial update of one line by stable `id`.
 * Omitted fields stay. Optional If-Match works the same as POST.
 */
export async function PATCH(request: Request) {
  return upsertFromRequest(request);
}

/**
 * Token-gated remove for the Parts process (same key as POST).
 * Target: `?id=` or JSON `{ "id": "…" }`. Removes that line only.
 * Optional If-Match: current `revision` or legacy `updatedAt`.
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
      const conflict = revisionConflictResponse(request, current);
      if (conflict) return conflict;
      const result = removePartLine(current.parts, target.incoming);
      if (!result.ok) {
        return json({ ok: false, error: result.error }, result.missing ? 404 : 400);
      }
      const next = replacePartsLines(current, result.parts, Date.now());
      await writeSharedParts(next);
      return json({
        ok: true,
        empty: next.parts.length === 0,
        configured: true,
        wrote: true,
        removed: result.removed,
        ...next,
      });
    } catch (error) {
      console.error("Parts delete failed", error);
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
