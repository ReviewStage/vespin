import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it as effectIt } from "@effect/vitest";
import { AGY_EAGER_TOOL } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { user } from "@repo/database/schemas/auth";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { AGENT_TOOL, TOOL_GATEWAY } from "@repo/features/agent-tools";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { INBOX_TOOL } from "@repo/features/inbox-wire";
import { isRecord, isWireArray, type UnparsedWireValue, WireValueSchema } from "@repo/wire";
import { Effect, Option, Predicate, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { describe, expect, it } from "vitest";
import { MEMBER_MCP_TOOLS } from "../../member-mcp/tools.js";
import { listedTool, loadsFirst, offeredTools, offers, TOOL_CATALOG } from "./catalog.js";
import { type AgentStanding, standingOfAgent, TOOL_GATE, type ToolGate } from "./gates.js";
import { modelInputSchema } from "./model-input-schema.js";

const NOT_RE2 = /\(\?(?:[=!]|<[=!]|>)|\\[1-9]|\\k</u;

const NESTED_CLASS_OPENING = /^(?:\\.|[^\\[]|\[(?:\\.|[^\\\][])*\])*\[(?:\\.|[^\\\][])*\[/su;

const GATES: readonly ToolGate[] = Object.values(TOOL_GATE);

const OPEN: readonly ReadonlySet<ToolGate>[] = [
  new Set(GATES),
  new Set(),
  ...GATES.map((gate) => new Set([gate])),
  ...GATES.map((gate) => new Set(GATES.filter((each) => each !== gate))),
];

interface ListedTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: UnparsedWireValue;
}

const AGY_EAGER: readonly string[] = Object.values(AGY_EAGER_TOOL);

const AGY_TOOL_BUDGET_CHARS = 56_000;

const GATEWAY_NAME_CHARS = [TOOL_GATEWAY.SEARCH, TOOL_GATEWAY.CALL].reduce(
  (sum, name) => sum + `${TOOL_GATEWAY.SERVER}_${name}`.length + 1,
  0,
);

const readWire = Schema.decodeUnknownSync(WireValueSchema);

function listedToolsOf(open: ReadonlySet<ToolGate>): readonly ListedTool[] {
  return [...TOOL_CATALOG.values()].map((tool) => {
    const spec = tool.variant?.(open);
    const description = spec?.description ?? tool.description;
    const emitted = spec === undefined ? tool.inputSchema : modelInputSchema(spec.inputSchema);

    return { name: tool.name, description, inputSchema: readWire(emitted) };
  });
}

const STANDINGS: readonly (readonly ListedTool[])[] = OPEN.map(listedToolsOf);

function patternsOf(node: UnparsedWireValue): readonly string[] {
  if (isWireArray(node)) return node.flatMap(patternsOf);

  if (!isRecord(node)) return [];

  return Object.entries(node).flatMap(([key, value]) =>
    key === "pattern" && Predicate.isString(value) ? [value] : patternsOf(value),
  );
}

function sizeOf(listed: ListedTool): number {
  return JSON.stringify({
    name: listed.name,
    description: listed.description,
    inputSchema: listed.inputSchema,
  }).length;
}

describe("every workspace tool as Gemini's harness takes it", () => {
  it("holds no pattern RE2 refuses, and fits what agy declares upfront and lists within its budget", () => {
    const refused = STANDINGS.flat().flatMap((listed) =>
      patternsOf(listed.inputSchema)
        .filter((pattern) => NOT_RE2.test(pattern))
        .map((pattern) => `${listed.name}: ${pattern}`),
    );

    const spentChars = Math.max(
      ...STANDINGS.map(
        (tools) =>
          tools
            .filter((listed) => AGY_EAGER.includes(listed.name))
            .reduce((sum, listed) => sum + sizeOf(listed), 0) +
          tools.reduce((sum, listed) => sum + listed.name.length + 1, 0) +
          GATEWAY_NAME_CHARS,
      ),
    );

    assert.deepEqual(refused, []);
    assert.deepEqual(
      AGY_EAGER.filter((name) => !new Set<string>(TOOL_CATALOG.keys()).has(name)),
      [],
      "every tool agy declares upfront is one of ours",
    );
    assert.ok(
      spentChars <= AGY_TOOL_BUDGET_CHARS,
      `agy is handed ${spentChars} characters, past its budget of ${AGY_TOOL_BUDGET_CHARS}`,
    );
  });
});

describe("every tool pattern as a strict regex engine reads it", () => {
  it("escapes an opening bracket inside a character class", () => {
    const memberTools = MEMBER_MCP_TOOLS.map(({ name, inputSchema }) => ({
      name,
      inputSchema: readWire(inputSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" })),
    }));

    const refused = [...STANDINGS.flat(), ...memberTools].flatMap(({ name, inputSchema }) =>
      patternsOf(inputSchema)
        .filter((pattern) => NESTED_CLASS_OPENING.test(pattern))
        .map((pattern) => `${name}: ${pattern}`),
    );

    expect([...new Set(refused)]).toEqual([]);
  });
});

function standingWith(open: readonly ToolGate[]): AgentStanding {
  return {
    agent: Option.none(),
    open: new Set(open),
  };
}

function eagerToolsOf(standing: AgentStanding): readonly string[] {
  return offeredTools(standing)
    .filter((tool) => loadsFirst(tool, standing))
    .map((tool) => tool.name)
    .toSorted();
}

describe("loadsFirst", () => {
  it("loads only the core loop and memory search upfront for a Manager while keeping deferred tools available", () => {
    const manager = standingWith([
      TOOL_GATE.MANAGER,
      TOOL_GATE.REPOSITORY,
      TOOL_GATE.SANDBOX,
      TOOL_GATE.UNMANAGED,
      TOOL_GATE.SLACK,
    ]);

    const offered = new Set<string>(offeredTools(manager).map((tool) => tool.name));
    const eager = eagerToolsOf(manager);

    expect(eager).toEqual(
      [
        "chat_react",
        "chat_read_thread",
        "chat_send",
        "list_agents",
        "message_agent",
        "react_to_agent",
        "read_agent",
        "read_task",
        "search_memory",
        "start_agent",
        "update_task",
      ].toSorted(),
    );

    const deferredForManager = [
      "chat_edit",
      "chat_read_messages",
      "chat_search",
      "edit_description",
      "inbox_list_threads",
      "inbox_withdraw_ask",
      "look_at_picture",
      "read_page",
      "save_memory",
      "schedule_wakeup",
      "show_media",
      "show_page",
    ];

    for (const name of deferredForManager) {
      expect(offered.has(name)).toBe(true);
      expect(eager).not.toContain(name);
    }
  });

  it("loads a standalone coding agent's hot-path tools upfront while keeping deferred tools available", () => {
    const coder = standingWith([
      TOOL_GATE.TASK,
      TOOL_GATE.REPOSITORY,
      TOOL_GATE.SANDBOX,
      TOOL_GATE.UNMANAGED,
      TOOL_GATE.SLACK,
    ]);

    const eager = eagerToolsOf(coder);

    expect(eager).toEqual(
      ["edit_description", "inbox_post", "message_agent", "read_task", "update_task"].toSorted(),
    );

    const offered = new Set<string>(offeredTools(coder).map((tool) => tool.name));

    const deferredForCoder = [
      "inbox_list_threads",
      "inbox_withdraw_ask",
      "look_at_picture",
      "react_to_agent",
      "read_agent",
      "save_memory",
      "schedule_wakeup",
      "search_memory",
      "show_media",
    ];

    for (const name of deferredForCoder) {
      expect(offered.has(name)).toBe(true);
      expect(eager).not.toContain(name);
    }
  });
});

describe("offeredTools", () => {
  it("drops inbox_post for Managers while keeping it for unmanaged coding agents", () => {
    const manager = standingWith([TOOL_GATE.MANAGER, TOOL_GATE.UNMANAGED]);
    const unmanagedCoder = standingWith([TOOL_GATE.UNMANAGED]);
    const managedCoder = standingWith([]);

    expect(offers(manager, INBOX_TOOL.POST)).toBe(false);
    expect(offeredTools(manager).map((tool) => tool.name)).not.toContain(INBOX_TOOL.POST);

    expect(offers(unmanagedCoder, INBOX_TOOL.POST)).toBe(true);
    expect(offeredTools(unmanagedCoder).map((tool) => tool.name)).toContain(INBOX_TOOL.POST);
    expect(eagerToolsOf(unmanagedCoder)).toContain(INBOX_TOOL.POST);

    expect(offers(managedCoder, INBOX_TOOL.POST)).toBe(false);
    expect(offeredTools(managedCoder).map((tool) => tool.name)).not.toContain(INBOX_TOOL.POST);
  });

  it("offers the pull request tools to every coding agent and to no Manager, with a repository or without", () => {
    const tools = [AGENT_TOOL.OPEN_PULL_REQUEST, AGENT_TOOL.POST_PULL_REQUEST_EVIDENCE];

    for (const own of [[], [TOOL_GATE.REPOSITORY]]) {
      for (const name of tools) {
        expect(offers(standingWith(own), name)).toBe(true);
        expect(offers(standingWith([TOOL_GATE.MANAGER, ...own]), name)).toBe(false);
      }
    }
  });

  it("offers settings to a coding agent as the plan usage it reads, and to a Manager whole", () => {
    const settings = TOOL_CATALOG.get(AGENT_TOOL.SETTINGS) ?? assert.fail("settings is served");
    const coder = standingWith([]);
    const manager = standingWith([TOOL_GATE.MANAGER]);

    expect(offers(coder, AGENT_TOOL.SETTINGS)).toBe(true);
    expect(offers(manager, AGENT_TOOL.SETTINGS)).toBe(true);
    expect(offers(standingWith([TOOL_GATE.PRIVATE_MANAGER]), AGENT_TOOL.SETTINGS)).toBe(false);
    expect(listedTool(settings, coder).description).toMatch(/^Read the member's plan usage\./u);
    expect(listedTool(settings, manager).description).toMatch(/^Read and change the member's/u);
  });

  it("offers the cloud setup tools to an agent in a sandbox with no repository of its own", () => {
    const standing = standingWith([TOOL_GATE.SANDBOX, TOOL_GATE.SETUP_MANAGER]);

    for (const name of [
      AGENT_TOOL.READ_SANDBOX_SETUP,
      AGENT_TOOL.EDIT_SANDBOX_SETUP,
      AGENT_TOOL.EDIT_RUN_ACTION,
    ]) {
      expect(offers(standing, name)).toBe(true);
    }
  });

  it("keeps every tool that posts to a Slack place it picks or changes the workspace's settings from a private Manager's side", () => {
    const open = GATES.filter((gate) => gate !== TOOL_GATE.PRIVATE_MANAGER);
    const everywhere = standingWith([TOOL_GATE.PRIVATE_MANAGER, ...open]);

    const kept = [
      AGENT_TOOL.SEND_SLACK_MESSAGE,
      AGENT_TOOL.CREATE_MANAGER,
      AGENT_TOOL.SETTINGS,
      AGENT_TOOL.SKILLS,
      AGENT_TOOL.WORKSPACE_SETUP,
      AGENT_TOOL.EDIT_SANDBOX_SETUP,
      AGENT_TOOL.EDIT_RUN_ACTION,
      AGENT_TOOL.DRAFT_MCP_SERVER,
      AGENT_TOOL.SEND_FEEDBACK,
    ];

    expect(kept.filter((name) => !offers(standingWith(open), name))).toEqual([]);
    expect(kept.filter((name) => offers(everywhere, name))).toEqual([]);
    expect(offers(everywhere, AGENT_TOOL.READ_SLACK)).toBe(true);
    expect(offers(everywhere, AGENT_TOOL.REACT_SLACK)).toBe(true);
  });

  it("scopes send_slack_message's description to owner DMs for a Chief of Staff", () => {
    const tool = TOOL_CATALOG.get(AGENT_TOOL.SEND_SLACK_MESSAGE);

    if (tool === undefined) throw new Error("send_slack_message missing from catalog");

    const chief = standingWith([
      TOOL_GATE.MANAGER,
      TOOL_GATE.CHIEF_OF_STAFF,
      TOOL_GATE.SLACK,
      TOOL_GATE.UNMANAGED,
    ]);

    const manager = standingWith([TOOL_GATE.MANAGER, TOOL_GATE.SLACK, TOOL_GATE.UNMANAGED]);

    expect(listedTool(tool, chief).description).toContain("can only DM its owner in Slack");
    expect(listedTool(tool, manager).description).toContain("in a channel the bot is in");
  });
});

effectIt.layer(getTestDB(), { timeout: 30_000 })("standingOfAgent", (it) => {
  it.effect(
    "keeps UNMANAGED and SETUP_MANAGER closed when the database fails while checking standing",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const userId = `user-${randomUUID()}`;
        yield* db.insert(user).values({ id: userId, name: "User", email: `${userId}@gate.test` });
        const task = yield* startTask(userId, { name: "Gate standing" });

        const started = yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Gate standing\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
        });

        const agent = { ...Option.getOrThrow(started).agent, startedByAgentId: randomUUID() };
        const sql = yield* SqlClient.SqlClient;

        const standing = yield* Effect.acquireUseRelease(
          sql`set search_path = pg_temp`,
          () => standingOfAgent(Option.some(agent)),
          () => Effect.ignore(sql`reset search_path`),
        );

        expect(standing.open.has(TOOL_GATE.UNMANAGED)).toBe(false);
        expect(standing.open.has(TOOL_GATE.SETUP_MANAGER)).toBe(false);
      }),
  );
});
