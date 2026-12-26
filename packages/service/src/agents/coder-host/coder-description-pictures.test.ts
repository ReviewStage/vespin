import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import {
  readDescriptionAttachment,
  type StoredDescriptionFile,
} from "@repo/database/models/description-attachments";
import { readTask } from "@repo/database/models/task-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import { descriptionSections } from "@repo/features/description-sections";
import { PICTURE_TYPE } from "@repo/features/picture-wire";
import { unparsedWire } from "@repo/wire";
import { m4aBytes, mp4Padded } from "@repo/wire/testing";
import { Effect, Layer, Option } from "effect";
import { Base64 } from "effect/encoding";
import { ACTION_RESULT_STATUS } from "../../core.js";
import { BlobStore } from "../../storage/blob-store.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  DESCRIPTION_EDIT_REFUSAL,
  EDIT_DESCRIPTION_TOOL,
  recordDescriptionEdit,
} from "./description-edit.js";
import type { InboxSandboxDoor } from "./inbox-image.js";

const SCREENSHOT = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 9,
]);

function sandboxWith(files: Readonly<Record<string, Uint8Array>>): InboxSandboxDoor {
  const byPath = new Map(
    Object.entries(files).map(([path, bytes]) => [
      posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, path),
      bytes,
    ]),
  );

  return () =>
    Promise.resolve({
      checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      readFile: ({ path }: { path: string }) => {
        const bytes = byPath.get(path);

        if (bytes === undefined) return Promise.resolve(null);

        return Promise.resolve(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(bytes);
              controller.close();
            },
          }),
        );
      },
    });
}

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const openAgentTask = Effect.gen(function* () {
  const owner = yield* openAccount;
  const teammate = yield* openAccount;
  const outsider = yield* openAccount;
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const task = yield* createTask(owner, { organizationId: workspace, name: "Invites" });

  const started = yield* createAgent(owner, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    repository: "acme/relay",
    descriptionSnapshot: "# Invites\n",
    prompt: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  const agentId = Option.getOrThrow(started).agent.id;

  return { owner, teammate, outsider, taskId: task.id, agentId };
});

function pictureCall(path: string) {
  return {
    notes: [],
    pictures: [
      {
        section: "Approach",
        path,
        alt: "Members page with two pending invites",
        caption: "Pending invites sit in the list",
      },
    ],
  };
}

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("edit_description's pictures", (it) => {
  it.effect(
    "a screenshot lands as its line under its section, kept as a picture every member reads and nobody else does, in a save that is the agent's, and the answer carries none of its bytes",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, outsider, taskId, agentId } = yield* openAgentTask;
        const sandbox = sandboxWith({ "shots/members.png": SCREENSHOT });

        const input = {
          pictures: pictureCall("shots/members.png").pictures,
          notes: [{ kind: "add", section: "Approach", text: "- The members page lists invites." }],
        };

        const answer = yield* recordDescriptionEdit(
          { userId: owner, taskId },
          { agentId },
          unparsedWire(input),
          0,
          sandbox,
        );

        assert.deepEqual(answer, { status: ACTION_RESULT_STATUS.ACCEPTED, taken: 2 });
        assert.equal(JSON.stringify(answer).includes(Base64.encode(SCREENSHOT)), false);
        const stored = Option.getOrThrow(yield* readTask(yield* memberDb(owner), taskId));

        const approach = descriptionSections(stored.text).find(
          ({ heading }) => heading === "Approach",
        );

        const line = approach?.text.split("\n").at(-1) ?? "";

        const [, address] =
          /^!\[Members page with two pending invites\]\((\S+) "Pending invites sit in the list"\)$/u.exec(
            line,
          ) ?? [];

        assert.ok(address, line);
        assert.ok(approach?.text.includes("- The members page lists invites.\n\n![Members page"));
        const named = descriptionAttachmentOf(address);
        assert.equal(named?.taskId, taskId);

        if (named === undefined) return;

        for (const member of [owner, teammate]) {
          const read: Option.Option<StoredDescriptionFile> = yield* readDescriptionAttachment(
            member,
            taskId,
            named.attachmentId,
          );

          assert.deepEqual(
            Option.map(read, ({ contentType }) => contentType),
            Option.some(PICTURE_TYPE.PNG),
          );
          assert.deepEqual(
            Option.map(read, ({ body }) => [...blobs.bytesOf(body)]),
            Option.some([...SCREENSHOT]),
          );
        }

        assert.ok(
          Option.isNone(yield* readDescriptionAttachment(outsider, taskId, named.attachmentId)),
        );
        assert.deepEqual(
          stored.agentEdits.map((edit) => [edit.agentId, edit.notes.length]),
          [[agentId, 2]],
        );
      }),
  );

  it.effect("a sound clip of tens of MB is kept as the description's clip", () =>
    Effect.gen(function* () {
      const { owner, taskId, agentId } = yield* openAgentTask;
      const sandbox = sandboxWith({ "clips/voice.m4a": mp4Padded(m4aBytes(), 10_000_000) });

      const answer = yield* recordDescriptionEdit(
        { userId: owner, taskId },
        { agentId },
        unparsedWire(pictureCall("clips/voice.m4a")),
        0,
        sandbox,
      );

      assert.deepEqual(answer, { status: ACTION_RESULT_STATUS.ACCEPTED, taken: 1 });
    }),
  );

  it.effect("a picture on a server without file storage is refused with no retry offered", () =>
    Effect.gen(function* () {
      const { owner, taskId, agentId } = yield* openAgentTask;

      const answer = yield* recordDescriptionEdit(
        { userId: owner, taskId },
        { agentId },
        unparsedWire(pictureCall("shots/members.png")),
        0,
        sandboxWith({ "shots/members.png": SCREENSHOT }),
      ).pipe(Effect.provideService(BlobStore, BlobStore.defaultValue()));

      assert.deepEqual(answer, {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason:
          "Not saved: file storage is not configured on this server, so no picture or file can be added. Do not retry with pictures; save the notes without them.",
      });
    }),
  );

  it.effect("the turn's cap on notes is the one the tool's description states", () =>
    Effect.gen(function* () {
      const { owner, taskId, agentId } = yield* openAgentTask;
      const stated = Number(/at most (\d+) notes/u.exec(EDIT_DESCRIPTION_TOOL.description)?.[1]);
      const input = { notes: [{ kind: "add", section: "Approach", text: "- One more." }] };

      const editAfter = (taken: number) =>
        recordDescriptionEdit(
          { userId: owner, taskId },
          { agentId },
          unparsedWire(input),
          taken,
          sandboxWith({}),
        );

      assert.deepEqual(yield* editAfter(stated), {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: DESCRIPTION_EDIT_REFUSAL.TOO_MANY,
      });
      assert.deepEqual(yield* editAfter(stated - 1), {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        taken: 1,
      });
    }),
  );
});
