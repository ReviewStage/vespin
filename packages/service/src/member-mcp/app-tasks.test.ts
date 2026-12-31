import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { keepConversationPicture } from "@repo/database/models/conversation-pictures";
import { readDescriptionCommentThreads } from "@repo/database/models/description-comments";
import { recordRevision } from "@repo/database/models/description-revisions";
import { writePage } from "@repo/database/models/task-pages";
import { saveDescriptionText } from "@repo/database/models/task-store";
import { agentTable } from "@repo/database/schemas/agent";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages } from "@repo/database/schemas/storage";
import { createTask, openInboxItem, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  INBOX_ASK,
  INBOX_IMAGE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_REPLY,
  INBOX_STATUS,
} from "@repo/features/inbox-wire";
import { PAGE_OWNER, PAGE_SHOWER } from "@repo/features/page-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { ACTION_RESULT_STATUS, MESSAGE_AUTHOR, MESSAGE_ROLE } from "@repo/wire";
import { and, eq } from "drizzle-orm";
import { Clock, DateTime, Effect, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { recordMemberDescriptionNotes } from "../agents/coder-host/description-edit.js";
import { readInboxItem } from "../inbox/inbox-store.js";
import { taskHistoryServed } from "../live/reads/task-history.js";
import { openAskOf } from "../testing/agents-app-support.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import {
  connectWorkspaceGitHub,
  githubReaching,
  type InstallationFixture,
} from "../testing/github-app-fake.js";
import {
  connected,
  MCP_CLIENT,
  memberMcpStanding,
  mintedToken,
  RESOURCE,
  REVISION,
  signUp,
} from "../testing/member-mcp-auth.js";
import {
  DESCRIPTION_NOTE,
  decodeAnswer,
  decodeInbox,
  decodeThreadRead,
  PAGE_SANDBOX,
  RELAY_INSTALLATION,
  STRANGER_ZEPH_INSTALLATION,
  ThreadHeaderSchema,
  type ToolArguments,
} from "../testing/member-mcp-calls.js";
import { MEMBER_MCP_SCOPE } from "./resource.js";
import { SHOWN_PICTURE_BOUNDS } from "./shown-results.js";
import { MEMBER_MCP_TOOL } from "./tools.js";

const decodeHeader = Schema.decodeUnknownSync(ThreadHeaderSchema);

const standing = memberMcpStanding({ pageSandbox: PAGE_SANDBOX });

