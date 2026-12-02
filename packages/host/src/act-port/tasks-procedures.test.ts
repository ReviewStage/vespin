import assert from "node:assert/strict";
import { afterEach, it } from "@effect/vitest";
import { ORPCError } from "@orpc/client";
import { TASK_CALL_FAILURE, type TasksGitHubPageAnswer } from "@repo/features/tasks-view";
import { Effect } from "effect";
import {
  ACT_ERROR,
  type ActPortClient,
  type PortActKind,
  type PortActPayload,
  type PortActResult,
  TASKS_ACT_KIND,
} from "../contract/index.js";
import { highlightSnippet } from "../task-code.js";
import type { ActSender } from "./base.js";
import { tasksProcedures } from "./tasks-procedures.js";
import { type TestActPort, testActPort } from "./testing.js";

const SENDER = Symbol("window");

const PANEL: ActSender = { sender: SENDER, panel: true };

const SERVICE = "https://app.test";
const CONNECT_PAGE = `${SERVICE}/connect-github.html?intent=intent-1`;

const REFUSAL = {
  [TASKS_ACT_KIND.GITHUB_OPEN]: "Could not open GitHub on this system.",
  [TASKS_ACT_KIND.WEB_OPEN]: "Could not open that link on this system.",
  [TASKS_ACT_KIND.GITHUB_CONNECT]: "Could not open GitHub's connection page on this system.",
  [TASKS_ACT_KIND.ADMIN_OPEN]: "Could not open the admin dashboard on this system.",
  [TASKS_ACT_KIND.TASKS_COLOR_CODE]: "Could not color that code on this system.",
} as const;

type TasksKind = keyof typeof REFUSAL;

type AnyPayload = PortActPayload<PortActKind>;

const ACTS: readonly { kind: TasksKind; payload: AnyPayload }[] = [
  { kind: TASKS_ACT_KIND.GITHUB_OPEN, payload: { url: "https://github.com/acme/relay" } },
  { kind: TASKS_ACT_KIND.WEB_OPEN, payload: { url: "https://example.com/docs" } },
  { kind: TASKS_ACT_KIND.GITHUB_CONNECT, payload: undefined },
  { kind: TASKS_ACT_KIND.ADMIN_OPEN, payload: undefined },
  { kind: TASKS_ACT_KIND.TASKS_COLOR_CODE, payload: { language: "ts", code: "const a = 1;" } },
];

const ports: TestActPort<unknown>[] = [];

afterEach(() => {
  for (const port of ports.splice(0)) port.close();
});

type Script = { connectPage: string | undefined };

function windowPort(
  actor: ActSender,
  options: { trusted?: boolean; serviceBaseUrl?: string } = {},
) {
  const asked: string[] = [];
  const browsed: string[] = [];
  const script: Script = { connectPage: CONNECT_PAGE };

  const ask = <A>(line: string, answer: () => A) =>
    Effect.sync(() => {
      asked.push(line);

      return answer();
    });

  const port = testActPort(
    tasksProcedures({
      acts: {
        GITHUB_CONNECT: () =>
          ask(
            "github-connect",
            (): TasksGitHubPageAnswer =>
              script.connectPage === undefined
                ? { failure: TASK_CALL_FAILURE.UNANSWERED }
                : { url: script.connectPage },
          ),
      },
      colorCode: highlightSnippet,
      openExternal: (url) => {
        browsed.push(url);

        return Promise.resolve();
      },
      serviceBaseUrl: options.serviceBaseUrl ?? SERVICE,
    }),
  );

  ports.push(port);
  const client = port.as(actor, options);

  return { client, asked, browsed, script };
}

type PortCall = (payload: PortActPayload<PortActKind>) => Promise<PortActResult<PortActKind>>;

async function settled(client: ActPortClient, kind: TasksKind, payload: AnyPayload) {
  // SAFETY: each test pairs a kind with the payload its own procedure takes, or one it refuses on purpose.
  const call = client[kind] as PortCall;

  try {
    return { answer: await call(payload) };
  } catch (error) {
    assert.ok(error instanceof ORPCError);
    assert.equal(error.code, ACT_ERROR.REFUSED);

    return { refused: error.message };
  }
}

it("a frame this build does not trust is refused every hand-written task act, even as a panel, and the host is not asked", async () => {
  const { client, asked, browsed } = windowPort(PANEL, { trusted: false });

  for (const act of ACTS) {
    assert.deepEqual(await settled(client, act.kind, act.payload), {
      refused: REFUSAL[act.kind],
    });
  }

  assert.deepEqual(asked, []);
  assert.deepEqual(browsed, []);
});

it("a web link opens an http, https, or mail address outside the window, and no other scheme nor an address past the cap", async () => {
  const { client, browsed } = windowPort(PANEL);

  const refused = [
    "javascript:alert(1)",
    "file:///etc/passwd",
    "luke://plan/7",
    "//example.com/docs",
    "https://",
    `https://example.com/docs?q=${"a".repeat(2_048)}`,
  ];

  const open = (url: string) => settled(client, TASKS_ACT_KIND.WEB_OPEN, { url });

  assert.deepEqual(await open("https://example.com/docs"), { answer: undefined });
  assert.deepEqual(await open("http://localhost:3000/"), { answer: undefined });
  assert.deepEqual(await open("mailto:dean@example.com"), { answer: undefined });

  for (const url of refused) {
    assert.deepEqual(await open(url), { refused: REFUSAL[TASKS_ACT_KIND.WEB_OPEN] });
  }

  assert.deepEqual(browsed, [
    "https://example.com/docs",
    "http://localhost:3000/",
    "mailto:dean@example.com",
  ]);
});
