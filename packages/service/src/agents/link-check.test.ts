import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { startPageCommentThread } from "@repo/database/models/description-comments";
import { writePage } from "@repo/database/models/task-pages";
import { createTask } from "@repo/database/models/task-store";
import { organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openManagerAgent, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { DESCRIPTION_COMMENT_ACTOR } from "@repo/features/description-comment-wire";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Effect, Layer, Option, Result } from "effect";
import { postInboxThread } from "../inbox/inbox-store.js";
import { memoryBlobStore } from "../testing/blob-store-fake.js";
import { checkedLinks } from "./link-check.js";

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const openTeam = Effect.gen(function* () {
  const dean = yield* openAccount;
  const workspaceId = yield* openWorkspace(dean);
  const db = yield* Database;

  const [row] = yield* db
    .select({ slug: organization.slug })
    .from(organization)
    .where(eq(organization.id, workspaceId));

  const home = `${LINK_ORIGIN}/${row?.slug ?? workspaceId}`;
  const task = yield* createTask(dean, { name: "Invites", organizationId: workspaceId });

  return { sender: { userId: dean, workspaceId }, home, task };
});

const missedLinks = (checked: Result.Result<string, string>) =>
  Result.isFailure(checked) ? checked.failure : "";

it.layer(Layer.merge(getTestDB(), memoryBlobStore().layer))("a link an agent sends", (it) => {
  it.effect("to a task's page written under the agent that showed it opens under the task", () =>
    Effect.gen(function* () {
      const { sender, home, task } = yield* openTeam;
      const manager = yield* openManagerAgent(sender.userId, sender.workspaceId);

      const page = Option.getOrThrow(
        yield* writePage(
          sender.userId,
          taskPageOwner(task.id),
          { title: "Seats", html: "<h1>Seats</h1>" },
          { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
        ),
      );

      const checked = yield* checkedLinks(
        sender,
        `Read [@Seats](${home}/agent/${manager.id}/page/${page.id}).`,
      );

      expect(checked).toEqual(
        Result.succeed(`Read [@Seats](${home}/task/${task.id}/page/${page.id}).`),
      );

      const section = yield* checkedLinks(
        sender,
        `Read [@Seats](${home}/agent/${manager.id}/page/${page.id}#seats).`,
      );

      expect(section).toEqual(
        Result.succeed(`Read [@Seats](${home}/task/${task.id}/page/${page.id}#seats).`),
      );
    }),
  );

  it.effect("to a comment on a Manager's own page keeps its thread on that page", () =>
    Effect.gen(function* () {
      const { sender, home } = yield* openTeam;
      const manager = yield* openManagerAgent(sender.userId, sender.workspaceId);

      const page = Option.getOrThrow(
        yield* writePage(
          sender.userId,
          agentPageOwner(manager.id),
          { title: "Release plan", html: "<h1>Release plan</h1>" },
          { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
        ),
      );

      const started = yield* startPageCommentThread(
        { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: sender.userId },
        {
          clientKey: randomUUID(),
          page: { id: page.id, version: 1 },
          words: "Ship Friday?",
          attachments: [],
        },
      );

      const threadId =
        "answer" in started && "thread" in started.answer ? started.answer.thread.id : "";

      const link = `${home}/agent/${manager.id}/page/${page.id}?comment=${threadId}`;
      const sent = `See [@Comment](${link}).`;

      expect(yield* checkedLinks(sender, sent)).toEqual(Result.succeed(sent));

      const missing = `${home}/agent/${manager.id}/page/${page.id}?comment=${randomUUID()}`;

      expect(missedLinks(yield* checkedLinks(sender, `See [@Comment](${missing}).`))).toContain(
        `\`${missing}\``,
      );
    }),
  );

  it.effect("to a task by its key opens by its id", () =>
    Effect.gen(function* () {
      const { sender, home, task } = yield* openTeam;

      const checked = yield* checkedLinks(sender, `See ${home}/task/STAG-${task.number} today.`);

      expect(checked).toEqual(Result.succeed(`See ${home}/task/${task.id} today.`));
    }),
  );

  it.effect("to an agent written under another task opens under its own", () =>
    Effect.gen(function* () {
      const { sender, home, task } = yield* openTeam;

      const other = yield* createTask(sender.userId, {
        name: "Billing",
        organizationId: sender.workspaceId,
      });

      const agentId = yield* openTaskAgent(sender.userId, sender.workspaceId, task.id);

      const checked = yield* checkedLinks(
        sender,
        `Ask [@${home}/task/${other.id}/agent/${agentId}](${home}/task/${other.id}/agent/${agentId}).`,
      );

      expect(checked).toEqual(
        Result.succeed(
          `Ask [@${home}/task/${other.id}/agent/${agentId}](${home}/task/${task.id}/agent/${agentId}).`,
        ),
      );
    }),
  );

  it.effect("keeps a label that spells the old address", () =>
    Effect.gen(function* () {
      const { sender, home, task } = yield* openTeam;
      const written = `${home}/task/STAG-${task.number}`;

      const checked = yield* checkedLinks(sender, `See [${written}](${written}).`);

      expect(checked).toEqual(Result.succeed(`See [${written}](${home}/task/${task.id}).`));
    }),
  );

  it.effect("to no task the sender can open is refused, naming the link", () =>
    Effect.gen(function* () {
      const { sender, home } = yield* openTeam;
      const missing = `${home}/task/999999`;

      const checked = yield* checkedLinks(sender, `See [@Invites](${missing}).`);

      expect(Result.isFailure(checked) && checked.failure).toContain(`\`${missing}\``);
    }),
  );

  it.effect("to an Inbox thread opens only where the thread stands", () =>
    Effect.gen(function* () {
      const { sender, home, task } = yield* openTeam;
      const agentId = yield* openTaskAgent(sender.userId, sender.workspaceId, task.id);

      const posted = Result.getOrThrow(
        yield* postInboxThread(
          { userId: sender.userId, taskId: task.id, agentId },
          {
            key: "seat-limit",
            title: "Raise the seat limit",
            body: "Raise the seat limit to 50.",
            ask: { type: INBOX_ASK.DO, steps: [] },
            needsReply: false,
          },
        ),
      );

      const thread = `${home}/inbox/${posted.id}`;
      const opened = yield* checkedLinks(sender, `See [@Seats](${thread}).`);

      expect(opened).toEqual(Result.succeed(`See [@Seats](${thread}).`));

      const elsewhere = yield* openWorkspace(sender.userId);
      const away = yield* createTask(sender.userId, { name: "Billing", organizationId: elsewhere });
      const awayAgentId = yield* openTaskAgent(sender.userId, elsewhere, away.id);

      const postedAway = Result.getOrThrow(
        yield* postInboxThread(
          { userId: sender.userId, taskId: away.id, agentId: awayAgentId },
          {
            key: "invoice-terms",
            title: "Change the invoice terms",
            body: "Change the invoice terms to net 30.",
            ask: { type: INBOX_ASK.DO, steps: [] },
            needsReply: false,
          },
        ),
      );

      const missing = [
        `${home}/inbox/${postedAway.id}`,
        `${home}/inbox/${randomUUID()}`,
        `${home}/task/${task.id}/inbox/${randomUUID()}/message/${randomUUID()}`,
        `${home}/agent/${agentId}/inbox/${randomUUID()}`,
      ];

      for (const link of missing) {
        expect(missedLinks(yield* checkedLinks(sender, `See [@Seats](${link}).`))).toContain(
          `\`${link}\``,
        );
      }
    }),
  );

  it.effect("to a comment thread opens only where the thread stands", () =>
    Effect.gen(function* () {
      const { sender, home, task } = yield* openTeam;
      const manager = yield* openManagerAgent(sender.userId, sender.workspaceId);

      const page = Option.getOrThrow(
        yield* writePage(
          sender.userId,
          taskPageOwner(task.id),
          { title: "Seats", html: "<h1>Seats</h1>" },
          { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
        ),
      );

      const started = yield* startPageCommentThread(
        { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: sender.userId },
        {
          clientKey: randomUUID(),
          page: { id: page.id, version: 1 },
          words: "Why 50?",
          attachments: [],
        },
      );

      const threadId =
        "answer" in started && "thread" in started.answer ? started.answer.thread.id : "";

      const comment = `${home}/task/${task.id}/page/${page.id}?comment=${threadId}`;
      const opened = yield* checkedLinks(sender, `See [@Why 50](${comment}).`);

      expect(opened).toEqual(Result.succeed(`See [@Why 50](${comment}).`));

      const missing = [
        `${home}/task/${task.id}/page/${page.id}?comment=${randomUUID()}`,
        `${home}/task/${task.id}?comment=${randomUUID()}`,
      ];

      for (const link of missing) {
        expect(missedLinks(yield* checkedLinks(sender, `See [@Why 50](${link}).`))).toContain(
          `\`${link}\``,
        );
      }
    }),
  );
});
