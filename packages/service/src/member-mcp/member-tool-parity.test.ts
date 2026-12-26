import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { hostedOperations } from "@repo/features/contract";
import { type ToolDefinition, toMemberTools } from "@repo/wire/operation";
import { Schema } from "effect";
import { describe, expect, it } from "vitest";
import { ToolDifferenceSchema, toolDifference } from "../testing/tool-parity.js";
import { MEMBER_MCP_COVERAGE } from "./coverage.js";
import { listedNode } from "./listed-schema.js";
import type { MemberMcpTool } from "./tool.js";
import { MEMBER_MCP_TOOLS } from "./tools.js";

const PARITY_FILE = fileURLToPath(
  new URL("../../fixtures/member-tool-parity.json", import.meta.url),
);

const UPDATE_FIXTURES = process.env.APP_UPDATE_FIXTURES === "1";

const DifferenceSchema = Schema.Struct({
  operation: Schema.String,
  furtherOperations: Schema.optionalKey(Schema.Array(Schema.String)),
  ...ToolDifferenceSchema.fields,
});

type Difference = typeof DifferenceSchema.Type;

const ParitySchema = Schema.Struct({
  generated: Schema.Record(Schema.String, DifferenceSchema),
  handWritten: Schema.Struct({
    sharesAnOperation: Schema.Record(Schema.String, Schema.String),
    noOperation: Schema.Array(Schema.String),
  }),
});

const readParity = Schema.decodeUnknownSync(Schema.fromJsonString(ParitySchema));

function coveredBy({ name }: MemberMcpTool): readonly string[] {
  const covered: Readonly<Record<string, readonly string[]>> = MEMBER_MCP_COVERAGE[name];

  return Object.entries(covered).flatMap(([resource, procedures]) =>
    procedures.map((procedure) => `${resource}.${procedure}`),
  );
}

function differenceOf(tool: MemberMcpTool, generated: ToolDefinition): Difference {
  const further = coveredBy(tool).filter((name) => name !== generated.operation);

  return {
    operation: generated.operation,
    ...(further.length === 0 ? undefined : { furtherOperations: further }),
    ...toolDifference(
      {
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema["~standard"].jsonSchema.input({ target: "draft-2020-12" }),
      },
      generated,
      listedNode,
    ),
  };
}

const GENERATED = new Map(toMemberTools(hostedOperations).map((tool) => [tool.name, tool]));

describe("the member tools generated from the operation table", () => {
  it("carry the served tools' names and descriptions, each from an operation its tool covers", () => {
    const served = new Map<string, MemberMcpTool>(
      MEMBER_MCP_TOOLS.map((tool) => [tool.name, tool]),
    );

    for (const { name, description, operation } of GENERATED.values()) {
      const tool = served.get(name);

      expect(description, name).toBe(tool?.description);
      expect(tool === undefined ? [] : coveredBy(tool), name).toContain(operation);
    }
  });

  it("differ from the served tools only as fixtures/member-tool-parity.json lists", async () => {
    const recorded = readParity(await readFile(PARITY_FILE, "utf8"));

    const generated = Object.fromEntries(
      MEMBER_MCP_TOOLS.flatMap((tool) => {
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

  it("leave every other served tool listed once as hand-written", async () => {
    const { handWritten } = readParity(await readFile(PARITY_FILE, "utf8"));
    const { sharesAnOperation, noOperation } = handWritten;
    const exposed = new Set([...GENERATED.values()].map(({ operation }) => operation));

    expect(
      [...GENERATED.keys(), ...Object.keys(sharesAnOperation), ...noOperation].toSorted(),
    ).toEqual(MEMBER_MCP_TOOLS.map(({ name }) => name).toSorted());
    expect(Object.values(sharesAnOperation).filter((name) => !exposed.has(name))).toEqual([]);
  });
});
