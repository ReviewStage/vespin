import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { Effect } from "effect";
import { memberDb } from "../../core/scoped-db.js";
import { getTestDB, openAccount, openManagerAgent, openWorkspace } from "../../testing/index.js";
import { readInboxMessageVersions } from "../inbox-message-versions.js";
import {
  deleteOwnManagerChatThread,
  editManagerChatMessage,
  editManagerSaid,
  type ManagerChatWrite,
  writeManagerChatMessage,
} from "../manager-chat-messages.js";

const SENT = new Date("2026-12-10T12:00:00Z");
const FIRST_EDIT = new Date("2026-12-10T12:05:00Z");
const SECOND_EDIT = new Date("2026-12-10T12:09:00Z");

const written = (agentId: string, write: Partial<ManagerChatWrite>): ManagerChatWrite => ({
  agentId,
  id: "a1b2c3d4",
  clientKey: randomUUID(),
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: "Ship the new icon?",
  attachments: [],
  inReplyTo: null,
  broadcast: false,
  turnId: null,
  lineId: null,
  now: SENT,
  ...write,
});

it.layer(getTestDB())("a chat message's earlier versions", (it) => {
  it.effect("each edit keeps the words it replaced, read newest first by its chat alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
      yield* writeManagerChatMessage(yield* memberDb(owner), written(manager.id, {}));
      const edit = { userId: owner, managerId: manager.id, messageId: "a1b2c3d4" };

      yield* editManagerSaid({ ...edit, text: "Ship the new icon today?", now: FIRST_EDIT });
      yield* editManagerSaid({ ...edit, text: "Shipped the new icon.", now: SECOND_EDIT });

      const read = { agentId: manager.id, messageId: "a1b2c3d4", rowId: null };

      assert.deepEqual(
        {
          owner: yield* readInboxMessageVersions(owner, read),
          stranger: yield* readInboxMessageVersions(stranger, read),
        },
        {
          owner: [
            { text: "Ship the new icon today?", writtenAt: FIRST_EDIT },
            { text: "Ship the new icon?", writtenAt: SENT },
          ],
          stranger: [],
        },
      );
    }),
  );

  it.effect(
    "a member's edit to the same words keeps nothing nor moves when they were written, and a deleted thread keeps none",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const manager = yield* openManagerAgent(owner, yield* openWorkspace(owner));
        const member = { authorKind: MANAGER_CHAT_AUTHOR.PERSON, authorUserId: owner };
        yield* writeManagerChatMessage(
          yield* memberDb(owner),
          written(manager.id, { ...member, text: "Stop" }),
        );
        const edit = { agentId: manager.id, messageId: "a1b2c3d4" };
        const read = { ...edit, rowId: null };

        yield* editManagerChatMessage(yield* memberDb(owner), {
          ...edit,
          text: "Stop",
          now: FIRST_EDIT,
        });
        const unchanged = yield* readInboxMessageVersions(owner, read);
        yield* editManagerChatMessage(yield* memberDb(owner), {
          ...edit,
          text: "Stop all drafts",
          now: SECOND_EDIT,
        });
        const changed = yield* readInboxMessageVersions(owner, read);
        yield* deleteOwnManagerChatThread(yield* memberDb(owner), manager.id, "a1b2c3d4");

        assert.deepEqual(
          {
            unchanged,
            changed,
            deleted: yield* readInboxMessageVersions(owner, read),
          },
          { unchanged: [], changed: [{ text: "Stop", writtenAt: SENT }], deleted: [] },
        );
      }),
  );
});
