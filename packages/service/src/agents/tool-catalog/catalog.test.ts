import assert from "node:assert/strict";
import { AGY_EAGER_TOOL, AGY_INTEGRATION_NAME_CHARS } from "@repo/agent-runner/protocol";
import { INBOX_TOOL } from "@repo/features/inbox-wire";
import { isRecord, isWireArray, type UnparsedWireValue, WireValueSchema } from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import { Option, Predicate, Schema } from "effect";
import { describe, expect, it } from "vitest";
import type { ExperimentsOn } from "../workspace-experiment-on.js";
import { loadsFirst, offeredTools, offers, TOOL_CATALOG } from "./catalog.js";
import { type AgentStanding, TOOL_GATE, type ToolGate } from "./gates.js";

const NOT_RE2 = /\(\?(?:[=!]|<[=!]|>)|\\[1-9]|\\k</u;

const GATES: readonly ToolGate[] = Object.values(TOOL_GATE);

const EXPERIMENTS: readonly ExperimentsOn[] = [false, true].flatMap((replyButtonsOn) =>
  [false, true].map((inboxOn) => ({
    replyButtonsOn,
    inboxOn,
  })),
);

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

const readWire = Schema.decodeUnknownSync(WireValueSchema);

function listedToolsOf(
  experiments: ExperimentsOn,
  open: ReadonlySet<ToolGate>,
): readonly ListedTool[] {
  return [...TOOL_CATALOG.values()].map((tool) => {
    const spec = tool.variant?.(experiments, open);
    const description = spec?.description ?? tool.description;
    const emitted = spec === undefined ? tool.inputSchema : emitJsonSchema(spec.inputSchema);

    return { name: tool.name, description, inputSchema: readWire(emitted) };
  });
}

const STANDINGS: readonly (readonly ListedTool[])[] = EXPERIMENTS.flatMap((experiments) =>
  OPEN.map((open) => listedToolsOf(experiments, open)),
);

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
          AGY_INTEGRATION_NAME_CHARS,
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

function standingWith(open: readonly ToolGate[]): AgentStanding {
  return {
    agent: Option.none(),
    open: new Set(open),
    experiments: {
      replyButtonsOn: open.includes(TOOL_GATE.REPLY_BUTTONS),
      inboxOn: open.includes(TOOL_GATE.INBOX),
    },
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
      TOOL_GATE.INBOX,
      TOOL_GATE.UNMANAGED,
      TOOL_GATE.SLACK,
      TOOL_GATE.REPLY_BUTTONS,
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
      "open_pull_request",
      "post_pull_request_evidence",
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

  it("keeps standalone coding agent Turn-1 eager tools unchanged", () => {
    const coder = standingWith([
      TOOL_GATE.TASK,
      TOOL_GATE.REPOSITORY,
      TOOL_GATE.SANDBOX,
      TOOL_GATE.INBOX,
      TOOL_GATE.UNMANAGED,
      TOOL_GATE.SLACK,
      TOOL_GATE.REPLY_BUTTONS,
    ]);

    expect(eagerToolsOf(coder)).toEqual(
      [
        "add_suggestion",
        "edit_description",
        "inbox_list_threads",
        "inbox_post",
        "inbox_withdraw_ask",
        "list_agents",
        "look_at_picture",
        "message_agent",
        "open_pull_request",
        "post_pull_request_evidence",
        "react_to_agent",
        "read_page",
        "read_task",
        "save_memory",
        "schedule_wakeup",
        "search_memory",
        "show_media",
        "show_page",
        "start_agent",
        "update_task",
      ].toSorted(),
    );
  });
});

describe("offeredTools", () => {
  it("drops inbox_post for Managers while keeping it for unmanaged coding agents", () => {
    const manager = standingWith([TOOL_GATE.MANAGER, TOOL_GATE.INBOX, TOOL_GATE.UNMANAGED]);
    const unmanagedCoder = standingWith([TOOL_GATE.INBOX, TOOL_GATE.UNMANAGED]);
    const managedCoder = standingWith([TOOL_GATE.INBOX]);

    expect(offers(manager, INBOX_TOOL.POST)).toBe(false);
    expect(offeredTools(manager).map((tool) => tool.name)).not.toContain(INBOX_TOOL.POST);

    expect(offers(unmanagedCoder, INBOX_TOOL.POST)).toBe(true);
    expect(offeredTools(unmanagedCoder).map((tool) => tool.name)).toContain(INBOX_TOOL.POST);
    expect(eagerToolsOf(unmanagedCoder)).toContain(INBOX_TOOL.POST);

    expect(offers(managedCoder, INBOX_TOOL.POST)).toBe(false);
    expect(offeredTools(managedCoder).map((tool) => tool.name)).not.toContain(INBOX_TOOL.POST);
  });
});
