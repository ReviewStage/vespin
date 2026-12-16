import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writePage } from "@repo/database/models/task-pages";
import { createTask } from "@repo/database/models/task-store";
import { organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openManagerAgent, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Effect, Option, Result } from "effect";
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

it.layer(getTestDB())("a link an agent sends", (it) => {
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
});
