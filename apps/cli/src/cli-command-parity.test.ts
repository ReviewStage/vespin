import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { hostedOperations } from "@repo/features/contract";
import { Effect, Option, Schema } from "effect";
import { Command, type HelpDoc } from "effect/cli";
import { describe, expect, it } from "vitest";
import { type CommandNode, documentedPaths, helpOf, PROGRAM } from "./command-help.js";
import { COMMANDS } from "./commands/index.js";
import { GLOBAL_FLAGS } from "./flags.js";
import { GENERATED_COMMANDS, unsuppliedInputs } from "./generated-commands.js";
import { MEMBER_MCP_CLI_PARITY } from "./mcp-parity.js";

const PARITY_FILE = fileURLToPath(new URL("../fixtures/cli-command-parity.json", import.meta.url));

const UPDATE_FIXTURES = process.env.APP_UPDATE_FIXTURES === "1";

const Names = Schema.Array(Schema.String);

const DifferenceSchema = Schema.Struct({
  operation: Schema.String,
  output: Schema.String,
  unsuppliedInputs: Schema.optionalKey(Names),
  handWrittenOnly: Schema.optionalKey(Names),
  generatedOnly: Schema.optionalKey(Names),
  changedForm: Schema.optionalKey(Schema.Record(Schema.String, Names)),
  changedHelp: Schema.optionalKey(Names),
  helpNamesMissingFlags: Schema.optionalKey(Names),
});

type Difference = typeof DifferenceSchema.Type;

const ParitySchema = Schema.Struct({
  generated: Schema.Record(Schema.String, DifferenceSchema),
  needsMoreOperations: Schema.Record(Schema.String, Names),
  handWritten: Schema.Struct({
    runsOnTheMachine: Names,
    sharesAnOperation: Schema.Record(Schema.String, Schema.String),
    spansOperations: Names,
  }),
});

const readParity = Schema.decodeUnknownSync(Schema.fromJsonString(ParitySchema));

const recordedParity = async () => readParity(await readFile(PARITY_FILE, "utf8"));

const handWrittenProgram = Command.make(PROGRAM).pipe(
  Command.withSubcommands(COMMANDS),
  Command.withGlobalFlags(GLOBAL_FLAGS),
);

const LISTED: readonly CommandNode[] = COMMANDS;

const HAND_WRITTEN = LISTED.flatMap((command) =>
  command.unlisted ? [] : documentedPaths(command),
).map((path) => path.join(" "));

const GENERATED = new Map(
  GENERATED_COMMANDS.map((generated) => [generated.definition.command.join(" "), generated]),
);

interface Input {
  readonly form: string;
  readonly help: string;
}

function inputsOf(doc: HelpDoc.HelpDoc): ReadonlyMap<string, Input> {
  const help = Option.getOrElse(() => "");
  const required = (input: { readonly required: boolean }) => (input.required ? ", required" : "");

  return new Map([
    ...(doc.args ?? []).map(
      (input) =>
        [
          `<${input.name}>`,
          {
            form: `${input.type}${input.variadic ? "..." : ""}${required(input)}`,
            help: help(input.description),
          },
        ] as const,
    ),
    ...doc.flags.map(
      (input) =>
        [
          `--${input.name}`,
          {
            form: `${[...input.aliases, input.type].join(" ")}${required(input)}`,
            help: help(input.description),
          },
        ] as const,
    ),
  ]);
}

const generatedHelp = (command: (typeof GENERATED_COMMANDS)[number]["command"]) =>
  helpOf(
    Command.make(PROGRAM).pipe(
      Command.withSubcommands([command]),
      Command.withGlobalFlags(GLOBAL_FLAGS),
    ),
    [command.name],
  );

const FLAG_NAME = /--[a-z][a-z-]*/gu;

const GLOBAL_NAMES: ReadonlySet<string> = new Set(["--json", "--quiet", "--url", "--workspace"]);

const listed = <Key extends string>(key: Key, names: readonly string[]) =>
  names.length === 0 ? undefined : { [key]: names };

