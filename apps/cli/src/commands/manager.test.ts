import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { AGENT_KIND, AGENT_STATUS } from "@repo/features/agent-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { MANAGER_TEMPLATE_DRAFT } from "@repo/features/manager-templates";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Layer, Stdio } from "effect";
import { CliConfig, Command } from "effect/cli";
import { TestConsole } from "effect/testing";
import { afterEach, vi } from "vitest";
import { GLOBAL_FLAGS } from "../flags.js";
import { COMMANDS } from "./index.js";

const ORIGIN = "https://vespin.example.test";

const WORKSPACE = {
  id: "8d0b6a52-5f1e-4c8e-9a39-0e3f8b2a7c11",
  name: "Acme",
  slug: "acme",
  role: "owner",
  github: null,
};

const ADA = { userId: "ada-account", name: "Ada Lovelace", email: "ada@example.test" };

const MANAGER = {
  id: "5b7f1c2e-3a4d-4e6f-8a9b-0c1d2e3f4a5b",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Billing",
  kind: AGENT_KIND.MANAGER,
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const LISTED = { ...MANAGER, owns: "You own billing\u001b[2J and \u009b31m invoices" };

const TASK = {
  workspaceId: WORKSPACE.id,
  createdAt: 1,
  updatedAt: 1,
  repository: "acme/app",
};

const UNDER_BILLING = {
  ...TASK,
  id: "1e2d3c4b-5a69-4788-9a0b-1c2d3e4f5a6b",
  name: "Prorate plan changes",
  manager: { agentId: MANAGER.id, name: "Billing", face: MANAGER_TEMPLATE_DRAFT.backend.face },
};

const UNDER_NONE = {
  ...TASK,
  id: "2f3e4d5c-6b7a-4899-8a1b-2c3d4e5f6a7b",
  name: "Billing page copy",
};

const ELSEWHERE = {
  ...TASK,
  id: "3a4f5e6d-7c8b-49aa-8b2c-3d4e5f6a7b8c",
  name: "Fix the login redirect",
};

interface Sent {
  readonly method: string;
  readonly path: string;
  readonly query: Record<string, string>;
  readonly body: unknown;
}

function answerOf(path: string): Response {
  switch (path) {
    case "/api/workspaces":
      return Response.json({ workspaces: [WORKSPACE] });
    case "/api/workspaces/members":
      return Response.json({ members: [{ ...ADA, role: "owner" }] });
    case "/api/account/preferences":
      return Response.json({
        preferences: {},
        agent: { model: "openai/gpt-5.5", effort: "medium" },
      });
    case "/api/agents":
      return Response.json({ agents: [LISTED] });
    case "/api/tasks":
      return Response.json({ tasks: [UNDER_BILLING, UNDER_NONE, ELSEWHERE] });
    case "/api/managers":
      return Response.json({ agent: MANAGER }, { status: 201 });
    default:
      return Response.json({ error: "not-found" }, { status: 404 });
  }
}

afterEach(() => {
  vi.unstubAllEnvs();
});

const runVespin = (args: readonly string[], onTerminal = false) =>
  Effect.gen(function* () {
    const config = yield* temporaryDirectoryScoped("vespin-cli-");
    vi.stubEnv("XDG_CONFIG_HOME", config);
    vi.stubEnv("VESPIN_URL", ORIGIN);
    vi.stubEnv("VESPIN_TOKEN", "token");
    vi.stubEnv("VESPIN_WORKSPACE", "");
    const sent: Sent[] = [];

    const service = fakeHttpClientLayer(async (url, init) => {
      const at = new URL(url);
      const text = init.body === undefined ? "" : await new Response(init.body).text();
      sent.push({
        method: init.method ?? "GET",
        path: at.pathname,
        query: Object.fromEntries(at.searchParams),
        body: text === "" ? undefined : JSON.parse(text),
      });

      return answerOf(at.pathname);
    });

    const vespin = Command.make("vespin").pipe(
      Command.withSubcommands(COMMANDS),
      Command.withGlobalFlags(GLOBAL_FLAGS),
    );

    yield* Command.runWith(vespin, { version: "0.0.0" })([...args, "-w", "acme"]).pipe(
      Effect.provide(
        Layer.mergeAll(
          service,
          CliConfig.layer({}),
          Stdio.layerTest(onTerminal ? { stdoutIsTerminal: Effect.succeed(true) } : {}),
        ),
      ),
    );

    const printed = (yield* TestConsole.logLines).join("\n");

    return { sent: sent.filter((each) => each.path !== "/api/workspaces"), printed };
  }).pipe(Effect.scoped, Effect.provide(Layer.mergeAll(NodeServices.layer, TestConsole.layer)));

it.effect("agent list narrows the workspace's agents by each filter it is given", () =>
  Effect.gen(function* () {
    const { sent, printed } = yield* runVespin([
      "agent",
      "list",
      "--kind",
      "manager",
      "--words",
      "billing",
      "-R",
      "acme/app",
      "--started-by",
      "ada@example.test",
      "--task-status",
      "in-progress",
      "--pr",
      "acme/app#42",
      "--archived",
    ]);

    expect(sent.at(-1)).toEqual({
      method: "GET",
      path: "/api/agents",
      query: {
        workspaceId: WORKSPACE.id,
        kind: "manager",
        words: "billing",
        repository: "acme/app",
        startedBy: ADA.userId,
        taskStatus: "in-progress",
        pullRequestRepository: "acme/app",
        pullRequestNumber: "42",
        archived: "include",
      },
      body: undefined,
    });
    expect(JSON.parse(printed)).toEqual({ agents: [LISTED], nextOffset: null });
  }),
);

it.effect(
  "manager list finds the workspace's Managers by words of their name or instructions",
  () =>
    Effect.gen(function* () {
      const { sent } = yield* runVespin(["manager", "list", "billing"]);

      expect(sent).toEqual([
        {
          method: "GET",
          path: "/api/agents",
          query: { workspaceId: WORKSPACE.id, kind: "manager", words: "billing" },
          body: undefined,
        },
      ]);
    }),
);

it.effect("manager list prints what each Manager owns with its control characters escaped", () =>
  Effect.gen(function* () {
    const { printed } = yield* runVespin(["manager", "list"], true);

    expect(printed).toContain("You own billing\\u001b[2J and \\u009b31m invoices");
    expect(printed).not.toMatch(/\p{Cc}/u);
  }),
);

it.effect(
  "manager create makes a cloud Manager on the member's default model from a template, the name named overriding the template's",
  () =>
    Effect.gen(function* () {
      const { sent, printed } = yield* runVespin([
        "manager",
        "create",
        "Billing",
        "--template",
        "backend",
      ]);

      const made = sent.at(-1);
      const draft = MANAGER_TEMPLATE_DRAFT.backend;

      expect(made).toMatchObject({
        method: "POST",
        path: "/api/managers",
        body: {
          workspaceId: WORKSPACE.id,
          name: "Billing",
          runsOn: { machine: "vercel" },
          model: "openai/gpt-5.5",
          effort: "medium",
          face: draft.face,
          instructions: draft.instructions,
        },
      });
      expect(JSON.parse(printed)).toEqual(MANAGER);
    }),
);

it.effect("manager create refuses a model named without its effort", () =>
  Effect.gen(function* () {
    const refused = yield* Effect.flip(
      runVespin(["manager", "create", "Billing", "--model", "openai/gpt-5.5"]),
    );

    expect(refused).toMatchObject({ exit: CLI_EXIT.USAGE });
  }),
);

const listedTasks = (args: readonly string[]) =>
  Effect.map(runVespin(["task", "list", ...args]), ({ printed }) =>
    JSON.parse(printed).map((task: { readonly name: string; readonly manager: unknown }) => [
      task.name,
      task.manager,
    ]),
  );

const BILLING = { agentId: MANAGER.id, name: "Billing" };

it.effect.each([
  { flags: ["--words", "billing"], found: [["Billing page copy", null]] },
  { flags: ["--manager", MANAGER.id], found: [["Prorate plan changes", BILLING]] },
  {
    flags: ["--manager", "none", "--words", "login, redirect"],
    found: [["Fix the login redirect", null]],
  },
])(
  "task list $flags narrows by words of a task's name or the Manager it is under, answering each task's Manager",
  ({ flags, found }) =>
    Effect.gen(function* () {
      expect(yield* listedTasks(flags)).toEqual(found);
    }),
);

it.effect.each([{ flags: ["--manager", "Billing"] }, { flags: ["--words", "  "] }])(
  "task list refuses $flags",
  ({ flags }) =>
    Effect.gen(function* () {
      const refused = yield* Effect.flip(runVespin(["task", "list", ...flags]));

      expect(refused).toMatchObject({ exit: CLI_EXIT.USAGE });
    }),
);
