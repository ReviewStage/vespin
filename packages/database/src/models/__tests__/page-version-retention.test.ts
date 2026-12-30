import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { DESCRIPTION_COMMENT_ACTOR } from "@repo/features/description-comment-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { asc, eq } from "drizzle-orm";
import { Clock, Duration, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { memberDb } from "../../core/scoped-db.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { taskPageVersion } from "../../schemas/task-page.js";
import {
  getTestDB,
  openAccount,
  openInboxItem,
  openManagerAgent,
  startTask,
} from "../../testing/index.js";
import { DESCRIPTION_COMMENT_OUTCOME } from "../comment-thread-writes.js";
import { writeManagerChatMessage } from "../manager-chat-messages.js";
import { startPageCommentThread } from "../page-comments.js";
import { linkSlackInstallation, recordSlackChatMessage } from "../slack-installation-store.js";
import { PAGE_VERSION_RETENTION, prunePageVersions, writePage } from "../task-pages.js";

const START = Date.parse("2026-06-01T12:00:00Z");

const pastRetention = Duration.sum(PAGE_VERSION_RETENTION.KEEP_SUPERSEDED, Duration.minutes(1));

const openHome = Effect.gen(function* () {
  yield* TestClock.setTime(START);
  const userId = yield* openAccount;
  const task = yield* startTask(userId, { name: "Launch plan" });
  const manager = yield* openManagerAgent(userId, task.workspaceId);

  const show = (pageId?: string) =>
    Effect.map(
      writePage(
        userId,
        taskPageOwner(task.id),
        { ...(pageId === undefined ? undefined : { pageId }), title: "Plan", html: "<p>Plan</p>" },
        { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
      ),
      (written) => Option.getOrThrow(written).id,
    );

  return { userId, task, manager, show };
});

const versionsOf = (pageId: string) =>
  Database.use((db) =>
    db
      .select({ version: taskPageVersion.version })
      .from(taskPageVersion)
      .where(eq(taskPageVersion.pageId, pageId))
      .orderBy(asc(taskPageVersion.version)),
  ).pipe(Effect.map((rows) => rows.map((row) => row.version)));

const prune = Effect.flatMap(Clock.currentTimeMillis, (now) => prunePageVersions(new Date(now)));

it.layer(getTestDB())("the page version prune", (it) => {
  it.effect("deletes superseded versions and keeps every page's latest, however old", () =>
    Effect.gen(function* () {
      const { show } = yield* openHome;
      const revised = yield* show();
      yield* show(revised);
      yield* show(revised);
      const single = yield* show();
      yield* TestClock.adjust(pastRetention);

      assert.equal(yield* prune, 2);
      assert.deepEqual(yield* versionsOf(revised), [3]);
      assert.deepEqual(yield* versionsOf(single), [1]);
      assert.equal(yield* prune, 0);
    }),
  );

  it.effect("counts the retention window from when a version was superseded, not shown", () =>
    Effect.gen(function* () {
      const { show } = yield* openHome;
      const page = yield* show();
      yield* show(page);
      yield* TestClock.adjust(pastRetention);
      yield* show(page);

      assert.equal(yield* prune, 1);
      assert.deepEqual(yield* versionsOf(page), [2, 3]);
      yield* TestClock.adjust(pastRetention);
      assert.equal(yield* prune, 1);
      assert.deepEqual(yield* versionsOf(page), [3]);
    }),
  );

  it.effect("keeps a version a comment thread is on", () =>
    Effect.gen(function* () {
      const { show, userId } = yield* openHome;
      const page = yield* show();
      yield* show(page);

      const started = yield* startPageCommentThread(
        { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId },
        { clientKey: randomUUID(), page: { id: page, version: 2 }, words: "Which week?" },
      );

      assert.equal(started.status, DESCRIPTION_COMMENT_OUTCOME.DONE);
      yield* show(page);
      yield* show(page);
      yield* TestClock.adjust(pastRetention);

      assert.equal(yield* prune, 2);
      assert.deepEqual(yield* versionsOf(page), [2, 4]);
    }),
  );

  it.effect("keeps a version an inbox ask offers as an option", () =>
    Effect.gen(function* () {
      const { show, userId, task, manager } = yield* openHome;
      const page = yield* show();
      yield* show(page);
      yield* show(page);
      const itemId = yield* openInboxItem(userId, task.workspaceId, task.id, manager.id, false);
      const now = new Date(yield* Clock.currentTimeMillis);

      yield* Database.use((db) =>
        db.insert(inboxMessage).values({
          itemId,
          author: INBOX_MESSAGE_AUTHOR.AGENT,
          text: "Which plan?",
          createdAt: now,
          ask: {
            type: INBOX_ASK.DECIDE,
            status: INBOX_ASK_STATUS.OPEN,
            options: [
              {
                label: "First",
                media: [
                  {
                    type: INBOX_OPTION_MEDIA.PAGE,
                    pageId: page,
                    version: 1,
                    title: "Plan",
                    place: { taskId: task.id },
                  },
                ],
              },
              { label: "Neither" },
            ],
          },
        }),
      );
      yield* TestClock.adjust(pastRetention);

      assert.equal(yield* prune, 1);
      assert.deepEqual(yield* versionsOf(page), [1, 3]);
    }),
  );

  it.effect("keeps the version a message posted to Slack links to", () =>
    Effect.gen(function* () {
      const { show, userId, task, manager } = yield* openHome;
      const page = yield* show();
      yield* TestClock.adjust(Duration.days(1));
      yield* show(page);
      yield* TestClock.adjust(Duration.days(1));
      const chatId = randomUUID();

      yield* writeManagerChatMessage(yield* memberDb(userId), {
        agentId: manager.id,
        id: chatId,
        clientKey: randomUUID(),
        authorKind: MANAGER_CHAT_AUTHOR.AGENT,
        authorUserId: null,
        authorName: "Launch",
        text: `The plan: https://vespin.dev/acme/task/${task.id}/page/${page}`,
        attachments: [],
        inReplyTo: null,
        broadcast: false,
        turnId: null,
        lineId: null,
        now: new Date(yield* Clock.currentTimeMillis),
      });
      yield* linkSlackInstallation({
        organizationId: task.workspaceId,
        teamId: randomUUID(),
        teamName: "Acme",
        teamUrl: "https://acme.slack.com/",
        userId,
      });
      yield* recordSlackChatMessage({
        agentId: manager.id,
        chatId,
        organizationId: task.workspaceId,
        channelId: "C1",
        ts: "1.1",
        direct: false,
      });
      yield* TestClock.adjust(Duration.days(1));
      yield* show(page);
      yield* show(page);
      yield* TestClock.adjust(pastRetention);

      assert.equal(yield* prune, 2);
      assert.deepEqual(yield* versionsOf(page), [2, 4]);
    }),
  );
});
