import assert from "node:assert/strict";
import { managerCreateRequestSchema } from "@repo/wire/agents";
import { Exit, Schema } from "effect";
import { test } from "vitest";

const WORKSPACE_ID = "Q7mXk2vR9tLpW4nB8cYhJ3dF6sGzA1eU";

test("a Manager's request may give a personal name, trimmed, at most 80 characters, or none", () => {
  const read = Schema.decodeUnknownExit(managerCreateRequestSchema);

  const named = (personalName?: string | null) =>
    Exit.map(
      read({
        idempotencyKey: "create-billing",
        workspaceId: WORKSPACE_ID,
        name: "Billing",
        ...(personalName === undefined ? undefined : { personalName }),
        runsOn: { machine: "vercel" },
        model: "anthropic/claude-opus-5.5",
        effort: "high",
      }),
      (request) => request.personalName,
    );

  assert.deepEqual(named(), Exit.succeed(undefined));
  assert.deepEqual(named(null), Exit.succeed(null));
  assert.deepEqual(named(` ${"a".repeat(80)} `), Exit.succeed("a".repeat(80)));
  assert.ok(Exit.isFailure(named("a".repeat(81))));
});

test("a Manager's request names its workspace by the id the auth service minted", () => {
  const request = Schema.decodeUnknownSync(managerCreateRequestSchema)({
    idempotencyKey: "create-billing",
    workspaceId: WORKSPACE_ID,
    name: "Billing",
    repositories: ["acme/relay"],
    runsOn: { machine: "vercel" },
    model: "anthropic/claude-opus-5.5",
    effort: "high",
  });

  assert.equal(request.workspaceId, WORKSPACE_ID);
});
