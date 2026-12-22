import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { listPages } from "@repo/database/models/task-pages";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { PAGE_SHOWER, type PageShower, taskPageOwner } from "@repo/features/page-wire";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { Effect, Option } from "effect";
import { describe, expect } from "vitest";
import { ACTION_RESULT_STATUS } from "../core.js";
import {
  type PageToolBinding,
  runShowPage,
  SHOW_PAGE_REFUSAL,
  showPageToolOf,
} from "./page-tool.js";

const CHECKOUT = "/vercel/sandbox/repository";

const FUNNEL = "<!doctype html><h1>Invite funnel</h1><script>document.title = 'é'</script>";

const openAgent = (userId: string, place: { taskId: string }) =>
  Effect.map(
    createAgent(userId, {
      taskId: place.taskId,
      descriptionSnapshot: null,
      prompt: null,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    }),
    (started) => Option.getOrThrow(started).agent.id,
  );

const openTask = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
  const task = yield* startTask(userId, { name: "Teammate invitations" });
  const agentId = yield* openAgent(userId, { taskId: task.id });

  return {
    userId,
    taskId: task.id,
    home: taskPageOwner(task.id),
    workspaceId: task.workspaceId,
    agent: { kind: PAGE_SHOWER.AGENT, agentId } satisfies PageShower,
  };
});

function sandboxWith(files: Readonly<Record<string, string>>) {
  const reads: string[] = [];

  const sandbox: NonNullable<PageToolBinding["sandbox"]> = () =>
    Promise.resolve({
      checkout: CHECKOUT,
      readFile: ({ path }: { path: string }) => {
        reads.push(path);
        const text = files[path];

        if (text === undefined) return Promise.resolve(null);

        return Promise.resolve(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(text));
              controller.close();
            },
          }),
        );
      },
    });

  return { sandbox, reads };
}

const show = (binding: PageToolBinding, input: WireBoundaryInput, shownBy: PageShower) =>
  runShowPage(binding, unparsedWire(input), shownBy);

const refused = (reason: string) => ({ status: ACTION_RESULT_STATUS.REJECTED, reason });

it.layer(getTestDB())("show_page", (it) => {
  it.effect("a secret file in the sandbox is never read into a page", () =>
    Effect.gen(function* () {
      const task = yield* openTask;
      const { sandbox, reads } = sandboxWith({ [`${CHECKOUT}/.env`]: "TOKEN=secret" });
      const agent = { ...task, sandbox };

      assert.deepEqual(
        yield* show(agent, { title: "Funnel", path: ".env" }, task.agent),
        refused(SHOW_PAGE_REFUSAL.SECRET),
      );
      assert.deepEqual(
        yield* show(agent, { title: "Funnel", path: "nested/../.env/." }, task.agent),
        refused(SHOW_PAGE_REFUSAL.SECRET),
      );
      assert.ok(!reads.includes(`${CHECKOUT}/.env`), "a secret file is never read");
      assert.deepEqual(yield* listPages(task.userId, taskPageOwner(task.taskId)), []);
    }),
  );

  it.effect("a file whose read fails is refused and saves no page", () =>
    Effect.gen(function* () {
      const task = yield* openTask;

      const sandbox: NonNullable<PageToolBinding["sandbox"]> = () =>
        Promise.resolve({
          checkout: CHECKOUT,
          readFile: () => Promise.reject(new Error("read cut short")),
        });

      expect(
        yield* show({ ...task, sandbox }, { title: "Funnel", path: "funnel.html" }, task.agent),
      ).toEqual(refused(SHOW_PAGE_REFUSAL.UNAVAILABLE));
      expect(yield* listPages(task.userId, taskPageOwner(task.taskId))).toEqual([]);
    }),
  );

  it.effect("a plan another account owns takes no page", () =>
    Effect.gen(function* () {
      const task = yield* openTask;
      const other = yield* openTask;

      assert.deepEqual(
        yield* show(
          {
            userId: other.userId,
            home: taskPageOwner(task.taskId),
            sandbox: sandboxWith({ [`${CHECKOUT}/funnel.html`]: FUNNEL }).sandbox,
          },
          { title: "Funnel", path: "funnel.html" },
          other.agent,
        ),
        refused(SHOW_PAGE_REFUSAL.NO_TASK),
      );
      assert.deepEqual(yield* listPages(task.userId, taskPageOwner(task.taskId)), []);
    }),
  );
});

describe("showPageToolOf", () => {
  it("guides agents to lead with the takeaway and rely on host semantic defaults", () => {
    const coder = showPageToolOf(false).description;
    const manager = showPageToolOf(true).description;

    for (const description of [coder, manager]) {
      expect(description).toContain("Lead with the verdict or takeaway");
      expect(description).toContain("<details>");
      expect(description).toContain("@layer");
      expect(description).toContain('class="page-wide"');
      expect(description).toContain("100vw");
      expect(description).toContain("margin-left: 50%");
      expect(description).toContain("translateX(-50%)");
      expect(description).toContain("`--app-radius`, `--app-reading-width`. ");
      expect(description).not.toContain("--app-scrollbar");
    }

    expect(manager).toContain("it posts no message of its own");
    expect(manager).toContain("`chat_send`");
    expect(manager).toContain("`message_agent`");
    expect(manager).not.toContain("task-owned pages");
    expect(manager).not.toContain("stands as a card");
  });
});
