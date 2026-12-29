import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { emptySharedPartsDocument } from "./parts-board.ts";
import {
  nextPartsRevision,
  partsDocumentRevision,
  partsRevisionConflict,
  readIfMatchToken,
} from "./parts-revision.ts";

describe("parts revision", () => {
  it("treats a missing revision as 0 and bumps on the next write", () => {
    assert.equal(partsDocumentRevision(null), 0);
    assert.equal(partsDocumentRevision(emptySharedPartsDocument(1)), 0);
    assert.equal(nextPartsRevision(null), 1);
    const current = { ...emptySharedPartsDocument(10), revision: 4 };
    assert.equal(partsDocumentRevision(current), 4);
    assert.equal(nextPartsRevision(current), 5);
  });

  it("accepts If-Match as revision or legacy updatedAt, and 409s a stale token", () => {
    const current = { ...emptySharedPartsDocument(99), revision: 3, updatedAt: 99 };
    const matchRevision = new Request("http://localhost/api/parts", {
      headers: { "if-match": '"3"' },
    });
    const matchUpdatedAt = new Request("http://localhost/api/parts", {
      headers: { "if-match": "99" },
    });
    const stale = new Request("http://localhost/api/parts", {
      headers: { "if-match": "2" },
    });
    const omitted = new Request("http://localhost/api/parts");
    assert.equal(readIfMatchToken(matchRevision), "3");
    assert.deepEqual(partsRevisionConflict(matchRevision, current), { conflict: false });
    assert.deepEqual(partsRevisionConflict(matchUpdatedAt, current), { conflict: false });
    assert.deepEqual(partsRevisionConflict(omitted, current), { conflict: false });
    assert.deepEqual(partsRevisionConflict(stale, current), {
      conflict: true,
      revision: 3,
      updatedAt: 99,
    });
  });
});
