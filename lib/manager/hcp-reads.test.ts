import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOpenHcpWorkStatus } from "../hcp.ts";

describe("manager HCP open reads", () => {
  it("keeps in-progress jobs and drops completed ones", () => {
    assert.equal(isOpenHcpWorkStatus("in progress"), true);
    assert.equal(isOpenHcpWorkStatus("scheduled"), true);
    assert.equal(isOpenHcpWorkStatus("complete unrated"), false);
    assert.equal(isOpenHcpWorkStatus("pro canceled"), false);
  });
});
