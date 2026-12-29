import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { posix } from "node:path";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { forkUnder } from "@repo/database/models/agent-forks";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import { writePage } from "@repo/database/models/task-pages";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { messages } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  leaveWorkspace,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentAddress } from "@repo/features/description-attachment-link";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { inboxAttachmentOf } from "@repo/features/inbox-attachment-link";
import {
  INBOX_ASK,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_TOOL,
} from "@repo/features/inbox-wire";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { m4aBytes, mp4Bytes, mp4Padded, pngBytes } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { ACTION_RESULT_STATUS, MESSAGE_ROLE } from "../../core.js";
import {
  answerInboxAsk,
  type InboxAgent,
  readInboxAttachment,
  taskInboxItems,
} from "../../inbox/inbox-store.js";
import { keepDescriptionFileBytes, keepPictureBytesOne } from "../../storage/attachment-keeps.js";
import { withAttachmentUploads } from "../../storage/attachment-uploads.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { REPOSITORY_SANDBOX_CONTRACT } from "../repository-sandbox-contract.js";
import {
  bodyFiles,
  INBOX_REFUSAL,
  type InboxListResult,
  type InboxReadResult,
  listThreads,
  postToInbox,
  readThread,
  type ThreadPoster,
} from "./inbox.js";
import { type InboxCall, runAgentInbox } from "./inbox-door.js";
import type { InboxSandboxDoor } from "./inbox-image.js";
import { KEPT_PICTURE_REFUSAL } from "./inbox-kept-picture.js";

const openUser = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const agentOn = (userId: string, task: { readonly id: string; readonly workspaceId: string }) =>
  Effect.gen(function* () {
    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    assert.ok(Option.isSome(started));

    const agent = {
      userId,
      taskId: task.id,
      agentId: started.value.agent.id,
      organizationId: started.value.agent.organizationId,
      conversationId: started.value.agent.conversationId,
    } satisfies ThreadPoster;

    return { ...agent, workspaceId: task.workspaceId };
  });

const openAgent = Effect.gen(function* () {
  const userId = yield* openUser;
  const task = yield* startTask(userId, { name: "Teammate invitations" });

  return yield* agentOn(userId, task);
});

const QUEUE = {
  key: "invite-queue",
  title: "Which queue sends the invitation emails?",
  body: "The repo already runs **Postgres**.",
  ask: {
    type: INBOX_ASK.DECIDE,
    options: [{ label: "Postgres outbox", detail: "No new service." }, { label: "Redis" }],
    recommended: "Postgres outbox",
  },
};

const SETTINGS = {
  key: "branch-protection",
  title: "Require a review on main",
  body: "Add a rule for `main`.\n\nhttps://github.com/acme/relay/settings/branches",
  ask: {
    type: INBOX_ASK.DO,
    steps: ["Open Settings → Branches.", "Require one review on `main`."],
  },
};

const conversationOf = (agent: Pick<ThreadPoster, "userId" | "agentId">) =>
  Effect.map(readAgent(agent.userId, agent.agentId), (read) => ({
    userId: agent.userId,
    conversationId: Option.getOrThrow(read).conversationId,
  }));

const keptBeside = (
  agent: Pick<ThreadPoster, "userId" | "agentId">,
  bytes: Uint8Array,
  shown: boolean,
) =>
  Effect.gen(function* () {
    const target = yield* conversationOf(agent);
    const picture = { bytes, contentType: CONVERSATION_MEDIA_TYPE.PNG, width: 4, height: 3 };
    const kept = Option.getOrThrow(yield* keepPictureBytesOne(target, picture));

    if (shown) {
      const db = yield* Database;
      const now = new Date();
      yield* db.insert(messages).values({
        ...target,
        seq: 1,
        clientId: randomUUID(),
        role: MESSAGE_ROLE.ASSISTANT,
        // SAFETY: the part is the stored vocabulary's, spelled as the relay writes a tool's call.
        parts: [
          {
            type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
            toolCallId: "call-1",
            state: "output-available",
            input: { images: [{ path: "shots/form.png", caption: "The form" }] },
            output: { status: ACTION_RESULT_STATUS.ACCEPTED, pictures: [{ ...kept }] },
          },
        ] as never,
        placedAt: now,
      });
    }

    return kept.id;
  });

