import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { writePage } from "@repo/database/models/task-pages";
import { createTask } from "@repo/database/models/task-store";
import { organization, user } from "@repo/database/schemas/auth";
import { getTestDB, openManagerAgent, openWorkspace } from "@repo/database/testing";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { agentPageOwner, PAGE_SHOWER } from "@repo/features/page-wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { mentionedContext } from "./mentioned-context.js";
import { readMentioned } from "./mentioned-reads.js";

const DESCRIPTION = { body: "## Rollout\n\nStore first, then the desktop.", assumptions: [] };

const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const id = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id, name: "Test User", email: `${id}@app.test` });

  return id;
});

const slugOf = (organizationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ slug: organization.slug })
      .from(organization)
      .where(eq(organization.id, organizationId));

    return row?.slug ?? assert.fail("the workspace was not written");
  });

const numberedSection = (ownerId: string) =>
  Effect.gen(function* () {
    const workspace = yield* openWorkspace(ownerId);
    const created = yield* createTask(ownerId, { name: "Invites", organizationId: workspace });
    const slug = yield* slugOf(workspace);
    const words = `Follow [@Rollout](${LINK_ORIGIN}/${slug}/task/${created.number}#rollout).`;

    return { workspace, task: { ...created, description: DESCRIPTION }, words };
  });

const agentTask = (ownerId: string) =>
  Effect.gen(function* () {
    const workspace = yield* openWorkspace(ownerId);
    const created = yield* createTask(ownerId, { name: "Billing", organizationId: workspace });

    return { workspace, task: { ...created, description: DESCRIPTION } };
  });

it.layer(getTestDB())("a task a message names by its number", (it) => {
  it.effect("is handed nothing where the sender is no member of the workspace it names", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const stranger = yield* openAccount;
      yield* openWorkspace(stranger);
      const { workspace, task, words } = yield* numberedSection(dean);

      const reads = yield* readMentioned(stranger, words, {
        task,
        workspaceId: workspace,
        reach: undefined,
      });

      assert.equal(mentionedContext(words, task, reads), undefined);
    }),
  );

  it.effect(
    "is handed no id, as another task than the agent's, where the sender is no member of its workspace",
    () =>
      Effect.gen(function* () {
        const dean = yield* openAccount;
        const stranger = yield* openAccount;
        const { words } = yield* numberedSection(dean);
        const { workspace, task } = yield* agentTask(stranger);

        const reads = yield* readMentioned(stranger, words, {
          task,
          workspaceId: workspace,
          reach: undefined,
        });

        assert.equal(mentionedContext(words, task, reads), undefined);
      }),
  );
});

it.layer(getTestDB())("a page a message names", (it) => {
  it.effect("is handed to the agent where it stands on an agent rather than its task", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const { workspace, task } = yield* agentTask(dean);
      const manager = yield* openManagerAgent(dean, workspace);

      const page = Option.getOrThrow(
        yield* writePage(
          dean,
          agentPageOwner(manager.id),
          { title: "Seats", html: "<h1>Seats</h1>" },
          { kind: PAGE_SHOWER.AGENT, agentId: manager.id },
        ),
      );

      const slug = yield* slugOf(workspace);

      const link = linkOf(
        { kind: LINK_DESTINATION.PAGE, agentId: manager.id, pageId: page.id },
        slug,
      );

      const stale = linkOf(
        { kind: LINK_DESTINATION.PAGE, agentId: manager.id, pageId: "seats-draft" },
        slug,
      );

      const words = `Read [@Seats](${link}), not [@Draft](${stale}).`;

      const reads = yield* readMentioned(dean, words, {
        task,
        workspaceId: workspace,
        reach: undefined,
      });

      assert.match(mentionedContext(words, task, reads) ?? "", new RegExp(`pageId: "${page.id}"`));
    }),
  );
});
