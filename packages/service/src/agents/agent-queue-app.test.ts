import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { agentBootOf } from "@repo/database/models/agent-boot-store";
import { claimQueueHead, type QueuedMessageRow } from "@repo/database/models/agent-queue-store";
import { type Agent, readAgent } from "@repo/database/models/agent-store";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  madeChiefOfStaffInPlace,
  openTaskAgent,
} from "@repo/database/testing";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import {
  AGENT_ATTACHMENT_TYPE,
  agentQueueAnswerSchema,
  attachmentUploadAnswerSchema,
  MANAGER_ROLE,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import type { WireBoundaryInput } from "@repo/wire";
import { mp4Bytes, noNetwork } from "@repo/wire/testing";
import { Clock, Effect, Layer, Option } from "effect";
import { vi } from "vitest";
import { HOSTED_API_ERROR, RUN_EVENT, RUN_STATUS, sessionKey } from "../core.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  AGENT_ATTACHMENT_UPLOADS,
  AGENT_PICTURE,
  AGENT_QUEUE,
  type Answer,
  fakeAgentSessions,
  messagedAgent,
  readAnswer,
  receiptOf,
  request,
  SIZED_PNG,
  sessionCookieOf,
} from "../testing/agents-app-support.js";
import { queueAtTurnEnd, sendQueued } from "./coder-host/agent-queue.js";
import { bootBecameReady } from "./coder-host/boot.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

