import { NodeServices } from "@effect/platform-node";
import { expect, it } from "@effect/vitest";
import { AGENT_KIND, AGENT_STATUS } from "@repo/features/agent-wire";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { MANAGER_TEMPLATE_DRAFT } from "@repo/features/manager-templates";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { isRecord, type UnparsedWireValue } from "@repo/wire";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { Effect, Fiber, Layer, Stdio, Stream } from "effect";
import { CliConfig, Command } from "effect/cli";
import { TestClock, TestConsole } from "effect/testing";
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

const RAJ = { userId: "raj-account", name: "Raj Patel", email: "raj@example.test" };

const LIN = { userId: "lin-account", name: "Lin Wei", email: "lin@example.test" };

const PAYROLL_WORKSPACE_ID = "9e1c7b63-6a2f-4d9f-8b4a-1f4a9c3b8d22";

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

const LISTED = { ...MANAGER, owns: "You own billing\u001b[2J and \u009b31m invoices\nand plans" };

const PAYROLL = {
  ...MANAGER,
  id: "6c8a2d3f-4b5e-4f70-8bac-1d2e3f4a5b6c",
  title: "Payroll",
  personalName: "Grace",
  isPrivate: true,
};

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

const PAYROLL_PATH = `/api/agents/${PAYROLL.id}`;

const BILLING_PATH = `/api/agents/${MANAGER.id}`;

const REWIND_PATH = `${PAYROLL_PATH}/rewind`;

const PAYROLL_MEMBERS = {
  agentId: PAYROLL.id,
  members: [
    { userId: ADA.userId, owner: true },
    { userId: LIN.userId, owner: false },
  ],
  taskCount: 2,
};