const differenceOf = Effect.fnUntraced(function* (
  path: string,
  { definition, command }: (typeof GENERATED_COMMANDS)[number],
) {
  const ours = inputsOf(yield* helpOf(handWrittenProgram, path.split(" ")));
  const theirs = inputsOf(yield* generatedHelp(command));

  const both = [...ours].flatMap(([name, input]) => {
    const made = theirs.get(name);

    return made === undefined ? [] : [{ name, input, made }];
  });

  const forms = both.filter(({ input, made }) => input.form !== made.form);

  const helpText = [definition.description, ...[...theirs.values()].map(({ help }) => help)];
  const named = new Set(helpText.flatMap((text) => text.match(FLAG_NAME) ?? []));

  const missing = [...named].filter(
    (name) =>
      !GLOBAL_NAMES.has(name) && !theirs.has(name) && !theirs.has(name.replace("--no-", "--")),
  );

  const difference: Difference = {
    operation: definition.operation.name,
    output: definition.output.format,
    ...listed("unsuppliedInputs", unsuppliedInputs(definition)),
    ...listed(
      "handWrittenOnly",
      [...ours.keys()].filter((name) => !theirs.has(name)),
    ),
    ...listed(
      "generatedOnly",
      [...theirs.keys()].filter((name) => !ours.has(name)),
    ),
    ...(forms.length === 0
      ? undefined
      : {
          changedForm: Object.fromEntries(
            forms.map(({ name, input, made }) => [name, [input.form, made.form]]),
          ),
        }),
    ...listed(
      "changedHelp",
      both.flatMap(({ name, input, made }) => (input.help === made.help ? [] : [name])),
    ),
    ...listed("helpNamesMissingFlags", missing),
  };

  return [path, difference] as const;
});

describe("the commands generated from the operation table", () => {
  it("carry the hand-written commands' descriptions", async () => {
    const described = await Effect.runPromise(
      Effect.forEach([...GENERATED], ([path, { definition }]) =>
        Effect.map(helpOf(handWrittenProgram, path.split(" ")), ({ description }) => ({
          path,
          generated: definition.description,
          handWritten: description,
        })),
      ),
    );

    expect(described.filter(({ generated, handWritten }) => generated !== handWritten)).toEqual([]);
  });

  it("differ from the hand-written commands only as fixtures/cli-command-parity.json lists", async () => {
    const recorded = await recordedParity();

    const generated = Object.fromEntries(
      await Effect.runPromise(
        Effect.forEach(
          HAND_WRITTEN.flatMap((path) => {
            const made = GENERATED.get(path);

            return made === undefined ? [] : [{ path, made }];
          }),
          ({ path, made }) => differenceOf(path, made),
        ),
      ),
    );

    if (UPDATE_FIXTURES) {
      await writeFile(PARITY_FILE, `${JSON.stringify({ ...recorded, generated }, undefined, 2)}\n`);

      return;
    }

    expect(generated).toEqual(recorded.generated);
  });

  it("name the further operations a generated command's work needs", async () => {
    const { needsMoreOperations } = await recordedParity();
    const operations = new Set<string>(Object.keys(hostedOperations));

    expect(Object.keys(needsMoreOperations).filter((path) => !GENERATED.has(path))).toEqual([]);
    expect(
      Object.values(needsMoreOperations)
        .flat()
        .filter((name) => !operations.has(name)),
    ).toEqual([]);
  });

  it("leave every other command, and every command an MCP tool names, listed once", async () => {
    const { handWritten } = await recordedParity();
    const { runsOnTheMachine, sharesAnOperation, spansOperations } = handWritten;

    const kept = [...runsOnTheMachine, ...Object.keys(sharesAnOperation), ...spansOperations];
    const covered = [...GENERATED.keys(), ...kept];

    const exposed = new Set(
      [...GENERATED.values()].map(({ definition }) => definition.operation.name),
    );

    const ofTools = Object.values(MEMBER_MCP_CLI_PARITY).flatMap((row) =>
      "command" in row ? [row.command.join(" ")] : [],
    );

    expect(covered.toSorted()).toEqual(HAND_WRITTEN.toSorted());

    expect(ofTools.filter((path) => !covered.includes(path))).toEqual([]);

    expect(Object.values(sharesAnOperation).filter((name) => !exposed.has(name))).toEqual([]);
  });
});
