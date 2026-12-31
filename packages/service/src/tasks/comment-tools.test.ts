import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import {
  actOnCommentThread,
  readCommentThread,
  withdrawCommentThreadAsk,
} from "@repo/database/models/comment-threads";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import { startDescriptionCommentThread } from "@repo/database/models/description-comments";
import { startMediaCommentThread } from "@repo/database/models/media-comments";
import { startPageCommentThread } from "@repo/database/models/page-comments";
import { writePage } from "@repo/database/models/task-pages";
import { saveDescriptionText } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAgentConversation,
  openChiefOfStaff,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
  storedAttachmentOf,
} from "@repo/database/testing";
import { AGENT_PART } from "@repo/features/agent-parts";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_ATTACHMENT_TYPE } from "@repo/features/agent-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { sentMessageWords } from "@repo/features/transcript-copy";
import { commentLineOf } from "@repo/features/transcript-lines";
import { SandboxRegistry } from "@repo/sandbox";
import {
  COMMENT_LINE_BOUNDS,
  MESSAGE_ROLE,
  SANDBOX_PROVIDER,
  unparsedWire,
  valueFromJsonText,
} from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option } from "effect";
import { HttpClient } from "effect/http";
import { ACTION_RESULT_STATUS } from "../core.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  askableAgent,
  commentAskMessage,
  commentLineMetadata,
  reviewAskMessage,
} from "./comment-ask.js";
import { memberCommentFiles } from "./comment-files.js";
import { COMMENT_TOOL_REFUSAL, runCommentTool } from "./comment-tools.js";
import { memberCommentAnswer } from "./description-comments-procedures.js";

const DESCRIPTION_TEXT = "## Approach\n\nAdmins can withdraw an invite from the members page.\n";
const WORDS = "withdraw an invite";

const openAccount = (name: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const id = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id, name, email: `${id}@app.test` });

    return id;
  });

const openThreadedTask = Effect.gen(function* () {
  const owner = yield* openAccount("Dean Stratakos");
  const teammate = yield* openAccount("Charles Pan");
  const workspace = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const { id: taskId } = yield* createTask(owner, { organizationId: workspace, name: "Invites" });
  yield* saveDescriptionText(yield* memberDb(owner), taskId, DESCRIPTION_TEXT);
  const from = DESCRIPTION_TEXT.indexOf(WORDS);

  const started = yield* startDescriptionCommentThread(
    { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate },
    taskId,
    {
      clientKey: randomUUID(),
      scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
      quote: WORDS,
      anchor: { from, to: from + WORDS.length },
      text: DESCRIPTION_TEXT,
      words: "Is this in v1?",
    },
  );

  assert.ok("answer" in started && "thread" in started.answer);

  return { owner, workspace, taskId, thread: started.answer.thread };
});

const asOwner = (owner: string, taskId: string) => ({
  taskId,
  writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: owner } as const,
});

const blobs = memoryBlobStore();

const UNREACHED = Layer.mergeAll(
  blobs.layer,
  Layer.mock(SandboxRegistry)({
    deploymentDefault: SANDBOX_PROVIDER.VERCEL,
    namespace: "",
    cloudProviders: [SANDBOX_PROVIDER.VERCEL],
    entry: () => undefined,
  }),
  Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(() => Effect.die("a test reached the network")),
  ),
);

const PICTURE_BYTES = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const PICTURE_NAME = "Logo draft.png";

function threadOf(outcome: DescriptionCommentOutcome): DescriptionCommentThread {
  if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE || !("thread" in outcome.answer)) {
    throw new Error(`no thread: ${JSON.stringify(outcome)}`);
  }

  return outcome.answer.thread;
}

const openManagerPictureThread = Effect.gen(function* () {
  const owner = yield* openAccount("Dean Stratakos");
  const teammate = yield* openAccount("Charles Pan");
  const workspace = yield* openWorkspace(owner);
  const elsewhere = yield* openWorkspace(owner);
  yield* joinWorkspace(workspace, teammate);
  const manager = yield* openManagerAgent(owner, workspace);
  const stored = storedAttachmentOf(PICTURE_BYTES.length);
  blobs.objects.set(stored.blobKey, {
    bytes: PICTURE_BYTES,
    contentType: CONVERSATION_MEDIA_TYPE.PNG,
    etag: stored.id,
  });

  const kept = {
    stored,
    sha256: randomUUID().replaceAll("-", "").repeat(2),
    contentType: CONVERSATION_MEDIA_TYPE.PNG,
    width: 1200,
    height: 720,
  } as const;

  const picture = Option.getOrThrow(
    yield* keepConversationPicture({ userId: owner, conversationId: manager.conversationId }, kept),
  ).id;

  const thread = threadOf(
    yield* startMediaCommentThread(
      { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate },
      {
        clientKey: randomUUID(),
        media: { id: picture, region: { x: 0.1, y: 0.2, width: 0.3, height: 0.4 } },
        quote: PICTURE_NAME,
        words: "Can we crop the header?",
      },
    ),
  );

  return { owner, teammate, workspace, elsewhere, manager, picture, thread, kept };
});

