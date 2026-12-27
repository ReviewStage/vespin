import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { hostedOperations } from "@repo/features/contract";
import { type ToolDefinition, toAgentTools } from "@repo/wire/operation";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { ToolDifferenceSchema, toolDifference } from "../../testing/tool-parity.js";
import { type CatalogTool, TOOL_CATALOG } from "./catalog.js";
import { modelNode } from "./model-input-schema.js";

const PARITY_FILE = fileURLToPath(
  new URL("../../../fixtures/agent-tool-parity.json", import.meta.url),
);

const UPDATE_FIXTURES = process.env.APP_UPDATE_FIXTURES === "1";

const DifferenceSchema = Schema.Struct({
  operation: Schema.String,
  variesByStanding: Schema.optionalKey(Schema.Literal(true)),
  ...ToolDifferenceSchema.fields,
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

function differenceOf(tool: CatalogTool, generated: ToolDefinition): Difference {
  return {
    operation: generated.operation,
    ...(tool.variant === undefined ? undefined : { variesByStanding: true as const }),
    ...toolDifference(tool, generated, modelNode),
  };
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
