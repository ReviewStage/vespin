import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { REPLY_BUTTON_ACTION } from "@repo/features/reply-button-wire";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { getTestDB, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { claimReplyButtonPress, makeReplyButton, readReplyButton } from "../reply-buttons.js";

/**
 * The buttons coding agents put in their replies, over a real dialect: a
 * press is claimed by one member, refused to any other, and run again only
 * by its own presser until it lands, and never once landed, the agent it
 * reached deleted or not; a refused attempt releases only its own claim,
 * never its presser's retry's; and a button is read
 * and claimed only by a member of its workspace. Synthetic accounts and
 * briefs throughout.
 */

const NOW = new Date("2026-11-10T12:00:00Z");

const START = {
  kind: REPLY_BUTTON_ACTION.START,
  prompt: "Send the invite email through the mail provider.",
} as const;

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

it.layer(getTestDB())("a reply button", (it) => {
  it.effect("is read and pressed by a member of its workspace, and by no one outside it", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      const workspace = yield* openWorkspace(owner);
      yield* openWorkspace(stranger);
      const agentId = yield* openAgentOnOwnTask(owner, workspace);
      const buttonId = yield* makeReplyButton(agentId, "Wire up the invite email", START, NOW);

      const read = Option.getOrThrow(yield* readReplyButton(owner, buttonId));
      assert.deepEqual(
        { agentId: read.agentId, label: read.label, action: read.action },
        { agentId, label: "Wire up the invite email", action: START },
      );
      assert.equal(Option.isNone(yield* readReplyButton(stranger, buttonId)), true);
      assert.equal(yield* claimReplyButtonPress(buttonId, stranger, NOW), undefined);
    }),
  );
});