const AFTER_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open the form" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 900, text: "Submit", note: "Saved" },
];

const BEFORE_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open the form" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 1400, text: "Submit" },
];

const shownPair = (
  agent: Pick<ThreadPoster, "userId" | "agentId">,
  after: Uint8Array,
  before: Uint8Array,
) =>
  Effect.gen(function* () {
    const target = yield* conversationOf(agent);
    const video = { contentType: CONVERSATION_MEDIA_TYPE.MP4, width: 4, height: 3 };

    const keep = (bytes: Uint8Array, marks: readonly RecordingMark[]) =>
      Effect.map(keepPictureBytesOne(target, { ...video, bytes, marks }), Option.getOrThrow);

    const keptAfter = yield* keep(after, AFTER_MARKS);
    const keptBefore = yield* keep(before, BEFORE_MARKS);

    const comparison = {
      beforeId: keptBefore.id,
      beforeLabel: "main",
      afterLabel: "this PR",
      beforeMarks: BEFORE_MARKS,
    };

    const db = yield* Database;
    yield* db.insert(messages).values({
      ...target,
      seq: 1,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.ASSISTANT,
      // SAFETY: the part is the stored vocabulary's, spelled as the relay writes a tool's call.
      parts: [
        {
          type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
          toolCallId: "call-1",
          state: "output-available",
          input: { images: [{ path: "after.mp4", caption: "Flow", before_path: "before.mp4" }] },
          output: {
            status: ACTION_RESULT_STATUS.ACCEPTED,
            pictures: [{ ...keptAfter, comparison }, { ...keptBefore }],
          },
        },
      ] as never,
      placedAt: new Date(),
    });

    return keptAfter.id;
  });

const input = (value: WireBoundaryInput) => unparsedWire(value);

const noSandbox: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const CHAT_EMBEDS = { lead: "Not sent:", pdf: false } as const;

const sandboxHolding =
  (path: string, bytes: Uint8Array): InboxSandboxDoor =>
  () =>
    Promise.resolve({
      checkout: REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT,
      readFile: (read: { readonly path: string }) =>
        Promise.resolve(
          read.path === posix.resolve(REPOSITORY_SANDBOX_CONTRACT.PATH.CHECKOUT, path)
            ? new ReadableStream<Uint8Array>({
                start(controller) {
                  controller.enqueue(bytes);
                  controller.close();
                },
              })
            : null,
        ),
    });

const person = (id: string) =>
  `[@Ada](${encodeMention({ kind: MENTION_KIND.PERSON, userId: id }, { workspace: "acme", repository: null })})`;

const post = (agent: ThreadPoster, value: Record<string, WireBoundaryInput>, sandbox = noSandbox) =>
  postToInbox(agent, input({ to: person(agent.userId), ...value }), sandbox);

const onlyItem = (agent: Pick<InboxAgent, "userId"> & { readonly taskId: string }) =>
  Effect.map(
    Effect.flatMap(memberDb(agent.userId), (db) => taskInboxItems(db, agent.taskId)),
    (items) => {
      assert.equal(items.length, 1, "one thread per key");
      const [item] = items;
      assert.ok(item);

      return item;
    },
  );

function acceptedList(result: InboxListResult) {
  assert.ok("threads" in result, "the list was accepted");

  return result.threads;
}

function acceptedRead(result: InboxReadResult) {
  assert.ok("thread" in result, "the read was accepted");

  return result.thread;
}

function refusalOf(result: { readonly status: string; readonly reason?: string }): string {
  assert.equal(result.status, ACTION_RESULT_STATUS.REJECTED);

  return result.reason ?? "";
}

const blobs = memoryBlobStore();

