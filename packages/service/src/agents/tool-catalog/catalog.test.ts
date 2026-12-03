import assert from "node:assert/strict";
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
 * one pattern that uses one. agy declares the tools marked to load always
 * eagerly, within a budget of about 20,000 tokens, past which it drops tools
 * outright (google-antigravity/antigravity-cli#1530). The budget here is the
 * eager set's size agy 1.5.21 was seen declaring whole, measured as the
 * characters of each tool's name, description, and schema.
 */

/** The eager set's characters agy 1.5.21 was seen declaring whole: every always-loaded tool, at 55,724. */
const EAGER_BUDGET_CHARS = 56_000;

/** Pattern syntax RE2 refuses: lookaround, back-references, and atomic groups. */
const NOT_RE2 = /\(\?(?:[=!]|<[=!]|>)|\\[1-9]|\\k</u;

const GATES: readonly ToolGate[] = Object.values(TOOL_GATE);

const EXPERIMENTS: readonly ExperimentsOn[] = [false, true].flatMap((replyButtonsOn) =>
  [false, true].flatMap((computerUseOn) =>
    [false, true].map((inboxOn) => ({ replyButtonsOn, computerUseOn, inboxOn })),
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
  readonly alwaysLoad: boolean;
}

const readWire = Schema.decodeUnknownSync(WireValueSchema);

/** Every tool as a standing of the experiments and gates given lists it. */
function listedToolsOf(
  experiments: ExperimentsOn,
  open: ReadonlySet<ToolGate>,
): readonly ListedTool[] {
  return [...TOOL_CATALOG.values()].map((tool) => {
    const alwaysLoad = tool.alwaysLoad === true;
    const spec = tool.variant?.(experiments, open);
    const description = spec?.description ?? tool.description;
    const emitted = spec === undefined ? tool.inputSchema : emitJsonSchema(spec.inputSchema);

    return { name: tool.name, description, inputSchema: readWire(emitted), alwaysLoad };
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
  it("holds no pattern RE2 refuses, and loads its always-loaded tools within agy's eager budget", () => {
    const refused = STANDINGS.flat().flatMap((listed) =>
      patternsOf(listed.inputSchema)
        .filter((pattern) => NOT_RE2.test(pattern))
        .map((pattern) => `${listed.name}: ${pattern}`),
    );

    // Note that every always-loaded tool counts in each standing, gated or not, so the size is never under what one lists.
    const eagerChars = Math.max(
      ...STANDINGS.map((tools) =>
        tools
          .filter((listed) => listed.alwaysLoad)
          .reduce((sum, listed) => sum + sizeOf(listed), 0),
      ),
    );

    assert.deepEqual(refused, []);
    assert.ok(
      eagerChars <= EAGER_BUDGET_CHARS,
      `the always-loaded tools take ${eagerChars} characters, past agy's eager budget of ${EAGER_BUDGET_CHARS}`,
    );
  });
});