it.effect(
  "a member's thread reply, ask answer, and description edit through an outside app record that app's client, and the same writes from the desktop app record none",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agent = yield* openTaskAgent(member.userId, workspace, task.id);

        return {
          workspace,
          taskId: task.id,
          asked: yield* openInboxItem(member.userId, workspace, task.id, agent, true),
          replied: yield* openInboxItem(member.userId, workspace, task.id, agent, false),
        };
      }).pipe(Effect.provide(services));

      const askId = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readInboxItem(db, rows.asked),
      ).pipe(
        Effect.map((stored) => openAskOf(Option.getOrThrow(stored).item)),
        Effect.provide(services),
      );

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const waitingOf = () =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({
              name: MEMBER_MCP_TOOL.READ_INBOX,
              arguments: { workspace: `workspace-${rows.workspace}`, settled: true },
            }),
          );

          return decodeInbox(JSON.parse(answer.content[0].text))
            .threads.map((thread) => decodeHeader(thread))
            .filter(({ id }) => id === rows.asked)
            .map(({ status, waitsOnMember }) => ({ status, waitsOnMember }));
        });

      const asking = yield* waitingOf();

      const answers = yield* Effect.forEach(
        [
          [MEMBER_MCP_TOOL.REPLY_TO_THREAD, { threadId: rows.replied, text: "Ship it." }],
          [
            MEMBER_MCP_TOOL.ANSWER_ASK,
            {
              threadId: rows.asked,
              askId,
              answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
            },
          ],
          [MEMBER_MCP_TOOL.EDIT_DESCRIPTION, { taskId: rows.taskId, notes: [DESCRIPTION_NOTE] }],
        ] as const,
        ([name, args]) =>
          Effect.promise(async () =>
            decodeAnswer(await client.callTool({ name, arguments: args })),
          ),
      );

      const answered = yield* waitingOf();

      yield* Effect.promise(() => client.close());

      yield* recordMemberDescriptionNotes(
        { userId: member.userId, taskId: rows.taskId },
        { notes: [{ ...DESCRIPTION_NOTE, text: "From the desktop." }] },
      ).pipe(Effect.provide(services));

      const read = yield* Effect.gen(function* () {
        const threads = yield* Effect.forEach([rows.replied, rows.asked], (itemId) =>
          Effect.map(
            Effect.flatMap(memberDb(member.userId), (db) => readInboxItem(db, itemId)),
            (stored) =>
              (Option.getOrThrow(stored).item.thread ?? [])
                .filter(({ author }) => author === INBOX_MESSAGE_AUTHOR.MEMBER)
                .map(({ via }) => via),
          ),
        );

        const { revisions } = yield* taskHistoryServed.read({
          userId: member.userId,
          input: { id: rows.taskId },
        });

        return {
          messages: threads.flat(),
          revisions: revisions
            .filter(({ lastEdit }) => lastEdit.actor === DESCRIPTION_ACTOR.DEVELOPER)
            .map(({ lastEdit }) => lastEdit.via),
        };
      }).pipe(Effect.provide(services));

      const app = { clientId: MCP_CLIENT.id, name: MCP_CLIENT.name };

      expect(answers.filter((answer) => answer.isError === true)).toEqual([]);
      expect(read).toEqual({ messages: [app, app], revisions: [undefined, app] });
      expect({ asking, answered }).toEqual({
        asking: [{ status: INBOX_STATUS.OPEN, waitsOnMember: true }],
        answered: [{ status: INBOX_STATUS.ANSWERED, waitsOnMember: false }],
      });
    }),
);

it.effect(
  "comment_on_description on a task whose description is empty is refused, pointing to edit_description",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const taskId = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);

        return (yield* createTask(member.userId, { organizationId: workspace, name: "Skis" })).id;
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const answer = yield* Effect.promise(async () =>
        decodeAnswer(
          await client.callTool({
            name: MEMBER_MCP_TOOL.COMMENT_ON_DESCRIPTION,
            arguments: { taskId, quote: "Skis", words: "Pack avalanche gear." },
          }),
        ),
      );

      yield* Effect.promise(() => client.close());

      const threads = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readDescriptionCommentThreads(db, taskId),
      ).pipe(Effect.provide(services));

      expect(JSON.parse(answer.content[0].text)).toEqual({
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: expect.stringMatching(
          new RegExp(`description is empty.*${MEMBER_MCP_TOOL.EDIT_DESCRIPTION}`, "u"),
        ),
      });
      expect(Option.getOrThrow(threads)).toEqual([]);
    }),
);

