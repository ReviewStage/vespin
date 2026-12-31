import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { INBOX_LINE } from "@repo/features/inbox-list-model";
import {
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  type InboxMessageAuthor,
} from "@repo/features/inbox-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  type MessageSearchHit,
} from "@repo/features/message-search-live";
import {
  MESSAGE_SEARCH_SORT,
  type MessageSearchSort,
  messageSearchAsked,
  messageSearchFiltersSchema,
  messageSearchWords,
  searchesMessageText,
} from "@repo/features/message-search-query";
import { TASK_STATUS } from "@repo/features/task-wire";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { task } from "../../schemas/task.js";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openChiefOfStaff,
  openInboxItem,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import { searchMessages } from "../message-search.js";

const ZONE = "UTC";

const decodeFilters = Schema.decodeUnknownSync(Schema.fromJsonString(messageSearchFiltersSchema));

const searched = (
  userId: string,
  typed: string,
  sort: MessageSearchSort = MESSAGE_SEARCH_SORT.BEST,
  workspaceId?: string,
) =>
  Effect.gen(function* () {
    const asked = messageSearchAsked(typed, ZONE, sort, workspaceId);

    if (asked === undefined) return [];

    return yield* searchMessages({
      userId,
      workspaceId: asked.workspaceId,
      words: searchesMessageText(asked.query) ? messageSearchWords(asked.query) : undefined,
      filters: asked.filters === undefined ? {} : decodeFilters(asked.filters),
      sort,
    });
  });

const idsOf = (hits: readonly MessageSearchHit[]) => hits.map((hit) => hit.id).toSorted();

interface Look {
  readonly id: string;
  readonly kind: MessageSearchHit["kind"];
  readonly agentModel: MessageSearchHit["agentModel"];
  readonly agentFace: MessageSearchHit["agentFace"];
  readonly taskStatus: MessageSearchHit["taskStatus"];
  readonly itemKind: MessageSearchHit["itemKind"];
}

interface Said {
  readonly author?: InboxMessageAuthor;
  readonly userId?: string;
  readonly at?: string;
  readonly threadRoot?: string;
  readonly broadcast?: boolean;
}

const said = (
  agentId: string,
  text: string,
  { author, userId, at, threadRoot, broadcast }: Said = {},
) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const chatId = `chat-${randomUUID()}`;
    const written = author ?? INBOX_MESSAGE_AUTHOR.MEMBER;

    const [row] = yield* sql<{ readonly id: string }>`insert into inbox_message
      (agent_id, chat_id, author, user_id, author_name, text, created_at, thread_root, broadcast)
      values (${agentId}, ${chatId}, ${written}, ${userId ?? null}, ${written === INBOX_MESSAGE_AUTHOR.MEMBER ? "Ada Quill" : "Release Manager"}, ${text}, ${at ?? "2026-11-01T12:00:00Z"}::timestamptz, ${threadRoot ?? null}, ${broadcast ?? false})
      returning id::text as id`;

    return { id: row?.id ?? "", chatId };
  });

const itemSaying = (
  userId: string,
  workspaceId: string,
  taskId: string | null,
  agentId: string,
  title: string,
  text: string,
  asking = false,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const itemId = yield* openInboxItem(userId, workspaceId, taskId, agentId, asking);
    yield* db.update(inboxItem).set({ title }).where(eq(inboxItem.id, itemId));

    const [message] = yield* db
      .update(inboxMessage)
      .set({ text })
      .where(eq(inboxMessage.itemId, itemId))
      .returning({ id: inboxMessage.id });

    return { itemId, messageId: message?.id ?? "" };
  });

const taskDescribed = (
  userId: string,
  organizationId: string,
  name: string,
  description: string,
  githubAccess: GitHubAccess = GITHUB_ACCESS.APP,
) =>
  Effect.gen(function* () {
    const created = yield* createTask(userId, {
      organizationId,
      name,
      repository: "acme/relay",
      githubAccess,
    });

    yield* Database.use((db) =>
      db.update(task).set({ description }).where(eq(task.id, created.id)),
    );

    return created;
  });