it.layer(Layer.merge(getTestDB(), blobs.layer))("the coding agent's inbox", (it) => {
  it.effect(
    "a post copies onto its thread a picture an agent of its workspace showed, by the id show_media answered, and a description's, by its address; any other picture beside a transcript, another workspace's, and a thread's file address are refused alike",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const task = { id: agent.taskId, workspaceId: agent.workspaceId };
        const teammate = yield* agentOn(agent.userId, task);
        const shot = pngBytes(4, 3, 1);
        const shownId = yield* keptBeside(teammate, shot, true);
        const unshownId = yield* keptBeside(teammate, pngBytes(4, 3, 2), false);
        const plan = pngBytes(4, 3, 3);
        const contentType = AGENT_ATTACHMENT_TYPE.PNG;

        const kept = yield* keepDescriptionFileBytes(yield* memberDb(agent.userId), task.id, {
          contentType,
          bytes: plan,
        });

        assert.ok("id" in kept);

        const address = descriptionAttachmentAddress(
          { taskId: task.id, attachmentId: kept.id },
          "acme",
        );

        const stranger = yield* openAgent;
        const strangerId = yield* keptBeside(stranger, pngBytes(4, 3, 4), true);

        for (const id of [unshownId, strangerId]) {
          const drawing = { ...QUEUE, body: `![Shot](${id})` };

          assert.equal(
            refusalOf(yield* post(agent, drawing)),
            `Not posted: a picture ${KEPT_PICTURE_REFUSAL.UNREACHED} ${id}`,
          );
        }

        const drawing = {
          ...QUEUE,
          body: `![Form](${shownId} "The form")\n\n![Plan](<${address}>)`,
        };

        assert.equal((yield* post(agent, drawing)).status, ACTION_RESULT_STATUS.ACCEPTED);
        const item = yield* onlyItem(agent);
        const [message] = item.thread ?? [];
        const addresses = [...(message?.text ?? "").matchAll(/!\[[^\]]*\]\(<?([^\s)>]+)/gu)];
        const copies = [];

        for (const [, written = ""] of addresses) {
          const named = inboxAttachmentOf(written);
          assert.equal(named?.itemId, item.id, written);

          const copy = yield* readInboxAttachment(
            yield* memberDb(agent.userId),
            item.id,
            named?.attachmentId ?? "",
          );

          copies.push(new Uint8Array(blobs.bytesOf(Option.getOrThrow(copy).body)));
        }

        assert.deepEqual(copies, [shot, plan]);

        const [, threadAddress = ""] = addresses[0] ?? [];
        const again = { ...QUEUE, key: "invite-queue-again", body: `![Form](${threadAddress})` };

        expect(refusalOf(yield* post(agent, again))).toBe(
          `Not posted: a picture ${KEPT_PICTURE_REFUSAL.NOT_A_PICTURE} ${threadAddress}`,
        );
      }),
  );

  it.effect(
    "a post that draws a recording another agent showed by its id keeps its chapters and steps and its before/after pair",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const place = { id: agent.taskId, workspaceId: agent.workspaceId };
        const teammate = yield* agentOn(agent.userId, place);
        const before = mp4Padded(mp4Bytes(4, 3), 4_000);
        const afterId = yield* shownPair(teammate, mp4Padded(mp4Bytes(4, 3), 5_000), before);
        const drawing = { ...QUEUE, body: `![The flow](${afterId} "Submitting the form")` };

        expect(yield* post(agent, drawing)).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
        });
        const item = yield* onlyItem(agent);
        const files = item.thread?.[0]?.files ?? [];

        expect(files.map((file) => ({ marks: file.marks, labels: file.comparison }))).toEqual([
          {
            marks: AFTER_MARKS,
            labels: expect.objectContaining({
              beforeLabel: "main",
              afterLabel: "this PR",
              beforeMarks: BEFORE_MARKS,
            }),
          },
        ]);

        const copy = yield* readInboxAttachment(
          yield* memberDb(agent.userId),
          item.id,
          files[0]?.comparison?.beforeId ?? "",
        );

        expect(new Uint8Array(blobs.bytesOf(Option.getOrThrow(copy).body))).toEqual(before);

        const own = yield* withAttachmentUploads(
          bodyFiles(teammate, drawing.body, noSandbox, CHAT_EMBEDS),
        );

        expect(
          Result.getOrThrow(own).files.map((file) => ({
            marks: file.marks,
            before: file.pair?.before.marks,
          })),
        ).toEqual([{ marks: AFTER_MARKS, before: BEFORE_MARKS }]);
      }),
  );

  it.effect("a thread a Slack teammate answered reads back under their name, not the owner's", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent;
      yield* post(agent, QUEUE);
      const item = yield* onlyItem(agent);
      yield* TestClock.adjust("1 minute");

      yield* answerInboxAsk(yield* memberDb(agent.userId), item.id, {
        answers: {
          ask: item.thread?.[0]?.id ?? "",
          reply: INBOX_REPLY.CHOSE,
          choices: ["Redis"],
        },
        text: "Redis is already up.",
        clientKey: randomUUID(),
        files: [],
        slackAuthor: { name: "Maya" },
      });

      const read = acceptedRead(yield* readThread(agent, input({ threadId: item.id })));

      const [row] = acceptedList(
        yield* listThreads(agent, input({ of: { agentId: agent.agentId } })),
      );

      expect(read.messages.map(({ from, fromUserId }) => ({ from, fromUserId }))).toEqual([
        { from: "you", fromUserId: undefined },
        { from: "Maya", fromUserId: undefined },
      ]);
      expect(row?.lastFrom).toBe("Maya");
    }),
  );

  it.effect("a post keeps on its thread a sound clip of tens of MB from the sandbox", () =>
    Effect.gen(function* () {
      const agent = yield* openAgent;
      const clip = mp4Padded(m4aBytes(), 10_000_000);
      const sandbox = sandboxHolding("clips/voice.m4a", clip);
      const drawing = { ...QUEUE, body: "![The voice](clips/voice.m4a)" };

      assert.equal((yield* post(agent, drawing, sandbox)).status, ACTION_RESULT_STATUS.ACCEPTED);
      const item = yield* onlyItem(agent);
      const [message] = item.thread ?? [];
      const [, written = ""] = /!\[[^\]]*\]\(<?([^\s)>]+)/u.exec(message?.text ?? "") ?? [];
      const named = inboxAttachmentOf(written);

      const kept = yield* readInboxAttachment(
        yield* memberDb(agent.userId),
        item.id,
        named?.attachmentId ?? "",
      );

      assert.equal(blobs.bytesOf(Option.getOrThrow(kept).body).byteLength, clip.byteLength);
    }),
  );

  it.effect(
    "a Manager's chat message copies any picture kept beside its own transcript, a computer tool's window among them, but refuses another agent's it did not show",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const task = { id: agent.taskId, workspaceId: agent.workspaceId };
        const teammate = yield* agentOn(agent.userId, task);
        const window = pngBytes(4, 3, 5);
        const ownId = yield* keptBeside(agent, window, false);
        const theirsId = yield* keptBeside(teammate, pngBytes(4, 3, 6), false);
        const own = `![Epic's error](${ownId} "After Purchase")`;
        const read = yield* withAttachmentUploads(bodyFiles(agent, own, noSandbox, CHAT_EMBEDS));

        expect(
          Result.getOrThrow(read).files.map((file) => ({
            path: file.path,
            bytes: "bytes" in file ? new Uint8Array(file.bytes) : undefined,
          })),
        ).toEqual([{ path: ownId, bytes: window }]);

        const theirs = yield* withAttachmentUploads(
          bodyFiles(agent, `${own}\n\n![Theirs](${theirsId})`, noSandbox, CHAT_EMBEDS),
        );

        expect(theirs).toEqual(
          Result.fail(`Not sent: a picture ${KEPT_PICTURE_REFUSAL.UNREACHED} ${theirsId}`),
        );
      }),
  );

  it.effect(
    "a decide option carries a page of another task of its workspace, and one shown on no task once the body links it",
    () =>
      Effect.gen(function* () {
        const { workspaceId, ...agent } = yield* openAgent;

        const otherTask = yield* createTask(agent.userId, {
          name: "Billing export",
          organizationId: workspaceId,
        });

        const { workspaceId: _shared, ...other } = yield* agentOn(agent.userId, otherTask);
        const manager = yield* openManagerAgent(agent.userId, workspaceId);

        const taskPage = Option.getOrThrow(
          yield* writePage(
            agent.userId,
            taskPageOwner(otherTask.id),
            { title: "Export", html: "<h1>Export</h1>" },
            { kind: PAGE_SHOWER.AGENT, agentId: other.agentId },
          ),
        );

        const managerPage = Option.getOrThrow(
          yield* writePage(
            agent.userId,
            agentPageOwner(manager.id),
            { title: "Plan", html: "<h1>Plan</h1>" },
            { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
          ),
        );

        const decide = (page: string, body = QUEUE.body) => ({
          ...QUEUE,
          body,
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [{ label: "This one", media: [{ page, version: 1 }] }, { label: "Neither" }],
          },
        });

        const unlinked = yield* post(agent, decide(managerPage.id));
        assert.equal(refusalOf(unlinked), INBOX_REFUSAL.TASKLESS_PAGE);

        const elsewhere = `https://vespin.dev/acme/agent/${other.agentId}/page/${managerPage.id}`;
        const misrouted = yield* post(agent, decide(managerPage.id, elsewhere));
        assert.equal(refusalOf(misrouted), INBOX_REFUSAL.TASKLESS_PAGE);

        const posted = yield* post(agent, decide(taskPage.id));
        assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
        const item = yield* onlyItem(agent);
        const ask = item.thread?.at(-1)?.ask;
        assert.ok(ask?.type === INBOX_ASK.DECIDE && "options" in ask, JSON.stringify(item));
        assert.deepEqual(ask.options[0]?.media, [
          {
            type: INBOX_OPTION_MEDIA.PAGE,
            pageId: taskPage.id,
            version: 1,
            title: "Export",
            place: { taskId: otherTask.id },
          },
        ]);

        const linked = `[@Plan](https://vespin.dev/acme/agent/${manager.id}/page/${managerPage.id})`;
        const plan = { ...decide(managerPage.id, linked), key: "plan", title: "Which plan?" };
        const taskless = yield* post(agent, plan);
        assert.equal(taskless.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(taskless));
        const items = yield* taskInboxItems(yield* memberDb(agent.userId), agent.taskId);
        const shown = items.find((one) => one.title === plan.title)?.thread?.at(-1)?.ask;
        assert.ok(shown?.type === INBOX_ASK.DECIDE && "options" in shown);
        assert.deepEqual(shown.options[0]?.media, [
          {
            type: INBOX_OPTION_MEDIA.AGENT_PAGE,
            pageId: managerPage.id,
            version: 1,
            title: "Plan",
            place: { agentId: manager.id },
          },
        ]);
      }),
  );

  it.effect(
    "a decide option's url naming a description's picture it may read is copied onto the thread as that picture, and any other url stays a link",
    () =>
      Effect.gen(function* () {
        const agent = yield* openAgent;
        const plan = pngBytes(4, 3, 7);

        const kept = yield* keepDescriptionFileBytes(yield* memberDb(agent.userId), agent.taskId, {
          contentType: AGENT_ATTACHMENT_TYPE.PNG,
          bytes: plan,
        });

        assert.ok("id" in kept);

        const address = descriptionAttachmentAddress(
          { taskId: agent.taskId, attachmentId: kept.id },
          "acme",
        );

        const docs = "https://example.com/footer";

        const decide = {
          ...QUEUE,
          ask: {
            type: INBOX_ASK.DECIDE,
            options: [
              { label: "Footer A", media: [{ url: address, label: "Footer A" }] },
              { label: "Footer B", media: [{ url: docs, label: "Docs" }] },
            ],
          },
        };

        const posted = yield* post(agent, decide);
        assert.equal(posted.status, ACTION_RESULT_STATUS.ACCEPTED, JSON.stringify(posted));
        const item = yield* onlyItem(agent);
        const ask = item.thread?.at(-1)?.ask;
        assert.ok(ask?.type === INBOX_ASK.DECIDE && "options" in ask, JSON.stringify(item));
        const [picture] = ask.options[0]?.media ?? [];
        assert.ok(picture !== undefined && "attachmentId" in picture, JSON.stringify(picture));

        assert.deepEqual(picture, {
          type: INBOX_OPTION_MEDIA.FILE,
          attachmentId: picture.attachmentId,
          mediaType: CONVERSATION_MEDIA_TYPE.PNG,
          caption: "Footer A",
        });

        const copy = yield* readInboxAttachment(
          yield* memberDb(agent.userId),
          item.id,
          picture.attachmentId,
        );

        assert.deepEqual(new Uint8Array(blobs.bytesOf(Option.getOrThrow(copy).body)), plan);

        assert.deepEqual(ask.options[1]?.media, [
          { type: INBOX_OPTION_MEDIA.LINK, url: docs, label: "Docs" },
        ]);
      }),
  );

  it.effect(
    "an agent lists a teammate's agent's threads, and its task's, of its own workspace alone, and never lists or reads an agent's of another workspace its developer belongs to",
    () =>
      Effect.gen(function* () {
        const { workspaceId, ...agent } = yield* openAgent;
        const teammateId = yield* openUser;
        yield* joinWorkspace(workspaceId, teammateId);

        const teammateTask = yield* createTask(teammateId, {
          name: "Billing export",
          organizationId: workspaceId,
        });

        const { workspaceId: _shared, ...teammate } = yield* agentOn(teammateId, teammateTask);
        yield* post(teammate, QUEUE);
        const elsewhereId = yield* openWorkspace(agent.userId);

        const elsewhereTask = yield* createTask(agent.userId, {
          name: "Side project",
          organizationId: elsewhereId,
        });

        const { workspaceId: _elsewhere, ...elsewhere } = yield* agentOn(
          agent.userId,
          elsewhereTask,
        );

        yield* post(elsewhere, SETTINGS);

        const byAgent = acceptedList(
          yield* listThreads(agent, input({ of: { agentId: teammate.agentId } })),
        );

        const byTask = acceptedList(
          yield* listThreads(agent, input({ of: { taskId: teammate.taskId } })),
        );

        const outside = acceptedList(
          yield* listThreads(agent, input({ of: { agentId: elsewhere.agentId } })),
        );

        const misspelled = yield* listThreads(agent, input({ of: { agentID: teammate.agentId } }));
        const unnamed = yield* listThreads(agent, input({}));

        const [elsewhereItem] = yield* taskInboxItems(
          yield* memberDb(agent.userId),
          elsewhere.taskId,
        );

        assert.ok(elsewhereItem);
        const outsideRead = yield* readThread(agent, input({ threadId: elsewhereItem.id }));
        const chatRead = yield* readThread(agent, input({ threadId: "c7208bf1" }));

        const teammateThread = [
          {
            key: QUEUE.key,
            agentId: teammate.agentId,
            status: INBOX_STATUS.OPEN,
            lastFrom: "agent",
            ask: { type: INBOX_ASK.DECIDE, text: QUEUE.body },
          },
        ];

        const summary = (rows: typeof byAgent) =>
          rows.map(({ key, agentId, status, lastFrom, ask }) => ({
            key,
            agentId,
            status,
            lastFrom,
            ask,
          }));

        assert.deepEqual(summary(byAgent), teammateThread);
        assert.deepEqual(summary(byTask), teammateThread);
        assert.deepEqual(outside, []);
        assert.equal(refusalOf(misspelled), INBOX_REFUSAL.UNREADABLE_LIST);
        assert.equal(refusalOf(unnamed), INBOX_REFUSAL.UNREADABLE_LIST);
        assert.equal(refusalOf(outsideRead), INBOX_REFUSAL.NO_THREAD);
        assert.equal(refusalOf(chatRead), INBOX_REFUSAL.CHAT_THREAD);
      }),
  );

  it.effect(
    "an agent whose transcript every teammate reads never lists or reads the threads of an agent its developer reached on their own GitHub token, or of its task, while an agent on that token's repository does",
    () =>
      Effect.gen(function* () {
        const { workspaceId, ...agent } = yield* openAgent;
        const db = yield* Database;

        const tokenTask = yield* createTask(agent.userId, {
          name: "Acquisition talks",
          organizationId: workspaceId,
          repository: "acme/private",
          githubAccess: GITHUB_ACCESS.TOKEN,
        });

        const { workspaceId: _same, ...hidden } = yield* agentOn(agent.userId, tokenTask);
        yield* db
          .update(agentTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
          .where(eq(agentTable.id, hidden.agentId));
        yield* post(hidden, QUEUE);
        const [item] = yield* taskInboxItems(yield* memberDb(agent.userId), hidden.taskId);
        assert.ok(item);

        const byAgent = yield* listThreads(agent, input({ of: { agentId: hidden.agentId } }));
        const byTask = yield* listThreads(agent, input({ of: { taskId: hidden.taskId } }));
        const read = yield* readThread(agent, input({ threadId: item.id }));

        assert.deepEqual(acceptedList(byAgent), []);
        assert.deepEqual(acceptedList(byTask), []);
        assert.equal(refusalOf(read), INBOX_REFUSAL.NO_THREAD);

        const { workspaceId: _app, ...onTask } = yield* agentOn(agent.userId, tokenTask);
        yield* post(onTask, SETTINGS);

        const ofAppAgent = yield* listThreads(agent, input({ of: { agentId: onTask.agentId } }));
        assert.deepEqual(acceptedList(ofAppAgent), []);
        assert.deepEqual(
          acceptedList(yield* listThreads(agent, input({ of: { taskId: hidden.taskId } }))),
          [],
        );

        const { workspaceId: _sibling, ...sibling } = yield* agentOn(agent.userId, tokenTask);
        yield* db
          .update(agentTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
          .where(eq(agentTable.id, sibling.agentId));

        const fromSibling = yield* listThreads(sibling, input({ of: { agentId: hidden.agentId } }));
        assert.deepEqual(
          acceptedList(fromSibling).map((row) => row.key),
          [QUEUE.key],
        );
        acceptedRead(yield* readThread(sibling, input({ threadId: item.id })));
      }),
  );

  it.effect(
    "an agent whose starter left the thread's workspace posts on none of its threads there",
    () =>
      Effect.gen(function* () {
        const { workspaceId, ...agent } = yield* openAgent;
        yield* post(agent, SETTINGS);
        yield* leaveWorkspace(workspaceId, agent.userId);

        const refused = yield* post(agent, { key: SETTINGS.key, body: "Still here." });

        assert.equal(refusalOf(refused), INBOX_REFUSAL.NO_AGENT);
      }),
  );

  it.effect("a thread a Manager's fork posts is the Manager's", () =>
    Effect.gen(function* () {
      const userId = yield* openUser;
      const manager = yield* openManagerAgent(userId);
      const fork = Option.getOrThrow(yield* forkUnder(manager, "thread:a"));

      const asked = (agent: typeof manager, call: InboxCall) =>
        runAgentInbox(
          {
            caller: userId,
            target: { userId, conversationId: agent.conversationId },
            runtimeSessionId: undefined,
            timeZone: undefined,
          },
          call,
        );

      yield* asked(fork, {
        tool: INBOX_TOOL.POST,
        input: input({ to: person(userId), ...QUEUE }),
        sandbox: noSandbox,
      });

      const listed = yield* asked(manager, {
        tool: INBOX_TOOL.LIST,
        input: input({ of: { agentId: manager.id } }),
      });

      expect(JSON.stringify(listed)).toContain(QUEUE.key);
    }),
  );
});
