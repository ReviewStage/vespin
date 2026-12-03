import assert from "node:assert/strict";
import { AGY_EAGER_TOOL, AGY_INTEGRATION_NAME_CHARS } from "@repo/agent-runner/protocol";
import { isRecord, type UnparsedWireValue, WireValueSchema } from "@repo/wire";
import { emitJsonSchema } from "@repo/wire/effect";
import { Predicate, Schema } from "effect";
import { describe, it } from "vitest";
import type { ExperimentsOn } from "../workspace-experiment-on.js";
import { TOOL_CATALOG } from "./catalog.js";
import { TOOL_GATE, type ToolGate } from "./gates.js";

/**
 * Every workspace tool as a Gemini agent's harness (agy) takes it, in every
 * listed a variant gives it. agy checks each listed tool's input schema
 * against JSON Schema's metaschema with Go's RE2, which has no lookaround,
 * back-reference, or atomic group, and refuses every tool of the turn over
 * one pattern that uses one. agy spends one budget on the name of every tool
 * it lists and on each tool it declares upfront, and deletes upfront tools
 * past it whole (`AGY_TOOL_BUDGET_CHARS`), so the tools it declares upfront
 * (`AGY_EAGER_TOOL`), our own tools' names, and the integrations' allowance
 * (`AGY_INTEGRATION_NAME_CHARS`) must fit it together, measured as the
 * characters of each upfront tool's name, description, and schema.
 */

/** Pattern syntax RE2 refuses: lookaround, back-references, and atomic groups. */
const NOT_RE2 = /\(\?(?:[=!]|<[=!]|>)|\\[1-9]|\\k</u;

const GATES: readonly ToolGate[] = Object.values(TOOL_GATE);

const EXPERIMENTS: readonly ExperimentsOn[] = [false, true].flatMap((replyButtonsOn) =>
  [false, true].flatMap((computerUseOn) =>
    [false, true].map((inboxOn) => ({
      replyButtonsOn,
      computerUseOn,
      inboxOn,
      customMcpServersOn: inboxOn,
    })),
  ),
);

/** The gates a standing may hold open: all, none, each alone, and all but each. */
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

/** The budget agy 1.5.21 was seen spending on every tool name it lists and each tool it declares upfront: 55,724 characters of upfront tools alone were declared whole. */
const AGY_TOOL_BUDGET_CHARS = 56_000;

const readWire = Schema.decodeUnknownSync(WireValueSchema);

/** Every tool as a standing of the experiments and gates given lists it. */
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

/** Every standing's tools: each experiment set by each set of open gates. */
const STANDINGS: readonly (readonly ListedTool[])[] = EXPERIMENTS.flatMap((experiments) =>
  OPEN.map((open) => listedToolsOf(experiments, open)),
);

/** Every `pattern` a schema holds, at any depth. */
function patternsOf(node: UnparsedWireValue): readonly string[] {
  if (Array.isArray(node)) return node.flatMap(patternsOf);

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

    // Note that each standing spends its upfront tools whole, its own tools' names, and the integrations' allowance.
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
