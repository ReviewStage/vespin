import assert from "node:assert/strict";
import { Schema } from "effect";
import { test } from "vitest";
import { GithubApprovalRequestSchema } from "../github-approval-request-json.js";

const decode = Schema.decodeUnknownSync(GithubApprovalRequestSchema);

test("a stored GitHub approval request round-trips, with whoever asked or without", () => {
  for (const requestedByUserId of ["ada", null]) {
    const stored = { requestedByUserId, requestedAt: "2026-12-31T12:00:00.000Z" };

    assert.deepEqual(Schema.encodeSync(GithubApprovalRequestSchema)(decode(stored)), stored);
  }
});

test.each([
  { requestedAt: "2026-12-31T12:00:00.000Z" },
  { requestedByUserId: "ada" },
  { requestedByUserId: 1, requestedAt: "2026-12-31T12:00:00.000Z" },
  { requestedByUserId: "ada", requestedAt: "yesterday" },
])("%j is no GitHub approval request", (stored) => {
  assert.throws(() => decode(stored));
});