it.layer(getTestDB())("message search", (it) => {
  it.effect(
    "finds only what each reader can open: no other member's Chief of Staff, GitHub-private task, other workspace, or deleted message",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const outsider = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const manager = yield* openManagerAgent(owner, workspaceId);
        const chief = yield* openChiefOfStaff(owner, workspaceId);

        const shared = yield* said(manager.id, "The zorbleflux rollout is green.", {
          userId: owner,
        });

        const chiefs = yield* said(chief.id, "Budget the zorbleflux spend.", { userId: owner });
        const gone = yield* said(manager.id, "Drop the zorbleflux banner.", { userId: owner });

        yield* Database.use((db) => db.delete(inboxMessage).where(eq(inboxMessage.id, gone.id)));

        const open = yield* taskDescribed(
          owner,
          workspaceId,
          "Ship it",
          "Plan the zorbleflux cut.",
        );

        const hidden = yield* taskDescribed(
          owner,
          workspaceId,
          "Invoices",
          "Zorbleflux invoices wait on a review.",
          GITHUB_ACCESS.TOKEN,
        );

        const posted = yield* itemSaying(
          owner,
          workspaceId,
          hidden.id,
          manager.id,
          "Zorbleflux invoices",
          "The zorbleflux totals are off.",
        );

        const elsewhere = yield* openWorkspace(outsider);
        const outsiders = yield* openManagerAgent(outsider, elsewhere);
        const theirs = yield* said(outsiders.id, "Their zorbleflux notes.", { userId: outsider });
        const side = yield* openWorkspace(owner);
        const sideManager = yield* openManagerAgent(owner, side);

        const sideSaid = yield* said(sideManager.id, "The side zorbleflux list.", {
          userId: owner,
        });

        const ownersHere = [
          shared.id,
          chiefs.id,
          open.id,
          hidden.id,
          posted.itemId,
          posted.messageId,
        ].toSorted();

        expect(idsOf(yield* searched(owner, "zorbleflux"))).toEqual(
          [...ownersHere, sideSaid.id].toSorted(),
        );
        expect(idsOf(yield* searched(owner, "zorbleflux", undefined, workspaceId))).toEqual(
          ownersHere,
        );
        expect(idsOf(yield* searched(owner, "zorbleflux", undefined, side))).toEqual([sideSaid.id]);
        expect(idsOf(yield* searched(owner, "zorbleflux", undefined, elsewhere))).toEqual([]);
        expect(idsOf(yield* searched(outsider, "zorbleflux", undefined, workspaceId))).toEqual([]);
        expect(idsOf(yield* searched(teammate, "zorbleflux"))).toEqual(
          [shared.id, open.id].toSorted(),
        );
        expect(idsOf(yield* searched(outsider, "zorbleflux"))).toEqual([theirs.id]);
        expect(idsOf(yield* searched(teammate, "in:inbox from:agents"))).toEqual([]);
      }),
  );

  it.effect(
    "keeps the ids of a linked Inbox item off a chat hit whose reader cannot open that item",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const sql = yield* SqlClient.SqlClient;

        const hidden = yield* taskDescribed(
          owner,
          workspaceId,
          "Ledger",
          "Reconcile the ledger.",
          GITHUB_ACCESS.TOKEN,
        );

        const posted = yield* itemSaying(
          owner,
          workspaceId,
          hidden.id,
          manager.id,
          "Ledger review",
          "The ledger needs a look.",
        );

        const [linked] = yield* sql<{ readonly id: string }>`insert into inbox_message
          (agent_id, chat_id, item_id, author, author_name, text, created_at)
          values (${manager.id}, ${`chat-${randomUUID()}`}, ${posted.itemId}, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Release Manager', 'The brambleworth figures moved to the chat.', now())
          returning id::text as id`;

        const linkedOf = (hits: readonly MessageSearchHit[]) =>
          hits.flatMap(({ id, kind, placeId, itemId, taskId, taskNumber }) =>
            id === linked?.id ? [{ kind, placeId, itemId, taskId, taskNumber }] : [],
          );

        expect(linkedOf(yield* searched(owner, "brambleworth"))).toEqual([
          {
            kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
            placeId: posted.itemId,
            itemId: posted.itemId,
            taskId: hidden.id,
            taskNumber: hidden.number,
          },
        ]);
        expect(linkedOf(yield* searched(teammate, "brambleworth"))).toEqual([
          {
            kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT,
            placeId: manager.id,
            itemId: null,
            taskId: null,
            taskNumber: null,
          },
        ]);
      }),
  );

  it.effect(
    "draws each hit with its own place's icon, and none of a place its reader cannot open",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const face = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE };
        const db = yield* Database;
        const sql = yield* SqlClient.SqlClient;
        yield* db.update(agentTable).set({ face }).where(eq(agentTable.id, manager.id));

        const chat = yield* said(manager.id, "The quillotine dashboard is live.", {
          userId: owner,
        });

        const done = yield* taskDescribed(owner, workspaceId, "Dashboards", "Quillotine charts.");
        yield* db.update(task).set({ status: TASK_STATUS.DONE }).where(eq(task.id, done.id));

        const hidden = yield* taskDescribed(
          owner,
          workspaceId,
          "Payroll",
          "Quillotine payroll export.",
          GITHUB_ACCESS.TOKEN,
        );

        const asked = yield* itemSaying(
          owner,
          workspaceId,
          hidden.id,
          manager.id,
          "Export format",
          "Pick the quillotine format.",
          true,
        );

        const [linked] = yield* sql<{ readonly id: string }>`insert into inbox_message
          (agent_id, chat_id, item_id, author, author_name, text, created_at)
          values (${manager.id}, ${`chat-${randomUUID()}`}, ${asked.itemId}, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Release Manager', 'The quillotine format moved to the chat.', now())
          returning id::text as id`;

        const turned = yield* itemSaying(
          owner,
          workspaceId,
          null,
          manager.id,
          "Chart colors",
          "Choose the quillotine colors.",
          true,
        );

        const settled = yield* itemSaying(
          owner,
          workspaceId,
          null,
          manager.id,
          "Legend",
          "Where does the quillotine legend go?",
        );

        const resolved = yield* itemSaying(
          owner,
          workspaceId,
          null,
          manager.id,
          "Old export",
          "The quillotine export shipped.",
        );

        const coder = yield* openTaskAgent(owner, workspaceId, done.id);

        const coded = yield* itemSaying(
          owner,
          workspaceId,
          done.id,
          coder,
          "Chart axes",
          "The quillotine axes are drawn.",
        );

        yield* sql`insert into inbox_message (item_id, author, user_id, text, created_at)
          values (${turned.itemId}, ${INBOX_MESSAGE_AUTHOR.MEMBER}, ${owner}, 'Teal, please.', now())`;

        yield* sql`insert into inbox_message (item_id, author, user_id, text, answers, created_at)
          values (${settled.itemId}, ${INBOX_MESSAGE_AUTHOR.MEMBER}, ${owner}, 'Below it.', ${JSON.stringify({ ask: settled.messageId })}::jsonb, now())`;

        yield* db
          .update(inboxItem)
          .set({ status: INBOX_STATUS.CLOSED, closedBy: owner })
          .where(eq(inboxItem.id, resolved.itemId));

        const hiddenCoder = yield* openTaskAgent(owner, workspaceId, hidden.id);

        const taskless = yield* itemSaying(
          owner,
          workspaceId,
          null,
          hiddenCoder,
          "Payroll axes",
          "The quillotine payroll axes are drawn.",
        );

        const byId = (looks: readonly Look[]) =>
          looks.toSorted((one, other) => (one.id < other.id ? -1 : 1));

        const looksOf = (hits: readonly MessageSearchHit[]) =>
          byId(
            hits.map(({ id, kind, agentModel, agentFace, taskStatus, itemKind }) => ({
              id,
              kind,
              agentModel,
              agentFace,
              taskStatus,
              itemKind,
            })),
          );

        const manageds = { agentModel: manager.model, agentFace: face, taskStatus: null };
        const placeless = { agentModel: null, agentFace: null, taskStatus: null };
        const chatLook = { kind: MESSAGE_SEARCH_KIND.MANAGER_CHAT, ...manageds, itemKind: null };
        const itemLook = { kind: MESSAGE_SEARCH_KIND.INBOX_THREAD, ...manageds };
        const taskLook = { kind: MESSAGE_SEARCH_KIND.TASK, ...placeless, itemKind: null };

        const both = [
          { id: chat.id, ...chatLook },
          { id: done.id, ...taskLook, taskStatus: TASK_STATUS.DONE },
          { id: turned.messageId, ...itemLook, itemKind: INBOX_LINE.SAID },
          { id: settled.messageId, ...itemLook, itemKind: INBOX_LINE.SETTLED },
          { id: resolved.messageId, ...itemLook, itemKind: INBOX_LINE.RESOLVED },
          {
            id: coded.messageId,
            ...itemLook,
            agentModel: "anthropic/claude-opus-5.5",
            agentFace: null,
            itemKind: INBOX_LINE.SAID,
          },
        ];

        expect(looksOf(yield* searched(owner, "quillotine"))).toEqual(
          byId([
            ...both,
            { id: hidden.id, ...taskLook, taskStatus: TASK_STATUS.TODO },
            { id: asked.messageId, ...itemLook, itemKind: INBOX_LINE.DECIDE },
            {
              id: taskless.messageId,
              ...itemLook,
              agentModel: "anthropic/claude-opus-5.5",
              agentFace: null,
              itemKind: INBOX_LINE.SAID,
            },
            { id: linked?.id ?? "", ...itemLook, itemKind: INBOX_LINE.DECIDE },
          ]),
        );
        expect(looksOf(yield* searched(teammate, "quillotine"))).toEqual(
          byId([
            ...both,
            { id: linked?.id ?? "", ...chatLook },
            {
              id: taskless.messageId,
              ...itemLook,
              agentModel: null,
              agentFace: null,
              itemKind: INBOX_LINE.SAID,
            },
          ]),
        );
      }),
  );

  it.effect("marks the words a loose match does hold, and shows a link by its label", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const lead = "The rig was never registered so none of its jobs have run. ".repeat(4);

      const loose = yield* said(
        manager.id,
        `${lead}See [@Rig review](https://vespin.dev/acme/agent/1/page/2_(rig)): **the vexillum problem** stands.`,
      );

      const [hit] = yield* searched(owner, "vexillums problem taylor");

      expect(hit?.id).toBe(loose.id);
      expect(hit?.snippet).toContain("See Rig review: the vexillum problem stands");
      expect(hit?.marks.map(([start, end]) => hit.snippet.slice(start, end))).toEqual([
        "vexillum",
        "problem",
      ]);
    }),
  );

  it.effect("keeps the short words around a match", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      yield* said(manager.id, "Fix the vexillum bug so I can go to it");

      const [hit] = yield* searched(owner, "vexillum");

      expect(hit?.snippet).toBe("Fix the vexillum bug so I can go to it");
    }),
  );

  it.effect("credits a Slack teammate's message to them, not to the member it ran as", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const other = yield* openManagerAgent(owner, workspaceId);

      yield* Database.use((db) =>
        db.update(user).set({ name: "Ada Quill" }).where(eq(user.id, owner)),
      );

      const own = yield* said(manager.id, "The grimblewick export is done.", {
        userId: owner,
        at: "2026-11-01T12:00:00Z",
      });

      const guests = yield* said(other.id, "The grimblewick export is done.", {
        userId: owner,
        at: "2026-11-02T12:00:00Z",
      });

      yield* Database.use((db) =>
        db
          .update(inboxMessage)
          .set({ slackAuthor: { name: "Maya" } })
          .where(eq(inboxMessage.id, guests.id)),
      );

      const authorsOf = (hits: readonly MessageSearchHit[]) =>
        hits.map(({ id, authorUserId, authorName }) => ({ id, authorUserId, authorName }));

      const ownHit = { id: own.id, authorUserId: owner, authorName: "Ada Quill" };

      expect(authorsOf(yield* searched(owner, "grimblewick"))).toEqual([
        ownHit,
        { id: guests.id, authorUserId: null, authorName: "Maya" },
      ]);
      expect(authorsOf(yield* searched(owner, "grimblewick from:@ada"))).toEqual([ownHit]);
    }),
  );

  it.effect("ranks closer and newer matches first, and Newest orders by date alone", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const other = yield* openManagerAgent(owner, workspaceId);
      const third = yield* openManagerAgent(owner, workspaceId);

      const apart = yield* said(
        manager.id,
        "Quandrimax stalled, and after a long wait the gate let the batch through.",
        { at: "2026-11-10T00:00:00Z" },
      );

      const close = yield* said(other.id, "The quandrimax gate opened on retry.", {
        at: "2026-11-01T00:00:00Z",
      });

      const older = yield* said(third.id, "The quandrimax gate opened on retry.", {
        at: "2026-06-01T00:00:00Z",
      });

      const best = yield* searched(owner, "quandrimax gate");

      expect(best.map((hit) => hit.id)).toEqual([close.id, older.id, apart.id]);
      expect(best.map((hit) => hit.rank)).toEqual([0, 1, 2]);

      const newest = yield* searched(owner, "quandrimax gate", MESSAGE_SEARCH_SORT.NEWEST);

      expect(newest.map((hit) => hit.id)).toEqual([apart.id, close.id, older.id]);
      expect(idsOf(yield* searched(owner, "quandrimax -stalled"))).toEqual(
        [close.id, older.id].toSorted(),
      );

      const [first] = best;

      expect(first?.kind).toBe(MESSAGE_SEARCH_KIND.MANAGER_CHAT);
      expect(first?.field).toBe(MESSAGE_SEARCH_FIELD.MESSAGE);
      expect(first?.chatId).toBe(close.chatId);
      expect(first?.placeId).toBe(other.id);
      expect(
        first?.marks.map(([start, end]) => first.snippet.slice(start, end).toLowerCase()),
      ).toEqual(["quandrimax", "gate"]);
    }),
  );

  it.effect(
    "ranks a short message strictly above a newer long task description that repeats its word",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);

        const message = yield* said(manager.id, "The flumberwick sync is stuck again.", {
          at: "2026-11-30T00:00:00Z",
        });

        const described = yield* taskDescribed(
          owner,
          workspaceId,
          "Tidy the release checklist",
          [
            "The release checklist grew one step at a time, and nobody owns most of it now.",
            "Walk each step with the on-call engineer, drop what no longer runs, and merge the duplicates.",
            "Start with flumberwick, since it fails most often and blocks the rest of the list.",
            "The flumberwick step stays, since the nightly export still reads it before the build starts.",
            "Write down who runs each remaining step and how long it takes on a quiet week.",
            "Move the flumberwick notes beside the deploy notes so both are read in one pass.",
            "Close out with a short summary in the team channel, and ask whether flumberwick needs a dashboard.",
          ].join(" "),
        );

        yield* Database.use((db) =>
          db
            .update(task)
            .set({ updatedAt: new Date("2026-12-01T00:00:00Z") })
            .where(eq(task.id, described.id)),
        );

        const best = yield* searched(owner, "flumberwick");

        expect(best.map((hit) => hit.id)).toEqual([message.id, described.id]);
        expect(best.map((hit) => hit.field)).toEqual([
          MESSAGE_SEARCH_FIELD.MESSAGE,
          MESSAGE_SEARCH_FIELD.DESCRIPTION,
        ]);
      }),
  );

  it.effect(
    "ranks the reader's own message first, then a Manager's message to them, then another's, then a task, under Best match",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);

        const mine = yield* openManagerAgent(owner, workspaceId);
        const replying = yield* openManagerAgent(owner, workspaceId);
        const shared = yield* openManagerAgent(owner, workspaceId);
        const words = "The quillbrack sync is stuck again.";

        const own = yield* said(mine.id, words, { userId: owner, at: "2026-11-26T00:00:00Z" });

        const toReader = yield* said(replying.id, words, {
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          at: "2026-11-27T00:00:00Z",
        });

        const asked = yield* said(shared.id, "Can you look at the nightly export?", {
          userId: teammate,
          at: "2026-11-27T12:00:00Z",
        });

        const toTeammate = yield* said(shared.id, words, {
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          threadRoot: asked.chatId,
          at: "2026-11-28T00:00:00Z",
        });

        const described = yield* taskDescribed(owner, workspaceId, "Quillbrack sync", words);

        yield* Database.use((db) =>
          db
            .update(task)
            .set({ updatedAt: new Date("2026-11-29T00:00:00Z") })
            .where(eq(task.id, described.id)),
        );

        const best = yield* searched(owner, "quillbrack");

        expect(best.map((hit) => hit.id)).toEqual([
          own.id,
          toReader.id,
          toTeammate.id,
          described.id,
        ]);

        const newest = yield* searched(owner, "quillbrack", MESSAGE_SEARCH_SORT.NEWEST);

        expect(newest.map((hit) => hit.id)).toEqual([
          described.id,
          toTeammate.id,
          toReader.id,
          own.id,
        ]);
      }),
  );

  it.effect("keeps three hits a place, together, and finds a word as it is typed or mistyped", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const other = yield* openManagerAgent(owner, workspaceId);
      const root = yield* said(manager.id, "Vintrelope one", { at: "2026-11-05T00:00:00Z" });

      for (const day of ["01", "02", "03", "04"]) {
        yield* said(manager.id, `Vintrelope ${day}`, {
          at: `2026-11-${day}T00:00:00Z`,
          threadRoot: root.chatId,
        });
      }

      const elsewhere = yield* said(other.id, "Vintrelope elsewhere", {
        at: "2026-10-01T00:00:00Z",
      });

      const hits = yield* searched(owner, "vintrelope", MESSAGE_SEARCH_SORT.NEWEST);

      expect(hits.map((hit) => hit.placeId)).toEqual([
        manager.id,
        manager.id,
        manager.id,
        other.id,
      ]);
      expect(hits[0]?.id).toBe(root.id);
      expect(hits[1]?.kind).toBe(MESSAGE_SEARCH_KIND.MANAGER_THREAD);
      expect(hits[1]?.threadRoot).toBe(root.chatId);
      expect(hits[3]?.id).toBe(elsewhere.id);

      expect(idsOf(yield* searched(owner, "vintrel"))).toEqual(idsOf(hits));

      const mistyped = yield* searched(owner, "vintrelpoe elsewhere");

      expect(mistyped.map((hit) => hit.id)).toContain(elsewhere.id);
      const found = mistyped.find((hit) => hit.id === elsewhere.id);

      expect(found?.marks.map(([start, end]) => found.snippet.slice(start, end))).toEqual([
        "elsewhere",
      ]);
    }),
  );

  it.effect(
    "finds a mistyped word in a task's name, and only an exact one in its description",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        const named = yield* taskDescribed(owner, workspaceId, "Quandrifold export", "Ship it.");

        const described = yield* taskDescribed(
          owner,
          workspaceId,
          "Ship it",
          "Quandrifold export.",
        );

        const mistyped = yield* searched(owner, "quandrfold");

        expect(mistyped.map(({ id, field }) => ({ id, field }))).toEqual([
          { id: named.id, field: MESSAGE_SEARCH_FIELD.TITLE },
        ]);
        expect(idsOf(yield* searched(owner, "quandrifold"))).toEqual(
          [named.id, described.id].toSorted(),
        );
      }),
  );

  it.effect("orders exact and mistyped hits together by date under Newest", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const manager = yield* openManagerAgent(owner, workspaceId);
      const other = yield* openManagerAgent(owner, workspaceId);

      const exact = yield* said(manager.id, "The sprocketfen queue drained.", {
        at: "2026-11-01T00:00:00Z",
      });

      const mistyped = yield* said(other.id, "The sprocktfen queue drained again.", {
        at: "2026-11-09T00:00:00Z",
      });

      const newest = yield* searched(owner, "sprocketfen", MESSAGE_SEARCH_SORT.NEWEST);

      expect(newest.map((hit) => hit.id)).toEqual([mistyped.id, exact.id]);
    }),
  );

  it.effect(
    "carries the line before and after a message hit from its own chat, thread, or Inbox thread, and only lines the reader may open",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(owner);
        yield* joinWorkspace(workspaceId, teammate);
        const manager = yield* openManagerAgent(owner, workspaceId);
        const chief = yield* openChiefOfStaff(owner, workspaceId);
        const sql = yield* SqlClient.SqlClient;

        yield* said(manager.id, "Morning, team.\nThe second line stays out.", {
          userId: owner,
          at: "2026-11-01T10:00:00Z",
        });

        yield* said(chief.id, "A private note for the chief.", {
          userId: owner,
          at: "2026-11-01T10:01:00Z",
        });

        const gone = yield* said(manager.id, "This line is taken back.", {
          userId: owner,
          at: "2026-11-01T10:02:00Z",
        });

        const chat = yield* said(manager.id, "The glimmerquay build is ready.", {
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          at: "2026-11-01T10:03:00Z",
        });

        const reply = yield* said(manager.id, "Ship the glimmerquay build tonight.", {
          userId: owner,
          at: "2026-11-01T10:04:00Z",
          threadRoot: chat.chatId,
        });

        yield* said(manager.id, `Shipping now. ${"Then the notes. ".repeat(20)}`, {
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          at: "2026-11-01T10:05:00Z",
          threadRoot: chat.chatId,
        });

        yield* said(manager.id, "Also posted to the chat.", {
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          at: "2026-11-01T10:05:30Z",
          threadRoot: chat.chatId,
          broadcast: true,
        });

        yield* said(manager.id, "Done for today.", {
          userId: owner,
          at: "2026-11-01T10:06:00Z",
        });

        yield* Database.use((db) => db.delete(inboxMessage).where(eq(inboxMessage.id, gone.id)));

        const posted = yield* itemSaying(
          owner,
          workspaceId,
          null,
          manager.id,
          "A question",
          "Is the glimmerquay build signed?",
        );

        yield* sql`insert into inbox_message (item_id, author, text, created_at)
          select ${posted.itemId}, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Before the ask came this.', created_at - interval '1 minute'
          from inbox_message where id = ${posted.messageId}`;

        const planned = yield* taskDescribed(
          owner,
          workspaceId,
          "Signing",
          "Sign the glimmerquay build.",
        );

        const contextOf = (hits: readonly MessageSearchHit[]) =>
          Object.fromEntries(hits.map((hit) => [hit.id, hit.context]));

        const expected = {
          [chat.id]: { before: "Morning, team.", after: "Also posted to the chat." },
          [reply.id]: {
            before: "The glimmerquay build is ready.",
            after: `Shipping now. ${"Then the notes. ".repeat(9)}T…`,
          },
          [posted.messageId]: { before: "Before the ask came this.", after: null },
          [planned.id]: undefined,
        };

        expect(contextOf(yield* searched(owner, "glimmerquay"))).toEqual(expected);
        expect(contextOf(yield* searched(teammate, "glimmerquay"))).toEqual(expected);
      }),
  );

  it.effect("keeps a busy place from crowding the other places out", () =>
    Effect.gen(function* () {
      const owner = yield* openAccount;
      const workspaceId = yield* openWorkspace(owner);
      const busy = yield* openManagerAgent(owner, workspaceId);
      const quiet = yield* openManagerAgent(owner, workspaceId);
      const sql = yield* SqlClient.SqlClient;

      yield* sql`insert into inbox_message (agent_id, chat_id, author, author_name, text, created_at)
        select ${busy.id}, 'chat-busy-' || n, ${INBOX_MESSAGE_AUTHOR.AGENT}, 'Release Manager',
          'Plorvex check ' || n, '2026-11-10T00:00:00Z'::timestamptz + n * interval '1 minute'
        from generate_series(1, 150) as n`;

      yield* said(quiet.id, "Plorvex check alone", {
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        at: "2026-10-01T00:00:00Z",
      });

      for (const sort of Object.values(MESSAGE_SEARCH_SORT)) {
        const hits = yield* searched(owner, "plorvex", sort);

        expect(hits.map((hit) => hit.placeId)).toEqual([busy.id, busy.id, busy.id, quiet.id]);
      }

      const scoped = yield* searched(owner, "from:agents");

      expect(scoped.map((hit) => hit.placeId)).toEqual([busy.id, busy.id, busy.id, quiet.id]);
    }),
  );

  it.effect(
    "answers a search of filters alone newest first with leading words, and names whom it was from",
    () =>
      Effect.gen(function* () {
        const owner = yield* openAccount;
        const db = yield* Database;
        yield* db.update(user).set({ name: "Ada Quill" }).where(eq(user.id, owner));
        const workspaceId = yield* openWorkspace(owner);
        const manager = yield* openManagerAgent(owner, workspaceId);

        const keyed = yield* taskDescribed(owner, workspaceId, "Billing", "Plain words only.");

        const posted = yield* itemSaying(
          owner,
          workspaceId,
          keyed.id,
          manager.id,
          "A question",
          "Merge the branch when the checks pass.",
        );

        const written = yield* said(manager.id, "Merge it tomorrow, please.", {
          userId: owner,
          at: "2026-12-02T00:00:00Z",
        });

        const agents = yield* said(manager.id, "Merge done.", {
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          at: "2026-12-03T00:00:00Z",
        });

        const inTask = yield* searched(owner, `in:TW-${keyed.number}`);

        expect(idsOf(inTask)).toEqual([keyed.id, posted.itemId, posted.messageId].toSorted());
        expect(inTask.every((hit) => hit.marks.length === 0)).toBe(true);
        expect(inTask.find((hit) => hit.id === posted.messageId)?.snippet).toBe(
          "Merge the branch when the checks pass.",
        );

        expect(idsOf(yield* searched(owner, "merge from:@ada"))).toEqual([written.id]);
        expect(idsOf(yield* searched(owner, "merge from:agents in:inbox"))).toEqual([
          posted.messageId,
        ]);
        expect(
          (yield* searched(owner, `merge from:agents after:2026-12-03`)).map((hit) => hit.id),
        ).toEqual([agents.id]);
        expect(yield* searched(owner, "after:2026-12-01")).toEqual([]);
      }),
  );
});