function answerOf(path: string, workspaceId: string | null, body: UnparsedWireValue): Response {
  switch (path) {
    case PAYROLL_PATH:
      return Response.json({
        agent: {
          ...PAYROLL,
          automationId: null,
          workspaceId: PAYROLL_WORKSPACE_ID,
          repository: null,
        },
      });
    case BILLING_PATH:
      if (isRecord(body)) {
        return Response.json({ agent: { ...MANAGER, personalName: body.personalName || null } });
      }

      return Response.json({
        agent: {
          ...MANAGER,
          automationId: null,
          workspaceId: PAYROLL_WORKSPACE_ID,
          repository: null,
        },
      });
    case `${BILLING_PATH}/members`:
      return Response.json({
        agentId: MANAGER.id,
        members: [{ userId: ADA.userId, owner: true }],
        taskCount: 0,
      });
    case REWIND_PATH:
      return Response.json({ agent: PAYROLL });
    case `${PAYROLL_PATH}/pull-request`:
      return Response.json({ repository: null, pullRequest: null, branch: null });
    case `${PAYROLL_PATH}/private`:
    case `${PAYROLL_PATH}/members`:
    case `${PAYROLL_PATH}/members/${LIN.userId}`:
      return Response.json(PAYROLL_MEMBERS);
    case `${PAYROLL_PATH}/allowed-servers`:
      return Response.json({ allowedServers: ["linear", "notion-2"] });
    case `${PAYROLL_PATH}/environment`:
      return Response.json({ variables: [{ name: "BANK_TOKEN", updatedAt: 1, secret: true }] });
    case `${PAYROLL_PATH}/environment/BANK_TOKEN`:
      return Response.json({ variables: [] });
    case "/api/auth/oauth2/userinfo":
      return Response.json({ sub: LIN.userId, email: LIN.email });
    case "/api/workspaces":
      return Response.json({
        workspaces: [WORKSPACE, { ...WORKSPACE, id: PAYROLL_WORKSPACE_ID, name: "Ledger" }],
      });
    case "/api/workspaces/members":
      return Response.json({
        members: [
          { ...ADA, role: "owner" },
          { ...(workspaceId === PAYROLL_WORKSPACE_ID ? LIN : RAJ), role: "member" },
        ],
      });
    case "/api/account/preferences":
      return Response.json({
        preferences: {},
        agent: { model: "openai/gpt-5.5", effort: "medium" },
      });
    case "/api/agents":
      return Response.json({ agents: [LISTED, PAYROLL] });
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

const runVespin = (
  args: readonly string[],
  onTerminal = false,
  stdin = "",
  untilAnswered: (path: string) => Promise<void> = () => Promise.resolve(),
) =>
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
      const body = text === "" ? undefined : JSON.parse(text);
      sent.push({
        method: init.method ?? "GET",
        path: at.pathname,
        query: Object.fromEntries(at.searchParams),
        body,
      });

      await untilAnswered(at.pathname);

      return answerOf(at.pathname, at.searchParams.get("workspaceId"), body);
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
          Stdio.layerTest({
            stdin: Stream.make(new TextEncoder().encode(stdin)),
            stdoutIsTerminal: Effect.succeed(onTerminal),
          }),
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
    expect(JSON.parse(printed)).toEqual({ agents: [LISTED, PAYROLL], nextOffset: null });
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

    expect(printed).toContain("You own billing\\u001b[2J and \\u009b31m invoices\\u000aand plans");
    const lines = printed.split("\n");
    expect(lines).toHaveLength(2);

    for (const line of lines) expect(line).not.toMatch(/\p{Cc}/u);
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

it.effect("manager create --personal-name sends the Manager's personal name", () =>
  Effect.gen(function* () {
    const { sent } = yield* runVespin(["manager", "create", "Billing", "--personal-name", "Ada"]);

    expect(sent.at(-1)).toMatchObject({
      path: "/api/managers",
      body: { name: "Billing", personalName: "Ada" },
    });
  }),
);

it.effect.each([
  { personalName: "Ada", said: `Manager ${MANAGER.id} has the personal name Ada.` },
  { personalName: "", said: `Cleared the personal name of Manager ${MANAGER.id}.` },
])(
  "agent update --personal-name '$personalName' sets or clears a Manager's personal name",
  ({ personalName, said }) =>
    Effect.gen(function* () {
      const { sent, printed } = yield* runVespin(
        ["agent", "update", MANAGER.id, "--personal-name", personalName],
        true,
      );

      expect(sent.at(-1)).toMatchObject({
        method: "PATCH",
        path: BILLING_PATH,
        body: { personalName },
      });
      expect(printed).toContain(said);
    }),
);

it.effect("agent view shows a Manager's personal name", () =>
  Effect.gen(function* () {
    const { printed } = yield* runVespin(["agent", "view", PAYROLL.id], true);

    expect(printed).toMatch(/Personal name +Grace/u);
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

it.effect.each([
  { flags: ["--limited"], privateTo: [] },
  { flags: ["--private"], privateTo: [] },
  {
    flags: ["--limited", "--member", "raj@example.test", "--member", "Raj Patel"],
    privateTo: [RAJ.userId],
  },
  {
    flags: ["--limited", "--member", ADA.userId, "--member", RAJ.userId],
    privateTo: [ADA.userId, RAJ.userId],
  },
])("manager create $flags limits access to $privateTo", ({ flags, privateTo }) =>
  Effect.gen(function* () {
    const { sent } = yield* runVespin(["manager", "create", "Payroll", ...flags]);

    expect(sent.at(-1)).toMatchObject({ path: "/api/managers", body: { privateTo } });
  }),
);

it.effect("manager create without --limited leaves it open to everyone", () =>
  Effect.gen(function* () {
    const { sent } = yield* runVespin(["manager", "create", "Billing"]);

    expect(sent.at(-1)?.body).not.toHaveProperty("privateTo");
  }),
);

it.effect.each([
  { command: ["list"], shown: /Manager \(limited access\) +Payroll/u, open: /Manager +Billing/u },
  { command: ["list", "--kind", "manager"], shown: /Manager \(limited access\) +Payroll/u },
  { command: ["view", PAYROLL.id], shown: /Access +limited access/u },
])("agent $command says a Manager has limited access", ({ command, shown, open }) =>
  Effect.gen(function* () {
    const { printed } = yield* runVespin(["agent", ...command], true);
    expect(printed).toMatch(shown);

    if (open !== undefined) expect(printed).toMatch(open);
    const json = yield* runVespin(["agent", ...command]);
    expect(json.printed).toContain('"isPrivate": true');
  }),
);

const PAYROLL_PEOPLE = {
  agentId: PAYROLL.id,
  everyone: false,
  members: [
    { userId: ADA.userId, name: ADA.name, email: ADA.email, owner: true },
    { userId: LIN.userId, name: LIN.name, email: LIN.email, owner: false },
  ],
};

const ALLOWED = { agentId: PAYROLL.id, allowedServers: ["linear", "notion-2"] };

it.effect.each([
  {
    args: ["limit-access", PAYROLL.id, "--yes"],
    call: { method: "PUT", path: `${PAYROLL_PATH}/private`, body: undefined },
    json: PAYROLL_PEOPLE,
  },
  {
    args: ["make-private", PAYROLL.id, "--yes"],
    call: { method: "PUT", path: `${PAYROLL_PATH}/private`, body: undefined },
    json: PAYROLL_PEOPLE,
  },
  {
    args: ["members", PAYROLL.id],
    call: { method: "GET", path: `${PAYROLL_PATH}/members`, body: undefined },
    json: PAYROLL_PEOPLE,
  },
  {
    args: ["members", "add", PAYROLL.id, "lin wei"],
    call: { method: "POST", path: `${PAYROLL_PATH}/members`, body: { userId: LIN.userId } },
    json: PAYROLL_PEOPLE,
  },
  {
    args: ["members", "remove", PAYROLL.id, LIN.email, "--yes"],
    call: { method: "DELETE", path: `${PAYROLL_PATH}/members/${LIN.userId}`, body: undefined },
    json: PAYROLL_PEOPLE,
  },
  {
    args: ["servers", PAYROLL.id],
    call: { method: "GET", path: `${PAYROLL_PATH}/allowed-servers`, body: undefined },
    json: ALLOWED,
  },
  {
    args: ["servers", "set", PAYROLL.id, "linear, notion-2"],
    call: {
      method: "PUT",
      path: `${PAYROLL_PATH}/allowed-servers`,
      body: { allowedServers: ["linear", "notion-2"] },
    },
    json: ALLOWED,
  },
  {
    args: ["servers", "set", PAYROLL.id, ""],
    call: { method: "PUT", path: `${PAYROLL_PATH}/allowed-servers`, body: { allowedServers: [] } },
    json: ALLOWED,
  },
  {
    args: ["env", PAYROLL.id],
    call: { method: "GET", path: `${PAYROLL_PATH}/environment`, body: undefined },
    json: { agentId: PAYROLL.id, variables: [{ name: "BANK_TOKEN", updatedAt: 1 }] },
  },
  {
    args: ["env", "set", PAYROLL.id, "BANK_TOKEN"],
    stdin: "synthetic-value\n",
    call: {
      method: "POST",
      path: `${PAYROLL_PATH}/environment`,
      body: { secret: true, variables: [{ name: "BANK_TOKEN", value: "synthetic-value" }] },
    },
    json: { agentId: PAYROLL.id, variables: [{ name: "BANK_TOKEN", updatedAt: 1 }] },
  },
  {
    args: ["env", "delete", PAYROLL.id, "BANK_TOKEN", "--yes"],
    call: { method: "DELETE", path: `${PAYROLL_PATH}/environment/BANK_TOKEN`, body: undefined },
    json: { agentId: PAYROLL.id, variables: [] },
  },
])("manager $args asks the service and prints its answer", ({ args, stdin, call, json }) =>
  Effect.gen(function* () {
    const { sent, printed } = yield* runVespin(["manager", ...args], false, stdin);

    expect(sent.at(-1)).toMatchObject(call);
    expect(JSON.parse(printed)).toEqual(json);
  }),
);

it.effect.each([
  { args: ["create", "Payroll", "--member", RAJ.email] },
  { args: ["create", "Payroll", "--limited", "--member", "nobody@example.test"] },
  { args: ["limit-access", PAYROLL.id] },
  { args: ["members", "remove", PAYROLL.id, LIN.email] },
  { args: ["servers", "set", PAYROLL.id, "Not A Server"] },
])("manager $args is refused as misused", ({ args }) =>
  Effect.gen(function* () {
    const refused = yield* Effect.flip(runVespin(["manager", ...args]));

    expect(refused).toMatchObject({ exit: CLI_EXIT.USAGE });
  }),
);

it.effect("deleting a Manager with limited access says how many tasks open to everyone", () =>
  Effect.gen(function* () {
    const refused = yield* Effect.flip(runVespin(["agent", "delete", PAYROLL.id]));

    expect(refused).toMatchObject({
      message: expect.stringContaining("Its 2 tasks will be visible to everyone in the workspace."),
    });
  }),
);

it.effect("manager members lists everyone in the workspace on a Manager open to them", () =>
  Effect.gen(function* () {
    const shown = yield* runVespin(["manager", "members", MANAGER.id], true);
    expect(shown.printed).toMatch(/everyone +member +Everyone in Ledger/u);

    const json = yield* runVespin(["manager", "members", MANAGER.id]);
    expect(json.printed).toContain('"everyone": true');
  }),
);

it.effect("manager members remove refuses another member's removal of the owner unasked", () =>
  Effect.gen(function* () {
    const refused = yield* Effect.flip(
      runVespin(["manager", "members", "remove", PAYROLL.id, ADA.email]),
    );

    expect(refused).toMatchObject({
      exit: CLI_EXIT.REFUSED,
      message:
        "The Manager's owner can't be removed; they can hand it over in its Sharing settings.",
    });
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

it.effect("agent rewind waits past ten seconds for the service to finish", () =>
  Effect.gen(function* () {
    const asked = Promise.withResolvers<void>();
    const finished = Promise.withResolvers<void>();

    const running = yield* Effect.forkChild(
      runVespin(
        ["agent", "rewind", PAYROLL.id, "7d9b3e40-5c6f-4a81-9cbd-2e3f4a5b6c7d"],
        false,
        "",
        (path) => {
          if (path !== REWIND_PATH) return Promise.resolve();
          asked.resolve();

          return finished.promise;
        },
      ),
    );

    yield* Effect.promise(() => asked.promise);
    yield* TestClock.adjust("11 seconds");
    finished.resolve();
    const { printed } = yield* Fiber.join(running);

    expect(JSON.parse(printed)).toMatchObject({ id: PAYROLL.id });
  }),
);