it.effect(
  "read_inbox names a member's answer by its writer, a Slack teammate's by their name with no user id, and an answer whose writer no longer stands as someone",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agent = yield* openTaskAgent(member.userId, workspace, task.id);

        return {
          workspace,
          asked: yield* openInboxItem(member.userId, workspace, task.id, agent, true),
        };
      }).pipe(Effect.provide(services));

      const askId = yield* Effect.flatMap(memberDb(member.userId), (db) =>
        readInboxItem(db, rows.asked),
      ).pipe(
        Effect.map((stored) => openAskOf(Option.getOrThrow(stored).item)),
        Effect.provide(services),
      );

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const writersOf = () =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({
              name: MEMBER_MCP_TOOL.READ_INBOX,
              arguments: { workspace: `workspace-${rows.workspace}`, threadId: rows.asked },
            }),
          );

          return decodeThreadRead(JSON.parse(answer.content[0].text))
            .thread.messages.map(({ from, fromUserId }) => ({ from, fromUserId }))
            .toSorted((one, other) => one.from.localeCompare(other.from));
        });

      const answerSetTo = (values: Partial<typeof inboxMessage.$inferInsert>) =>
        Effect.flatMap(Database, (db) =>
          db
            .update(inboxMessage)
            .set(values)
            .where(
              and(
                eq(inboxMessage.itemId, rows.asked),
                eq(inboxMessage.author, INBOX_MESSAGE_AUTHOR.MEMBER),
              ),
            ),
        ).pipe(Effect.provide(services));

      yield* Effect.promise(() =>
        client.callTool({
          name: MEMBER_MCP_TOOL.ANSWER_ASK,
          arguments: {
            threadId: rows.asked,
            askId,
            answer: { reply: INBOX_REPLY.CHOSE, choices: ["Approve"] },
          },
        }),
      );

      const named = yield* writersOf();

      yield* answerSetTo({ slackAuthor: { name: "Maya" } });
      const fromSlack = yield* writersOf();

      yield* answerSetTo({ slackAuthor: null, userId: null });
      const unnamed = yield* writersOf();

      yield* Effect.promise(() => client.close());

      expect({ named, fromSlack, unnamed }).toEqual({
        named: [{ from: "agent" }, { from: "you", fromUserId: member.userId }],
        fromSlack: [{ from: "agent" }, { from: "Maya" }],
        unnamed: [{ from: "agent" }, { from: "someone" }],
      });
    }),
);

