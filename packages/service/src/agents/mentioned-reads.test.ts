import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readVisibleAgent } from "@repo/database/models/agent-store";
import { writePage } from "@repo/database/models/task-pages";
import { organization } from "@repo/database/schemas/auth";
import { messages } from "@repo/database/schemas/storage";
import {
  createTask,
  getTestDB,
  openAccount,
  openAgentOnOwnTask,
  openManagerAgent,
  openPrivateManager,
  openWorkspace,
  takeChatLine,
} from "@repo/database/testing";
import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { LINK_ORIGIN } from "@repo/features/link-home";
import { agentPageOwner, PAGE_SHOWER } from "@repo/features/page-wire";
import { MESSAGE_AUTHOR, MESSAGE_ROLE } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";
import { agentViewer } from "./answer-reach.js";
import { mentionedContext } from "./mentioned-context.js";
import { readMentioned } from "./mentioned-reads.js";

const DESCRIPTION = { body: "## Rollout\n\nStore first, then the desktop.", assumptions: [] };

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
        senderWords: words,
        task,
        workspaceId: workspace,
        viewer: undefined,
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
          senderWords: words,
          task,
          workspaceId: workspace,
          viewer: undefined,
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
        senderWords: words,
        task,
        workspaceId: workspace,
        viewer: undefined,
      });

      assert.match(mentionedContext(words, task, reads) ?? "", new RegExp(`pageId: "${page.id}"`));
    }),
  );
});

it.layer(getTestDB())("a message a message links", (it) => {
  it.effect("is handed with its words only to an agent that may read it", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const workspace = yield* openWorkspace(dean);
      const secret = yield* openPrivateManager(dean, workspace);
      const shared = yield* openManagerAgent(dean, workspace);
      yield* takeChatLine(secret, { member: dean, chatId: "a1a1a1a1", turnId: null });

      const words = `See ${linkOf(
        { kind: LINK_DESTINATION.MESSAGE, agentId: secret.id, messageId: "a1a1a1a1" },
        "acme",
      )}`;

      const handedTo = (receiver: typeof shared) =>
        Effect.map(
          readMentioned(dean, words, {
            senderWords: words,
            task: undefined,
            workspaceId: workspace,
            viewer: agentViewer(receiver),
          }),
          (reads) => mentionedContext(words, undefined, reads) ?? "",
        );

      assert.match(
        yield* handedTo(secret),
        /from Ada Lovelace in .+'s chat, sent .+Z:\n\n> Look over/u,
      );
      assert.match(yield* handedTo(shared), /The message `a1a1a1a1`: not one you can read\.$/u);
    }),
  );

  it.effect("is handed whole, however many the message links and however long each runs", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const workspace = yield* openWorkspace(dean);
      const manager = yield* openManagerAgent(dean, workspace);

      const said = Array.from({ length: 8 }, (_, at) => ({
        chatId: `a1a1a1a${at}`,
        words: `${"x".repeat(6_000)} end of ${at}`,
      }));

      for (const line of said) {
        yield* takeChatLine(manager, { member: dean, turnId: null, ...line });
      }

      const words = said
        .map(({ chatId }) =>
          linkOf(
            { kind: LINK_DESTINATION.MESSAGE, agentId: manager.id, messageId: chatId },
            "acme",
          ),
        )
        .join("\n");

      const reads = yield* readMentioned(dean, words, {
        senderWords: words,
        task: undefined,
        workspaceId: workspace,
        viewer: agentViewer(manager),
      });

      const handed = mentionedContext(words, undefined, reads) ?? "";

      assert.deepEqual(
        said.filter((line) => !handed.includes(`> ${line.words}`)),
        [],
      );
      assert.doesNotMatch(handed, /cut short|left out/u);
    }),
  );

  it.effect("is handed whole from a coding agent's transcript", () =>
    Effect.gen(function* () {
      const dean = yield* openAccount;
      const workspace = yield* openWorkspace(dean);
      const manager = yield* openManagerAgent(dean, workspace);
      const coderId = yield* openAgentOnOwnTask(dean, workspace);
      const coder = Option.getOrThrow(yield* readVisibleAgent(dean, coderId));
      const messageId = randomUUID();
      const said = `${"x".repeat(6_000)} end of the reply`;

      yield* Database.use((db) =>
        db.insert(messages).values({
          id: messageId,
          userId: dean,
          conversationId: coder.conversationId,
          seq: 1,
          clientId: randomUUID(),
          role: MESSAGE_ROLE.ASSISTANT,
          parts: [{ type: "text", text: said }],
          metadata: { author: MESSAGE_AUTHOR.MODEL },
          placedAt: new Date("2026-12-20T10:00:00Z"),
          finishedAt: new Date("2026-12-20T10:00:00Z"),
        }),
      );

      const words = linkOf({ kind: LINK_DESTINATION.MESSAGE, agentId: coderId, messageId }, "acme");

      const reads = yield* readMentioned(dean, words, {
        senderWords: words,
        task: undefined,
        workspaceId: workspace,
        viewer: agentViewer(manager),
      });

      assert.ok((mentionedContext(words, undefined, reads) ?? "").includes(`> ${said}`));
    }),
  );
});
