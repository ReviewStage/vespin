import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { hostedOperations } from "@repo/features/contract";
import { isRecord, isWireArray, type WireRecord, WireValueSchema } from "@repo/wire";
import { type AgentToolDefinition, toAgentTools } from "@repo/wire/operation";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { type CatalogTool, TOOL_CATALOG } from "./catalog.js";

const PARITY_FILE = fileURLToPath(
  new URL("../../../fixtures/agent-tool-parity.json", import.meta.url),
);

const UPDATE_FIXTURES = process.env.APP_UPDATE_FIXTURES === "1";

const DifferenceSchema = Schema.Struct({
  operation: Schema.String,
  byteEqual: Schema.Boolean,
  variesByStanding: Schema.optionalKey(Schema.Literal(true)),
  noWireForm: Schema.optionalKey(Schema.String),
  rootNotAnObject: Schema.optionalKey(Schema.Literal(true)),
  handWrittenInputs: Schema.optionalKey(Schema.Array(Schema.String)),
  generatedInputs: Schema.optionalKey(Schema.Array(Schema.String)),
  changedInputs: Schema.optionalKey(Schema.Array(Schema.String)),
});

type Difference = typeof DifferenceSchema.Type;

const ParitySchema = Schema.Struct({
  generated: Schema.Record(Schema.String, DifferenceSchema),
  needsMoreOperations: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  handWritten: Schema.Struct({
    drivesAMachine: Schema.Array(Schema.String),
    sharesAnOperation: Schema.Record(Schema.String, Schema.String),
    spansOperations: Schema.Array(Schema.String),
    noOperation: Schema.Array(Schema.String),
  }),
});

const readParity = Schema.decodeUnknownSync(Schema.fromJsonString(ParitySchema));

const readNode = Schema.decodeUnknownSync(WireValueSchema);

const REQUEST_PARTS: ReadonlySet<string> = new Set(["params", "query", "body"]);

function inputsOf(node: WireRecord, within = ""): readonly (readonly [string, string])[] {
  const { anyOf, properties } = node;

  if (isWireArray(anyOf)) {
    return anyOf.filter(isRecord).flatMap((member) => inputsOf(member, within));
  }

  return Object.entries(isRecord(properties) ? properties : {}).flatMap(([name, property]) =>
    within === "" && REQUEST_PARTS.has(name) && isRecord(property)
      ? inputsOf(property, `${name}.`)
      : [[`${within}${name}`, JSON.stringify(property)] as const],
  );
}

function schemaDifference(handWritten: WireRecord, generated: WireRecord) {
  const ours = new Map(inputsOf(handWritten));
  const theirs = new Map(inputsOf(generated));

  return {
    ...(generated.type === "object" ? undefined : { rootNotAnObject: true as const }),
    handWrittenInputs: [...ours.keys()].filter((name) => !theirs.has(name)),
    generatedInputs: [...theirs.keys()].filter((name) => !ours.has(name)),
    changedInputs: [...ours].flatMap(([name, node]) =>
      theirs.has(name) && theirs.get(name) !== node ? [name] : [],
    ),
  };
}

function handWrittenNode({ inputSchema }: CatalogTool): WireRecord {
  const node = readNode(inputSchema);

  if (!isRecord(node)) throw new Error("a tool's input schema is no object");

  return node;
}

function differenceOf(tool: CatalogTool, generated: AgentToolDefinition): Difference {
  const standing = {
    operation: generated.operation,
    ...(tool.variant === undefined ? undefined : { variesByStanding: true as const }),
  };

  if (Result.isFailure(generated.inputSchema)) {
    return { ...standing, byteEqual: false, noWireForm: String(generated.inputSchema.failure) };
  }

  const node = generated.inputSchema.success;

  const byteEqual =
    JSON.stringify([tool.name, tool.description, tool.inputSchema]) ===
    JSON.stringify([generated.name, generated.description, node]);

  return byteEqual
    ? { ...standing, byteEqual }
    : { ...standing, byteEqual, ...schemaDifference(handWrittenNode(tool), node) };
}

const GENERATED = new Map(toAgentTools(hostedOperations).map((tool) => [tool.name, tool]));

const SERVED: readonly CatalogTool[] = [...TOOL_CATALOG.values()];

describe("the agent tools generated from the operation table", () => {
  it("carry the served tools' names and descriptions", () => {
    const served = new Map(SERVED.map(({ name, description }) => [name, description]));

    for (const { name, description } of GENERATED.values()) {
      expect(description, name).toBe(served.get(name));
    }
  });

  it("differ from the served tools only as fixtures/agent-tool-parity.json lists", async () => {
    const recorded = readParity(await readFile(PARITY_FILE, "utf8"));

    const generated = Object.fromEntries(
      SERVED.flatMap((tool) => {
        const made = GENERATED.get(tool.name);

        return made === undefined ? [] : [[tool.name, differenceOf(tool, made)]];
      }),
    );

    if (UPDATE_FIXTURES) {
      await writeFile(PARITY_FILE, `${JSON.stringify({ ...recorded, generated }, undefined, 2)}\n`);

      return;
    }

    expect(generated).toEqual(recorded.generated);
  });

  it("name the further operations a generated tool's work needs", async () => {
    const { needsMoreOperations } = readParity(await readFile(PARITY_FILE, "utf8"));
    const operations = new Set<string>(Object.keys(hostedOperations));

    expect(Object.keys(needsMoreOperations).filter((tool) => !GENERATED.has(tool))).toEqual([]);
    expect(
      Object.values(needsMoreOperations)
        .flat()
        .filter((name) => !operations.has(name)),
    ).toEqual([]);
  });

  it("leave every other served tool listed once as hand-written", async () => {
    const { handWritten } = readParity(await readFile(PARITY_FILE, "utf8"));
    const { drivesAMachine, sharesAnOperation, spansOperations, noOperation } = handWritten;

    const kept = [
      ...drivesAMachine,
      ...Object.keys(sharesAnOperation),
      ...spansOperations,
      ...noOperation,
    ];

    const exposed = new Set([...GENERATED.values()].map(({ operation }) => operation));

    expect([...GENERATED.keys(), ...kept].toSorted()).toEqual(
      SERVED.map(({ name }) => name).toSorted(),
    );
    expect(Object.values(sharesAnOperation).filter((name) => !exposed.has(name))).toEqual([]);
  });
});