it.effect(
  "read_inbox lists open threads one line each, the asks waiting on the member alone or the settled too when asked, a page at a time, and reads one thread whole, its messages paged to a bound",
  () =>
    Effect.gen(function* () {
      const { auth, fetch, services } = yield* standing;
      const member = yield* Effect.promise(() => signUp(auth));
      const words = "w".repeat(7_000);

      const rows = yield* Effect.gen(function* () {
        const db = yield* Database;
        const workspace = yield* openWorkspace(member.userId);
        const second = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agent = yield* openTaskAgent(member.userId, workspace, task.id);
        yield* db.update(agentTable).set({ title: "Seat agent" }).where(eq(agentTable.id, agent));
        const notice = () => openInboxItem(member.userId, workspace, task.id, agent, false);
        const settling = yield* notice();
        const notices = yield* Effect.forEach(Array.from({ length: 50 }), notice);
        const asked = yield* openInboxItem(member.userId, workspace, task.id, agent, true);
        const postedAt = (yield* Clock.currentTimeMillis) + 1_000;

        const later = yield* db
          .insert(inboxMessage)
          .values(
            Array.from({ length: 12 }, (_, at) => ({
              itemId: asked,
              author: INBOX_MESSAGE_AUTHOR.AGENT,
              text: `${at} ${words}`,
              createdAt: new Date(postedAt + at * 1_000),
            })),
          )
          .returning({ id: inboxMessage.id });

        return { workspace, second, settling, notices, asked, later: later.map(({ id }) => id) };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(
            await client.callTool({ name: MEMBER_MCP_TOOL.READ_INBOX, arguments: args }),
          );

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const slug = `workspace-${rows.workspace}`;

      const listed = (args: ToolArguments) =>
        Effect.map(call({ workspace: slug, ...args }), ({ text }) => decodeInbox(JSON.parse(text)));

      yield* Effect.promise(() =>
        client.callTool({
          name: MEMBER_MCP_TOOL.CLOSE_THREAD,
          arguments: { threadId: rows.settling, revision: 1 },
        }),
      );

      const first = yield* listed({});
      const next = yield* listed({ offset: first.nextOffset ?? 0 });
      const waiting = yield* listed({ waitingOnMe: true });
      const withSettled = yield* listed({ settled: true, offset: 50 });
      const read = yield* call({ workspace: slug, threadId: rows.asked });
      const page = decodeThreadRead(JSON.parse(read.text)).thread;
      const before = page.older ?? "";

      const older = decodeThreadRead(
        JSON.parse((yield* call({ workspace: slug, threadId: rows.asked, before })).text),
      ).thread;

      const elsewhere = yield* call({
        workspace: `workspace-${rows.second}`,
        threadId: rows.asked,
      });

      const unthreaded = yield* call({ workspace: slug, before });

      yield* Effect.promise(() => client.close());

      const headers = first.threads.map((thread) => decodeHeader(thread));

      expect(headers.length).toBe(50);
      expect(first.nextOffset).toBe(50);
      expect(headers[0]).toEqual({
        id: rows.asked,
        status: INBOX_STATUS.OPEN,
        agentTitle: "Seat agent",
        waitsOnMember: true,
        ask: INBOX_ASK.DECIDE,
      });
      expect(first.threads.some((thread) => "thread" in thread || "messages" in thread)).toBe(
        false,
      );
      expect(headers.slice(1).every(({ waitsOnMember }) => !waitsOnMember)).toBe(true);
      expect(next.nextOffset).toBeUndefined();
      expect(new Set([...first.threads, ...next.threads].map(({ id }) => id))).toEqual(
        new Set([rows.asked, ...rows.notices]),
      );
      expect(waiting.threads.map(({ id }) => id)).toEqual([rows.asked]);
      expect(withSettled.threads.map((thread) => decodeHeader(thread))).toEqual([
        expect.objectContaining({ id: expect.any(String), status: INBOX_STATUS.OPEN }),
        expect.objectContaining({
          id: rows.settling,
          status: INBOX_STATUS.CLOSED,
          waitsOnMember: false,
        }),
      ]);

      expect(read.text.length).toBeLessThan(70_000);
      expect(page.askId).toBe(page.openAsk?.id);
      expect(page.older).toBe(page.messages[0]?.id);
      expect(page.messages.at(-1)?.id).toBe(rows.later.at(-1));
      expect(older.openAsk).toBeUndefined();
      expect(older.older).toBeUndefined();
      expect([...older.messages, ...page.messages].map(({ id }) => id)).toEqual([
        page.askId,
        ...rows.later,
      ]);
      expect([elsewhere.refused, unthreaded.refused]).toEqual([true, true]);
    }),
);

const decodePicturedAnswer = Schema.decodeUnknownSync(
  Schema.Struct({
    content: Schema.Array(
      Schema.Union([
        Schema.Struct({ type: Schema.Literal("text"), text: Schema.String }),
        Schema.Struct({
          type: Schema.Literal("image"),
          data: Schema.String,
          mimeType: Schema.String,
        }),
      ]),
    ),
  }),
);

const SEAT_PLAN_HTML = `<style>\n${"A".repeat(40_001)}`;

const SEAT_PLAN_DESCRIPTION = `${"A".repeat(39_999)}\nSeats`;

it.effect(
  "reading a task lists its pages with who showed them, reading a page, a task, or a description's revision takes the offset to read on from, and reading an agent or its transcript hands back the pictures it showed as image content, at most the bound, passing over one whose file is gone, unless the read leaves them out",
  () =>
    Effect.gen(function* () {
      const blobs = memoryBlobStore();
      const { auth, fetch, services } = yield* memberMcpStanding({ blobStore: blobs.layer });
      const member = yield* Effect.promise(() => signUp(auth));
      const shownCount = SHOWN_PICTURE_BOUNDS.MAX_PICTURES + 1;

      const rows = yield* Effect.gen(function* () {
        const workspace = yield* openWorkspace(member.userId);
        const task = yield* createTask(member.userId, { organizationId: workspace, name: "Seats" });
        const agentId = yield* openTaskAgent(member.userId, workspace, task.id);
        const db = yield* Database;

        const [agent] = yield* db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.id, agentId));

        const conversationId = agent!.conversationId;
        const target = { userId: member.userId, conversationId };
        yield* saveDescriptionText(yield* memberDb(member.userId), task.id, SEAT_PLAN_DESCRIPTION);
        yield* recordRevision({
          taskId: task.id,
          writer: { actor: DESCRIPTION_ACTOR.DEVELOPER },
          userId: member.userId,
          before: "",
          after: SEAT_PLAN_DESCRIPTION,
          changes: 1,
          savedBefore: Option.none(),
        });

        const page = yield* writePage(
          member.userId,
          { kind: PAGE_OWNER.TASK, taskId: task.id },
          { title: "Seat plan", html: SEAT_PLAN_HTML },
          { kind: PAGE_SHOWER.AGENT, agentId },
        );

        const pictureIds = yield* Effect.forEach(
          Array.from({ length: shownCount }, (_, index) => index),
          (index) =>
            Effect.gen(function* () {
              const id = randomUUID();
              const blobKey = `attachments/${id}`;
              yield* TestClock.adjust("1 second");

              const kept = yield* keepConversationPicture(target, {
                stored: { id, blobKey, byteCount: 3 },
                sha256: index.toString(16).padStart(64, "0"),
                contentType: INBOX_IMAGE_TYPE.PNG,
                width: 10,
                height: 10,
              });

              const keptPicture = Option.getOrThrow(kept);
              const keptId = keptPicture.id;

              if (index < shownCount - 1) {
                blobs.objects.set(blobKey, {
                  bytes: new Uint8Array([1, 2, index]),
                  contentType: INBOX_IMAGE_TYPE.PNG,
                  etag: `"${index}"`,
                });
              }

              yield* db.insert(messages).values({
                userId: member.userId,
                conversationId,
                seq: index + 1,
                clientId: randomUUID(),
                placedAt: yield* DateTime.nowAsDate,
                role: MESSAGE_ROLE.ASSISTANT,
                metadata: { author: MESSAGE_AUTHOR.MODEL },
                parts: [
                  {
                    type: `tool-${AGENT_TOOL.SHOW_MEDIA}`,
                    toolCallId: `call-${index}`,
                    state: "output-available",
                    input: { images: [{ path: `shot-${index}.png`, caption: "Seats" }] },
                    output: { status: "accepted", pictures: [{ ...keptPicture }] },
                  },
                ],
              });

              return keptId;
            }),
        );

        return {
          workspace,
          taskId: task.id,
          agentId,
          pageId: Option.getOrThrow(page).id,
          pictureIds,
        };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const { content } = decodePicturedAnswer(
            await client.callTool({ name, arguments: args }),
          );

          const [first, ...rest] = content;

          return {
            answer: first?.type === "text" ? JSON.parse(first.text) : undefined,
            images: rest.flatMap((part) => (part.type === "image" ? [part] : [])),
          };
        });

      const task = yield* call(MEMBER_MCP_TOOL.READ_TASK, { taskId: rows.taskId });

      const inWorkspace = yield* call(MEMBER_MCP_TOOL.READ_TASK, {
        workspace: `workspace-${rows.workspace}`,
        taskId: rows.taskId,
        offset: 40_000,
      });

      const readOn = yield* call(MEMBER_MCP_TOOL.READ_TASK, {
        taskId: rows.taskId,
        offset: 40_000,
      });

      const revision = yield* call(MEMBER_MCP_TOOL.READ_DESCRIPTION_REVISION, {
        taskId: rows.taskId,
        seq: 1,
      });

      const revisionReadOn = yield* call(MEMBER_MCP_TOOL.READ_DESCRIPTION_REVISION, {
        taskId: rows.taskId,
        seq: 1,
        offset: 40_000,
      });

      const pageRead = yield* call(MEMBER_MCP_TOOL.READ_PAGE, {
        pageId: rows.pageId,
        version: 1,
        offset: 8,
      });

      const agent = yield* call(MEMBER_MCP_TOOL.READ_AGENT, { agentId: rows.agentId });

      const bare = yield* call(MEMBER_MCP_TOOL.READ_AGENT, {
        agentId: rows.agentId,
        includePictures: false,
      });

      const transcript = yield* call(MEMBER_MCP_TOOL.READ_AGENT_TRANSCRIPT, {
        agentId: rows.agentId,
      });

      yield* Effect.promise(() => client.close());

      expect(task.answer.pages).toMatchObject([
        {
          id: rows.pageId,
          title: "Seat plan",
          newestVersion: 1,
          shownBy: { agentId: rows.agentId },
        },
      ]);

      const opening = {
        text: SEAT_PLAN_DESCRIPTION.slice(0, 40_000),
        offset: 0,
        totalChars: 40_005,
        leftOutChars: 5,
        nextOffset: 40_000,
      };

      const rest = {
        text: "Seats",
        offset: 40_000,
        totalChars: 40_005,
        leftOutChars: 0,
        nextOffset: null,
      };

      expect(task.answer.description).toMatchObject(opening);
      expect(readOn.answer.description).toMatchObject(rest);
      expect(inWorkspace.answer.description).toMatchObject(rest);
      expect(revision.answer.revision).toEqual({ seq: 1, ...opening });
      expect(revisionReadOn.answer.revision).toEqual({ seq: 1, ...rest });

      expect(pageRead.answer.page).toMatchObject({
        html: "A".repeat(40_000),
        offset: 8,
        totalChars: SEAT_PLAN_HTML.length,
        leftOutChars: 1,
        nextOffset: 40_008,
      });

      const newest = rows.pictureIds.toReversed().slice(1, 1 + SHOWN_PICTURE_BOUNDS.MAX_PICTURES);

      expect(bare.answer.status).toBe("accepted");
      expect(bare.answer.pictures).toBeUndefined();
      expect(bare.images).toEqual([]);

      for (const read of [agent, transcript]) {
        expect(read.answer.pictures.map((picture: { id: string }) => picture.id)).toEqual(newest);
        expect(read.images).toHaveLength(SHOWN_PICTURE_BOUNDS.MAX_PICTURES);
        expect(read.images[0]).toEqual({
          type: "image",
          data: Buffer.from([1, 2, shownCount - 2]).toString("base64"),
          mimeType: INBOX_IMAGE_TYPE.PNG,
        });
      }
    }),
);