it.layer(SUITE)("an agent's queue", (it) => {
  const queueChanged = (
    ask: (request: Request) => Effect.Effect<Answer>,
    owner: string,
    agentId: string,
    change: WireBoundaryInput,
  ) =>
    Effect.map(
      ask(request(AGENT_QUEUE, owner, { method: "POST", id: agentId, body: change })),
      (answered) => readAnswer(agentQueueAnswerSchema, HOSTED_HTTP_STATUS.OK, answered).queue,
    );

  const SHOT = {
    name: "flow.png",
    mediaType: AGENT_ATTACHMENT_TYPE.PNG,
    data: Buffer.from(SIZED_PNG).toString("base64"),
  };

  const SPEC = {
    name: "spec.pdf",
    mediaType: AGENT_ATTACHMENT_TYPE.PDF,
    data: Buffer.from("%PDF-1.4").toString("base64"),
  };

  const handedFiles = (agentSessions: ReturnType<typeof fakeAgentSessions>) =>
    receiptOf(agentSessions.sent.at(-1)?.message.message).flatMap((part) =>
      part.type === "file" ? [part.filename] : [],
    );

  const heldWithImage = (agentSessions: ReturnType<typeof fakeAgentSessions>) =>
    Effect.gen(function* () {
      const started = yield* messagedAgent(agentSessions, { running: true });
      const { agent, ask, owner } = started;

      const [message] = (yield* queueChanged(ask, owner, agent.id, {
        change: QUEUE_CHANGE.ADD,
        text: "Match this.",
        id: randomUUID(),
        attachments: [SHOT],
      })).messages;

      assert.ok(message !== undefined);
      yield* queueChanged(ask, owner, agent.id, {
        change: QUEUE_CHANGE.HOLD,
        messageId: message.id,
        held: true,
      });

      return { ...started, message };
    });

  it.effect(
    "a queued image is read by its id as a picture of the agent, by whoever reads the agent alone; an edit saved with other files replaces it, words and all, and the turn's end hands the agent the saved files",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { agent, ask, fetch, owner, other, message, target, writer, turnId, github } =
          yield* heldWithImage(agentSessions);

        const fileId = message.files?.[0]?.id;
        assert.ok(fileId !== undefined, "the queue names the file by an id");

        const read = (bearer: string) =>
          fetch(request(AGENT_PICTURE, bearer, { id: agent.id, picture: fileId }));

        const served = yield* read(owner);
        assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
        assert.deepEqual(
          new Uint8Array(yield* Effect.promise(() => served.arrayBuffer())),
          SIZED_PNG,
        );
        assert.equal(
          (yield* read(other)).status,
          HOSTED_HTTP_STATUS.NOT_FOUND,
          "an account that cannot read the agent reads none of its queue's files",
        );

        const saved = yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.EDIT,
          messageId: message.id,
          text: "",
          attachments: [SPEC],
        });

        assert.deepEqual(
          saved.messages.map((each) => [each.text, each.files?.map((file) => file.name)]),
          [["", ["spec.pdf"]]],
        );
        yield* writer.consume(target, {
          kind: RUN_EVENT.TURN_ENDED,
          conversationId: sessionKey(target.conversationId),
          turnId,
          sequence: 2,
          status: RUN_STATUS.SUCCEEDED,
          responseIds: [],
          at: 0,
        });
        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));
        yield* queueAtTurnEnd(
          (account) => Effect.succeed(agentSessions.agentSessions(`deployment:${account}`)),
          stored,
        ).pipe(Effect.provide(Layer.mergeAll(github.layer, noNetwork)));

        assert.deepEqual(handedFiles(agentSessions), ["spec.pdf"]);
      }),
  );

  it.effect("a queued video kept by upload is read by its id as the stored video, whole", () =>
    Effect.gen(function* () {
      vi.stubEnv("BETTER_AUTH_SECRET", "fixture-auth-secret-of-thirty-two-characters");

      const { agent, ask, fetch, owner, blobs } = yield* messagedAgent(fakeAgentSessions(), {
        running: true,
      });

      const video = new Uint8Array(5_000_000);
      video.set(mp4Bytes(4, 3));

      const presigned = readAnswer(
        attachmentUploadAnswerSchema,
        HOSTED_HTTP_STATUS.OK,
        yield* ask(
          request(AGENT_ATTACHMENT_UPLOADS, owner, {
            method: "POST",
            body: { mediaType: "video/mp4", byteCount: video.byteLength },
          }),
        ),
      );

      blobs.acceptUpload(presigned.url, "video/mp4", video);

      const [message] = (yield* queueChanged(ask, owner, agent.id, {
        change: QUEUE_CHANGE.ADD,
        text: "Watch this.",
        id: randomUUID(),
        attachments: [
          {
            name: "Screen Recording.mov",
            mediaType: "video/mp4",
            upload: presigned.upload,
            byteCount: video.byteLength,
          },
        ],
      })).messages;

      const fileId = message?.files?.[0]?.id;
      assert.ok(fileId !== undefined, "the queue names the file by an id");

      const asked = request(AGENT_PICTURE, owner, { id: agent.id, picture: fileId });
      asked.headers.set("sec-fetch-mode", "cors");
      const served = yield* fetch(asked);

      assert.equal(served.status, HOSTED_HTTP_STATUS.OK);
      assert.equal(
        (yield* Effect.promise(() => served.arrayBuffer())).byteLength,
        video.byteLength,
      );
    }),
  );

  const queuedBehindEndedTurn = (
    agentSessions: ReturnType<typeof fakeAgentSessions>,
    texts: readonly string[],
    ending: typeof RUN_STATUS.SUCCEEDED | typeof RUN_STATUS.FAILED = RUN_STATUS.SUCCEEDED,
    lost?: string,
  ) =>
    Effect.gen(function* () {
      const { agent, ask, owner, other, target, writer, turnId, github, sent } =
        yield* messagedAgent(agentSessions, {
          running: true,
        });

      if (lost !== undefined) yield* sent(lost);

      for (const text of texts) {
        yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.ADD,
          text,
          id: randomUUID(),
        });
      }

      yield* writer.consume(target, {
        kind: RUN_EVENT.TURN_ENDED,
        conversationId: sessionKey(target.conversationId),
        turnId,
        sequence: 2,
        status: ending,
        responseIds: [],
        at: 0,
      });
      const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));

      const sessionsFor = (account: string) =>
        Effect.succeed(agentSessions.agentSessions(`deployment:${account}`));

      const reach = Layer.mergeAll(github.layer, noNetwork);

      const handedOn = (message: QueuedMessageRow, to: Agent = stored) =>
        sendQueued(sessionsFor, to, message).pipe(Effect.provide(reach));

      return { other, handedOn, stored };
    });

  const handedCount = (agentSessions: ReturnType<typeof fakeAgentSessions>, text: string) =>
    agentSessions.sent.filter((each) => JSON.stringify(each.message.message).includes(text)).length;

  it.effect(
    "another agent's line held in a Chief of Staff's queue goes while its starter is a member, and is refused once they left the workspace",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { other, handedOn, stored } = yield* queuedBehindEndedTurn(
          agentSessions,
          ["From billing"],
          RUN_STATUS.FAILED,
          "Owner's own words",
        );

        yield* madeChiefOfStaffInPlace(stored.id);
        const chief = { ...stored, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF };
        yield* joinWorkspace(stored.organizationId, other);
        const sending = yield* openTaskAgent(other, stored.organizationId, stored.taskId ?? "");

        const sender = {
          kind: MESSAGE_SENDER.AGENT,
          agentId: sending,
          name: "Billing",
          model: "m",
        };

        const head = Option.getOrThrow(yield* claimQueueHead(stored.id));
        const held = { ...head, line: { ...head.line, sender } };
        yield* leaveWorkspace(stored.organizationId, other);
        const refused = yield* Effect.flip(handedOn(held, chief));

        assert.equal(refused.error, HOSTED_API_ERROR.NOT_PERMITTED);
        assert.equal(handedCount(agentSessions, "From billing"), 0);
        assert.equal(handedCount(agentSessions, "Owner's own words"), 1);
        yield* joinWorkspace(stored.organizationId, other);
        yield* handedOn(held, chief);
        assert.equal(handedCount(agentSessions, "From billing"), 1);
        yield* leaveWorkspace(stored.organizationId, other);
        yield* handedOn(held, chief);
        assert.equal(handedCount(agentSessions, "From billing"), 1);
      }),
  );

  it.effect(
    "a teammate who may message the agent queues behind its turn and edits its starter's message, which stays the starter's",
    () =>
      Effect.gen(function* () {
        const opened = yield* messagedAgent(fakeAgentSessions(), { running: true });
        yield* joinWorkspace(opened.task.workspaceId, opened.other);
        const { agent, ask, owner, other } = opened;

        const teammateAsks = (change: WireBoundaryInput) =>
          ask(
            request(AGENT_QUEUE, undefined, {
              method: "POST",
              id: agent.id,
              cookie: sessionCookieOf(other),
              body: change,
            }),
          );

        const [starters] = (yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.ADD,
          text: "Open the pull request.",
          id: randomUUID(),
        })).messages;

        assert.ok(starters !== undefined);

        yield* teammateAsks({ change: QUEUE_CHANGE.ADD, text: "Also the docs.", id: randomUUID() });

        const edited = readAnswer(
          agentQueueAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* teammateAsks({
            change: QUEUE_CHANGE.EDIT,
            messageId: starters.id,
            text: "Open the pull request as a draft.",
          }),
        ).queue;

        assert.deepEqual(
          edited.messages.map(({ text, queuedBy }) => [text, queuedBy]),
          [
            ["Open the pull request as a draft.", owner],
            ["Also the docs.", other],
          ],
        );
      }),
  );

  it.effect(
    "lines sent while an agent boots reach its first turn in order once it opens, ahead of a later send, and a message queued for the turn's end still waits for it",
    () =>
      Effect.gen(function* () {
        const agentSessions = fakeAgentSessions();

        const { agent, ask, owner, github, sent } = yield* messagedAgent(agentSessions, {
          running: false,
        });

        const before = agentSessions.sent.length;
        const now = yield* Clock.currentTimeMillis;
        yield* (yield* Database)
          .insert(agentBootTable)
          .values({
            agentId: agent.id,
            phase: BOOT_PHASE.STARTING,
            phaseAt: new Date(now),
            deadlineAt: new Date(now + 60_000),
          })
          .onConflictDoUpdate({
            target: agentBootTable.agentId,
            set: { phase: BOOT_PHASE.STARTING },
          });

        yield* sent("Open the pull request.");
        yield* sent("Also update the docs.");
        yield* queueChanged(ask, owner, agent.id, {
          change: QUEUE_CHANGE.ADD,
          text: "Then tidy up.",
          id: randomUUID(),
        });
        assert.equal(agentSessions.sent.length, before);

        const stored = Option.getOrThrow(yield* readAgent(owner, agent.id));

        yield* bootBecameReady(stored, 1, (account) =>
          Effect.succeed(agentSessions.agentSessions(`deployment:${account}`)),
        ).pipe(Effect.provide(Layer.mergeAll(github.layer, noNetwork)));

        yield* sent("And run the tests.");

        const handed = agentSessions.sent
          .slice(before)
          .map((each) => JSON.stringify(each.message.message));

        assert.deepEqual(
          ["Open the pull request.", "Also update the docs.", "And run the tests."].map(
            (text, index) => handed[index]?.includes(text),
          ),
          [true, true, true],
        );
        assert.equal(handed.length, 3);
        assert.deepEqual(
          (yield* queueChanged(ask, owner, agent.id, { change: QUEUE_CHANGE.RESUME })).messages.map(
            (message) => message.text,
          ),
          ["Then tidy up."],
        );
        assert.equal(Option.getOrUndefined(yield* agentBootOf(agent.id))?.phase, BOOT_PHASE.READY);
      }),
  );
});
