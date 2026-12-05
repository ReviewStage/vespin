import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { pageFrameUrl } from "@repo/features/page-frame";
import type { PageVersion } from "@repo/features/page-wire";
import { TASK_CALL_FAILURE, type TasksPageParams } from "@repo/features/tasks-view";
import { Effect } from "effect";
import { pageResponse } from "./page-protocol";

const TASK_ID = "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const CHART: PageVersion = {
  id: "5d1c3f9a-7e2b-4c8d-9f10-2a3b4c5d6e7f",
  title: "Invite funnel",
  version: 2,
  at: 1_800_000_000_000,
  html: "<!doctype html><script>document.body.textContent = 'sent'</script>",
};

const AGENT_ID = "8e2f4a1b-3c5d-4e6f-9a0b-1c2d3e4f5a6b";

const readPage = (page: TasksPageParams) =>
  Effect.succeed(
    ("taskId" in page ? page.taskId === TASK_ID : page.agentId === AGENT_ID) &&
      page.pageId === CHART.id &&
      page.version === CHART.version
      ? { page: CHART }
      : { failure: TASK_CALL_FAILURE.UNANSWERED },
  );

function directivesOf(response: Response): ReadonlyMap<string, string> {
  const policy = response.headers.get("content-security-policy") ?? "";

  return new Map(
    policy.split(";").map((directive) => {
      const [name = "", ...sources] = directive.trim().split(/\s+/);

      return [name, sources.join(" ")];
    }),
  );
}

it.effect(
  "a page's address answers its HTML, with its own scripts and cdnjs allowed, and no network",
  () =>
    Effect.gen(function* () {
      const response = yield* pageResponse(
        pageFrameUrl({ taskId: TASK_ID, pageId: CHART.id, version: 2 }),
        readPage,
      );

      const policy = directivesOf(response);

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.ok(
        (yield* Effect.promise(() => response.text())).endsWith(
          CHART.html.slice("<!doctype html>".length),
        ),
      );
      assert.equal(policy.get("default-src"), "'none'");
      assert.equal(policy.get("connect-src"), "'none'");
      assert.equal(policy.get("form-action"), "'none'");
      assert.equal(policy.get("sandbox"), "allow-scripts");
      assert.match(
        policy.get("script-src") ?? "",
        /'unsafe-inline'.*https:\/\/cdnjs\.cloudflare\.com/,
      );
      assert.ok(!policy.get("img-src")?.includes("https:"));
    }),
);

it.effect("a page shown on no task is read on the agent its address names, never on a task", () =>
  Effect.gen(function* () {
    const onAgent = yield* pageResponse(
      pageFrameUrl({ agentId: AGENT_ID, pageId: CHART.id, version: 2 }),
      readPage,
    );

    const onTask = yield* pageResponse(
      pageFrameUrl({ taskId: AGENT_ID, pageId: CHART.id, version: 2 }),
      readPage,
    );

    assert.deepEqual([onAgent.status, onTask.status], [200, 404]);
  }),
);