const RELAY_FILE = "export const seats = 3;\nexport const sent = 0;";

const STRANGER_FILE = "export const strangerSecret = 1;";

function repositoryFiles(sent: { readonly url: string }): Response | undefined {
  const path = new URL(sent.url).pathname;
  const [, owner, name, ...rest] = path.split("/").slice(1);
  const at = rest.join("/");
  const text = owner === "acme" && name === "relay" ? RELAY_FILE : STRANGER_FILE;

  if (at === "git/ref/heads%2Fmain") {
    return Response.json({ object: { type: "commit", sha: "c".repeat(40) } });
  }

  if (at.startsWith("git/trees/")) {
    return Response.json({ tree: [{ path: `${owner}.ts`, type: "blob" }], truncated: false });
  }

  if (!at.startsWith("contents/")) return undefined;

  return Response.json({
    type: "file",
    size: text.length,
    encoding: "base64",
    content: Buffer.from(text).toString("base64"),
  });
}

it.effect(
  "read_repository_file and list_repository_folder read a task's repository by taskId and never a stranger's task's, and read_task_file and list_task_folder, unlisted, still read it",
  () =>
    Effect.gen(function* () {
      const github = githubReaching(
        [RELAY_INSTALLATION, STRANGER_ZEPH_INSTALLATION],
        undefined,
        {},
        repositoryFiles,
      );

      const { auth, fetch, services } = yield* memberMcpStanding({ github: github.layer });
      const member = yield* Effect.promise(() => signUp(auth));
      const stranger = yield* Effect.promise(() => signUp(auth));

      const rows = yield* Effect.gen(function* () {
        const installed = (ownerId: string, installation: InstallationFixture) =>
          Effect.tap(openWorkspace(ownerId), (id) => connectWorkspaceGitHub(id, installation));

        const own = yield* installed(member.userId, RELAY_INSTALLATION);
        const elsewhere = yield* installed(stranger.userId, STRANGER_ZEPH_INSTALLATION);

        const task = yield* createTask(member.userId, {
          organizationId: own,
          name: "Seats",
          repository: "acme/relay",
        });

        const strangerTask = yield* createTask(stranger.userId, {
          organizationId: elsewhere,
          name: "Ledger",
          repository: "zeph/ledger",
        });

        return { own, taskId: task.id, strangerTaskId: strangerTask.id };
      }).pipe(Effect.provide(services));

      const token = yield* Effect.promise(() =>
        mintedToken(auth, member.cookie, {
          clientId: MCP_CLIENT.id,
          scope: [MEMBER_MCP_SCOPE.MCP],
          resource: RESOURCE,
        }),
      );

      const { client } = yield* connected(fetch, token, REVISION.MODERN);

      const call = (name: string, args: ToolArguments) =>
        Effect.promise(async () => {
          const answer = decodeAnswer(await client.callTool({ name, arguments: args }));

          return { refused: answer.isError === true, text: answer.content[0].text };
        });

      const file = { path: "src/invite.ts", ref: "main" };
      const folder = { path: "src", ref: "main" };
      const { taskId, strangerTaskId } = rows;

      const read = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, { taskId, ...file });
      const listed = yield* call(MEMBER_MCP_TOOL.LIST_REPOSITORY_FOLDER, { taskId, ...folder });

      const byRepository = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, {
        workspace: `workspace-${rows.own}`,
        repository: "acme/relay",
        ...file,
      });

      const both = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, {
        taskId,
        repository: "acme/relay",
        ...file,
      });

      const strangerRead = yield* call(MEMBER_MCP_TOOL.READ_REPOSITORY_FILE, {
        taskId: strangerTaskId,
        ...file,
      });

      const strangerListed = yield* call(MEMBER_MCP_TOOL.LIST_REPOSITORY_FOLDER, {
        taskId: strangerTaskId,
        ...folder,
      });

      const oldRead = yield* call("read_task_file", { taskId, ...file });
      const oldListed = yield* call("list_task_folder", { taskId, ...folder });

      const oldStrangerRead = yield* call("read_task_file", {
        taskId: strangerTaskId,
        ...file,
      });

      const { tools } = yield* Effect.promise(() => client.listTools());

      yield* Effect.promise(() => client.close());

      expect(read.refused, read.text).toBe(false);
      expect(read.text).toContain("export const seats = 3;");
      expect(listed.refused, listed.text).toBe(false);
      expect(listed.text).toContain("acme.ts");
      expect(byRepository.refused, byRepository.text).toBe(false);
      expect(byRepository.text).toContain("export const seats = 3;");
      expect(both.refused).toBe(true);

      for (const answer of [strangerRead, strangerListed, oldStrangerRead]) {
        expect(answer.refused).toBe(true);
        expect(answer.text).not.toContain("strangerSecret");
        expect(answer.text).not.toContain("zeph");
        expect(answer.text).not.toContain(strangerTaskId);
      }

      expect(oldRead).toEqual(read);
      expect(oldListed).toEqual(listed);

      expect(tools.map((tool) => tool.name)).not.toContain("read_task_file");
      expect(tools.map((tool) => tool.name)).not.toContain("list_task_folder");
    }),
);