const openManagerPageThreads = Effect.gen(function* () {
  const owner = yield* openAccount("Dean Stratakos");
  const teammate = yield* openAccount("Charles Pan");
  const workspace = yield* openWorkspace(owner);
  const elsewhere = yield* openWorkspace(teammate);
  yield* joinWorkspace(workspace, teammate);
  const manager = yield* openManagerAgent(owner, workspace);

  const written = yield* writePage(
    owner,
    agentPageOwner(manager.id),
    { title: "Rollout", html: "<h1>Rollout</h1><p>Ship it in three steps.</p>" },
    { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
  );

  const page = Option.getOrThrow(written).id;
  const member = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate } as const;

  const threads = yield* Effect.forEach(["Why three steps?", "Name the owner."], (words) =>
    Effect.map(
      startPageCommentThread(member, {
        clientKey: randomUUID(),
        page: { id: page, version: 1 },
        words,
      }),
      threadOf,
    ),
  );

  return { owner, teammate, workspace, elsewhere, manager, page, threads };
});

it.layer(Layer.merge(getTestDB(), UNREACHED))("the comment tools", (it) => {
  it.effect(
    "read_comments reads a Manager's page's threads by page with no task, for its workspace alone",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, elsewhere, page, threads } = yield* openManagerPageThreads;
        const writer = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: owner } as const;

        const read = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          { workspaceId: workspace, writer },
          unparsedWire({ page, status: "open" }),
        );

        const away = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          { workspaceId: elsewhere, writer },
          unparsedWire({ page, status: "open" }),
        );

        const unknown = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          { workspaceId: workspace, writer },
          unparsedWire({ page: randomUUID(), status: "open" }),
        );

        expect(read).toMatchObject({ status: ACTION_RESULT_STATUS.ACCEPTED });
        expect(read["threads"]).toEqual(
          expect.arrayContaining(
            threads.map((thread) =>
              expect.objectContaining({ thread: thread.id, page: { id: page, version: 1 } }),
            ),
          ),
        );
        expect(read["threads"]).toHaveLength(threads.length);
        expect(away).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.NO_PAGE,
        });
        expect(unknown).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.NO_PAGE,
        });
      }),
  );

  it.effect(
    "an ask and a review on a page with no task name the page and its threads and no task",
    () =>
      Effect.gen(function* () {
        const { page, threads } = yield* openManagerPageThreads;
        const shown = { title: "Rollout", newestVersion: 1 };
        const [first] = threads;

        if (first === undefined) throw new Error("no thread");

        const asked = commentAskMessage({ thread: first, sender: "Charles Pan", page: shown });

        const reviewed = reviewAskMessage({
          task: undefined,
          threads,
          sender: "Charles Pan",
          page: { id: page, ...shown },
        });

        expect(asked).toContain(
          `Charles Pan sent you a comment thread on the page "Rollout" to answer (thread ${first.id}).`,
        );
        expect(asked).toContain(`\`reply_to_comment\` on thread "${first.id}".`);
        expect(reviewed).toContain(
          `Charles Pan sent you 2 comment threads on the page "Rollout" together, as one review to answer.`,
        );
        expect(reviewed).toContain(`on its thread. Where they ask`);
        expect(reviewed).toContain(`and page "${page}" before you answer`);

        for (const thread of threads) expect(reviewed).toContain(`Thread ${thread.id}`);

        for (const text of [asked, reviewed]) expect(text).not.toMatch(/\btask\b/u);
      }),
  );

  it.effect(
    "a resolved thread takes no reply until it is reopened, and a thread of another plan reads as none",
    () =>
      Effect.gen(function* () {
        const { owner, taskId, thread } = yield* openThreadedTask;
        const other = yield* openThreadedTask;
        const writer = asOwner(owner, taskId);
        yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, resolved: true }),
        );

        const refused = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, words: "Still here." }),
        );

        yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, resolved: false }),
        );

        const taken = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          writer,
          unparsedWire({ taskId, thread: thread.id, words: "Still here." }),
        );

        const elsewhere = yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: other.thread.id, resolved: true }),
        );

        assert.equal(refused.status, ACTION_RESULT_STATUS.REJECTED);
        assert.equal(taken.status, ACTION_RESULT_STATUS.ACCEPTED);
        assert.equal(elsewhere.status, ACTION_RESULT_STATUS.REJECTED);
      }),
  );

  it.effect(
    "read_comments, reply_to_comment, update_comment, and commentAskMessage handle media threads with region and video timestamp",
    () =>
      Effect.gen(function* () {
        const { owner, taskId, thread: descriptionThread } = yield* openThreadedTask;
        const writer = asOwner(owner, taskId);
        const mediaId = `video-${randomUUID()}`;

        const started = yield* startDescriptionCommentThread(writer.writer, taskId, {
          clientKey: randomUUID(),
          media: {
            id: mediaId,
            region: { x: 0.125, y: 0.25, width: 0.5, height: 0.25 },
            timestampMs: 65_250,
          },
          quote: "walkthrough.mp4",
          words: "Does the modal flicker here?",
        });

        assert.ok("answer" in started && "thread" in started.answer);
        const mediaThread = started.answer.thread;

        const descriptionRead = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          writer,
          unparsedWire({ taskId, status: "open" }),
        );

        expect(descriptionRead).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          threads: [{ thread: descriptionThread.id }],
        });

        const mediaRead = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          writer,
          unparsedWire({ taskId, media: mediaId, status: "open" }),
        );

        expect(mediaRead).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          threads: [
            {
              thread: mediaThread.id,
              mediaId,
              mediaRegion: { x: 0.125, y: 0.25, width: 0.5, height: 0.25 },
              mediaTimestampMs: 65_250,
              on: "walkthrough.mp4",
            },
          ],
        });

        const ambiguous = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          writer,
          unparsedWire({ taskId, page: randomUUID(), media: mediaId, status: "open" }),
        );

        expect(ambiguous.status).toBe(ACTION_RESULT_STATUS.REJECTED);

        const replied = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          writer,
          unparsedWire({ taskId, thread: mediaThread.id, words: "Fixed the transition." }),
        );

        expect(replied).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          thread: mediaThread.id,
          mediaId,
          mediaTimestampMs: 65_250,
        });

        const resolved = yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          writer,
          unparsedWire({ taskId, thread: mediaThread.id, resolved: true }),
        );

        expect(resolved).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          thread: mediaThread.id,
          state: "resolved",
        });

        const askText = commentAskMessage({
          task: { id: taskId, name: "Invites" },
          thread: mediaThread,
          sender: "Dean Stratakos",
        });

        expect(askText).toContain(`media "${mediaId}"`);
        expect(askText).toContain("at 1:05.250 (65250 ms)");
        expect(askText).toContain("normalized box (x=0.125, y=0.25, width=0.5, height=0.25)");
        expect(askText).toContain("Does the modal flicker here?");
      }),
  );
  it.effect(
    "an agent reads, answers, and resolves a thread on its Manager chat picture with no task, and reaches none from another workspace",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, elsewhere, manager, picture, thread } =
          yield* openManagerPictureThread;

        const writer = {
          actor: DESCRIPTION_COMMENT_ACTOR.AGENT,
          userId: owner,
          agentId: manager.id,
        } as const;

        const inWorkspace = { workspaceId: workspace, writer };
        const outside = { workspaceId: elsewhere, writer };

        const read = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          inWorkspace,
          unparsedWire({ media: picture, status: "open" }),
        );

        const unnamed = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          inWorkspace,
          unparsedWire({ status: "open" }),
        );

        const replied = yield* runCommentTool(
          AGENT_TOOL.REPLY_TO_COMMENT,
          inWorkspace,
          unparsedWire({ thread: thread.id, words: "Cropped in the next one." }),
        );

        const resolved = yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          inWorkspace,
          unparsedWire({ thread: thread.id, resolved: true }),
        );

        const readOutside = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          outside,
          unparsedWire({ media: picture, status: "resolved" }),
        );

        const repliedOutside = yield* runCommentTool(
          AGENT_TOOL.UPDATE_COMMENT,
          outside,
          unparsedWire({ thread: thread.id, resolved: false }),
        );

        expect(read).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          threads: [{ thread: thread.id, mediaId: picture, comments: [{ by: "Charles Pan" }] }],
        });
        expect(unnamed).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.NO_SUBJECT,
        });
        expect(replied).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          thread: thread.id,
          comments: [
            { by: "Charles Pan", words: "Can we crop the header?" },
            { by: `agent ${manager.id}`, words: "Cropped in the next one." },
          ],
        });
        expect(resolved).toMatchObject({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          state: "resolved",
        });
        expect(readOutside).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.NO_MEDIA,
        });
        expect(repliedOutside).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.NO_THREAD_SEEN,
        });
      }),
  );

  it.effect(
    "an agent reads the threads members left on its Manager's chat copy of a picture by the id show_media answered it, never one on a copy in another workspace or another account's, and is told a short id is not one",
    () =>
      Effect.gen(function* () {
        const { owner, workspace, elsewhere, manager, picture, thread, kept } =
          yield* openManagerPictureThread;

        const keptIn = (organizationId: string, userId = owner) =>
          Effect.gen(function* () {
            const conversationId = yield* openAgentConversation(userId, organizationId);

            return Option.getOrThrow(
              yield* keepConversationPicture(
                { userId, conversationId },
                { ...kept, stored: storedAttachmentOf(PICTURE_BYTES.length) },
              ),
            ).id;
          });

        const shown = yield* keptIn(workspace);
        const stranger = yield* openAccount("Grace Hopper");

        const unseen = yield* Effect.forEach(
          [
            { userId: owner, organizationId: elsewhere },
            { userId: stranger, organizationId: yield* openWorkspace(stranger) },
          ],
          ({ userId, organizationId }) =>
            Effect.gen(function* () {
              const copy = yield* keptIn(organizationId, userId);

              return threadOf(
                yield* startMediaCommentThread(
                  { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
                  { clientKey: randomUUID(), media: { id: copy }, words: "Not yours to read." },
                ),
              ).id;
            }),
        );

        const writer = {
          actor: DESCRIPTION_COMMENT_ACTOR.AGENT,
          userId: owner,
          agentId: manager.id,
        } as const;

        const read = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          { workspaceId: workspace, writer },
          unparsedWire({ media: shown, status: "open" }),
        );

        const short = yield* runCommentTool(
          AGENT_TOOL.READ_COMMENTS,
          { workspaceId: workspace, writer },
          unparsedWire({ media: shown.slice(0, 8), status: "open" }),
        );

        expect(read).toEqual({
          status: ACTION_RESULT_STATUS.ACCEPTED,
          threads: [
            expect.objectContaining({
              thread: thread.id,
              mediaId: picture,
              comments: [expect.objectContaining({ words: "Can we crop the header?" })],
            }),
          ],
        });

        for (const id of unseen) expect(JSON.stringify(read)).not.toContain(id);
        expect(short).toEqual({
          status: ACTION_RESULT_STATUS.REJECTED,
          reason: COMMENT_TOOL_REFUSAL.SHORT_MEDIA,
        });
      }),
  );

  it.effect(
    "a thread on a picture with no task is asked of an agent of its workspace the asker sees, hands over the picture, names the thread alone, and withdraws on the thread",
    () =>
      Effect.gen(function* () {
        const { owner, teammate, workspace, elsewhere, manager, picture, thread } =
          yield* openManagerPictureThread;

        const chief = yield* openChiefOfStaff(owner, workspace);
        const away = yield* openManagerAgent(owner, elsewhere);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Logo",
        });

        const home = { taskId: null, workspaceId: workspace };

        const agentOf = (agentId: string) => ({ actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId });

        const askable = yield* Effect.forEach([manager.id, chief.id, away.id], (agentId) =>
          askableAgent(teammate, home, agentOf(agentId)),
        );

        const onTask = yield* askableAgent(
          owner,
          { taskId, workspaceId: workspace },
          agentOf(manager.id),
        );

        expect(askable.map((agent) => agent?.id)).toEqual([manager.id, undefined, undefined]);
        expect(onTask).toBeUndefined();

        const files = yield* memberCommentFiles(teammate, home, [thread]);

        expect(files).toEqual([
          {
            name: PICTURE_NAME,
            mediaType: AGENT_ATTACHMENT_TYPE.PNG,
            data: Buffer.from(PICTURE_BYTES).toString("base64"),
          },
        ]);

        const echo = sentMessageWords({
          id: randomUUID(),
          role: MESSAGE_ROLE.USER,
          parts: [{ type: AGENT_PART.TEXT, text: "Can we crop the header?" }],
          metadata: valueFromJsonText(
            JSON.stringify(
              commentLineMetadata({
                threadId: thread.id,
                mediaId: picture,
                words: "Can we crop the header?",
              }),
            ),
          ),
        });

        expect(echo).toBe("Commented on a picture\n\nCan we crop the header?");

        const text = commentAskMessage({ thread, sender: "Charles Pan" });

        expect(text).toContain(`sent you a comment thread on media "${picture}" to answer`);
        expect(text).toContain("normalized box (x=0.1, y=0.2, width=0.3, height=0.4)");
        expect(text).toContain(`\`reply_to_comment\` on thread "${thread.id}".`);
        expect(text).not.toMatch(/\btask\b/u);

        const inThread = { sender: "Charles Pan", chatThread: "a1b2c3d4" } as const;
        const place = "`thread` `a1b2c3d4`";

        expect(commentAskMessage({ ...inThread, thread })).toContain(place);
        expect(
          reviewAskMessage({
            ...inThread,
            task: undefined,
            threads: [thread],
            media: { id: picture },
          }),
        ).toContain(place);

        const clientKey = randomUUID();
        const member = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate } as const;

        const asked = threadOf(
          yield* actOnCommentThread(member, thread.id, {
            action: DESCRIPTION_COMMENT_ACTION.ASK,
            clientKey,
            to: agentOf(manager.id),
          }),
        );

        yield* withdrawCommentThreadAsk(thread.id, clientKey);

        const withdrawn = Option.getOrThrow(
          yield* readCommentThread(yield* memberDb(teammate), thread.id),
        );

        const kinds = (read: DescriptionCommentThread) => read.entries.map((entry) => entry.kind);

        expect(kinds(asked)).toEqual([
          DESCRIPTION_COMMENT_ENTRY.COMMENT,
          DESCRIPTION_COMMENT_ENTRY.ASKED,
        ]);
        expect(kinds(withdrawn)).toEqual([DESCRIPTION_COMMENT_ENTRY.COMMENT]);
      }),
  );
  it.effect(
    "a member's mention on a thread whose home cannot be read comes back unsent rather than dropped",
    () =>
      Effect.gen(function* () {
        const { teammate, elsewhere, manager, thread } = yield* openManagerPictureThread;
        const words = `[@Manager](https://vespin.dev/stage/agent/${manager.id}) can you crop it?`;

        const outcome = yield* actOnCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate },
          thread.id,
          { action: DESCRIPTION_COMMENT_ACTION.REPLY, clientKey: randomUUID(), words },
        );

        if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) throw new Error(outcome.status);

        const answered = yield* memberCommentAnswer(outcome, {
          userId: teammate,
          workspaceId: elsewhere,
          words,
          clientKey: randomUUID(),
          isReply: true,
        });

        expect(answered).toMatchObject({
          thread: { id: thread.id },
          unsent: [{ actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: manager.id }],
        });
      }),
  );

  it.effect(
    "a review with a thread that cannot be read is handed to nobody and names its agents as unsent",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const workspace = yield* openWorkspace(owner);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Rollout",
        });

        const writer = yield* openTaskAgent(owner, workspace, taskId);
        const mentioned = yield* openTaskAgent(owner, workspace, taskId);
        const member = { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: owner } as const;

        const written = yield* writePage(
          owner,
          taskPageOwner(taskId),
          { title: "Rollout", html: "<p>Ship it in three steps.</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId: writer },
        );

        const page = { id: Option.getOrThrow(written).id, version: 1 };

        const held = threadOf(
          yield* startPageCommentThread(member, {
            clientKey: randomUUID(),
            page,
            words: `[@Agent](https://vespin.dev/stage/agent/${mentioned}) why three steps?`,
          }),
        );

        const words = "Name the owner.";
        const clientKey = randomUUID();
        const outcome = yield* startPageCommentThread(member, { clientKey, page, words });

        if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE) throw new Error(outcome.status);

        const answered = yield* memberCommentAnswer(outcome, {
          userId: owner,
          words,
          clientKey,
          isReply: false,
          along: [held.id, "an id the store fails to read"],
        });

        const threads = yield* Effect.forEach([held.id, threadOf(outcome).id], (id) =>
          Effect.map(
            Effect.flatMap(memberDb(owner), (db) => readCommentThread(db, id)),
            Option.getOrThrow,
          ),
        );

        expect(answered).toMatchObject({
          unsent: [writer, mentioned].map((agentId) => ({
            actor: DESCRIPTION_COMMENT_ACTOR.AGENT,
            agentId,
          })),
        });
        expect(threads.flatMap((each) => each.entries.map((entry) => entry.kind))).toEqual([
          DESCRIPTION_COMMENT_ENTRY.COMMENT,
          DESCRIPTION_COMMENT_ENTRY.COMMENT,
        ]);
      }),
  );

  it.effect(
    "a comment on a task goes to the manager its writer's client names, and one from a client that names no one goes to the agent that showed the page, and no one outside the workspace reaches that manager",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount("Dean Stratakos");
        const teammate = yield* openAccount("Charles Pan");
        const workspace = yield* openWorkspace(owner);
        yield* joinWorkspace(workspace, teammate);
        const manager = yield* openManagerAgent(owner, workspace);
        const elsewhere = yield* openManagerAgent(owner, workspace);

        const { id: taskId } = yield* createTask(owner, {
          organizationId: workspace,
          name: "Rollout",
          managerAgentId: manager.id,
        });

        const shower = yield* openTaskAgent(owner, workspace, taskId);
        yield* Database.use((db) =>
          db.update(agentTable).set({ archivedAt: new Date() }).where(eq(agentTable.id, shower)),
        );

        const written = yield* writePage(
          owner,
          taskPageOwner(taskId),
          { title: "Rollout", html: "<p>Ship it in three steps.</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId: shower },
        );

        const page = { id: Option.getOrThrow(written).id, version: 1 };

        const commented = (to: string | undefined) =>
          Effect.gen(function* () {
            const comment = { clientKey: randomUUID(), words: "Why three steps?" };

            const outcome = yield* startPageCommentThread(
              { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: teammate },
              { ...comment, page },
            );

            if (outcome.status !== DESCRIPTION_COMMENT_OUTCOME.DONE)
              throw new Error(outcome.status);

            const answered = yield* memberCommentAnswer(outcome, {
              ...comment,
              userId: teammate,
              isReply: false,
              to,
            });

            return "unsent" in answered ? answered.unsent?.map(({ agentId }) => agentId) : [];
          });

        expect(yield* commented(manager.id)).toEqual([]);
        expect(yield* commented(undefined)).toEqual([shower]);
        expect(yield* commented(elsewhere.id)).toEqual([elsewhere.id]);

        const outsider = yield* openAccount("Grace Hopper");
        yield* openWorkspace(outsider);

        const reached = (userId: string) =>
          askableAgent(
            userId,
            { taskId, workspaceId: workspace },
            { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: manager.id },
          );

        expect((yield* reached(teammate))?.id).toBe(manager.id);
        expect(yield* reached(outsider)).toBeUndefined();
      }),
  );

  it("bounds long quote, title, and comment text in commentLineMetadata so transcript decoding succeeds", () => {
    const metadata = commentLineMetadata({
      threadId: "22222222-2222-4222-8222-222222222222",
      mediaId: "11111111-1111-4111-8111-111111111111",
      quote: "q".repeat(COMMENT_LINE_BOUNDS.QUOTE_CHARS + 50),
      page: {
        id: "33333333-3333-4333-8333-333333333333",
        title: "t".repeat(COMMENT_LINE_BOUNDS.TITLE_CHARS + 50),
      },
      words: "w".repeat(COMMENT_LINE_BOUNDS.WORDS_CHARS + 50),
    });

    const parsed = commentLineOf({
      id: "msg-1",
      role: MESSAGE_ROLE.USER,
      parts: [{ type: AGENT_PART.TEXT, text: "raw" }],
      metadata: valueFromJsonText(JSON.stringify(metadata)),
    });

    expect(parsed).toBeDefined();
    expect(parsed?.quote?.length).toBeLessThanOrEqual(COMMENT_LINE_BOUNDS.QUOTE_CHARS);
    expect(parsed?.page_title?.length).toBeLessThanOrEqual(COMMENT_LINE_BOUNDS.TITLE_CHARS);
    expect(parsed?.words?.length).toBeLessThanOrEqual(COMMENT_LINE_BOUNDS.WORDS_CHARS);
  });
});
