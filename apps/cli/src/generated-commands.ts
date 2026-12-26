import { CLI_EXIT } from "@repo/features/cli-exit";
import { hostedOperations } from "@repo/features/contract";
import type { HostedClient, HostedProcedure } from "@repo/features/hosted-link";
import {
  isRecord,
  isWireArray,
  type UnparsedWireValue,
  type WireValue,
  WireValueSchema,
} from "@repo/wire";
import {
  CLI_OUTPUT,
  CLI_VALUE,
  type CliCommandDefinition,
  type CliInput,
  cliRequest,
  toCli,
} from "@repo/wire/operation";
import { Effect, Option, Schema } from "effect";
import { Argument, Command, Flag } from "effect/cli";
import { memberNamed } from "./members.js";
import { type Answer, answer, CommandFailed, columns, readInput } from "./output.js";
import { askService, session } from "./session.js";
import { resolveTaskId } from "./tasks.js";
import { resolveWorkspace } from "./workspace.js";

const readMember = Effect.fnUntraced(function* (named: string) {
  const { workspace } = yield* resolveWorkspace;
  const { hosted } = yield* session;
  const { members } = yield* askService(hosted.workspaces.members, { workspaceId: workspace.id });

  return yield* memberNamed(members, named);
});

type Needs = Effect.Services<
  | ReturnType<typeof resolveTaskId>
  | ReturnType<typeof readMember>
  | ReturnType<typeof readInput>
  | typeof resolveWorkspace
>;

type Reader = (value: string) => Effect.Effect<string, CommandFailed, Needs>;

const READER_BY_NAME = new Map<string, Reader>([
  ["task", resolveTaskId],
  ["other", resolveTaskId],
  ["member", readMember],
  ["file", readInput],
  ["input", readInput],
  ["instructions", readInput],
]);

const mintedKey = Effect.sync(() => crypto.randomUUID());

const WORKSPACE_INPUT = "workspaceId";

const NAMES_ITS_WORKSPACE: ReadonlySet<string> = new Set<keyof typeof hostedOperations>([
  "account.providerKeys",
  "account.removeProviderKey",
  "account.saveProviderKey",
  "account.setProviderKeyForAgents",
  "agents.listOfWorkspace",
  "automations.create",
  "automations.list",
  "github.repositories",
  "inbox.markAllRead",
  "tasks.create",
]);

const SUPPLIED_BY_INPUT = new Map<string, Effect.Effect<string, CommandFailed, Needs>>([
  [WORKSPACE_INPUT, Effect.map(resolveWorkspace, ({ workspace }) => workspace.id)],
  ["idempotencyKey", mintedKey],
  ["clientKey", mintedKey],
]);

type AnyProcedure = HostedProcedure<UnparsedWireValue, WireValue>;

type Given = Option.Option<WireValue>;

const isString = Schema.is(Schema.String);

const parseJson = Schema.decodeUnknownSync(Schema.fromJsonString(WireValueSchema));

function fieldName(key: string): string {
  return key.slice(key.indexOf(".") + 1);
}

const given = (value: WireValue): Given => Option.some(value);

function argumentOf({ name, description, value }: CliInput): Argument.Argument<Given> {
  const taken =
    value.kind === CLI_VALUE.INTEGER
      ? Argument.Int(name).pipe(Argument.map(given))
      : value.kind === CLI_VALUE.CHOICE
        ? Argument.Literals(name, value.choices).pipe(Argument.map(given))
        : Argument.String(name).pipe(Argument.map(given));

  return Argument.withDescription(taken, description);
}

function takenFlag({ name, value }: CliInput): Flag.Flag<WireValue> {
  switch (value.kind) {
    case CLI_VALUE.INTEGER:
      return Flag.Int(name);
    case CLI_VALUE.NUMBER:
      return Flag.Finite(name);
    case CLI_VALUE.BOOLEAN:
      return Flag.Boolean(name);
    case CLI_VALUE.CHOICE:
      return Flag.Literals(name, value.choices);
    case CLI_VALUE.JSON:
      return Flag.String(name).pipe(Flag.mapTryCatch(parseJson, () => `--${name} takes JSON`));
    default:
      return Flag.String(name);
  }
}

function flagOf(input: CliInput): Flag.Flag<Given> {
  const { name, description, required, value } = input;

  if (value.kind === CLI_VALUE.SWITCH) {
    return Flag.Boolean(name).pipe(
      Flag.withDefault(false),
      Flag.map((on) => (on ? given(value.sends) : Option.none())),
      Flag.withDescription(description),
    );
  }

  if (value.kind === CLI_VALUE.LIST) {
    return Flag.String(name).pipe(
      Flag.atLeast(required ? 1 : 0),
      Flag.map((items) => (items.length === 0 ? Option.none() : given(items))),
      Flag.withDescription(description),
    );
  }

  const taken = takenFlag(input);

  return Flag.withDescription(
    required ? Flag.map(taken, given) : Flag.optional(taken),
    description,
  );
}

const readValue = Effect.fnUntraced(function* (name: string, value: WireValue) {
  const read = READER_BY_NAME.get(name);

  if (read === undefined) return value;

  if (isString(value)) return yield* read(value);

  return isWireArray(value) ? yield* Effect.forEach(value, (item) => read(String(item))) : value;
});

const requestOf = Effect.fnUntraced(function* (
  definition: CliCommandDefinition,
  taken: Readonly<Record<string, Given>>,
) {
  const values = new Map<string, WireValue>();

  for (const { key, name } of definition.inputs) {
    const value = taken[key] ?? Option.none();

    if (Option.isSome(value)) values.set(key, yield* readValue(name, value.value));
  }

  const inWorkspace = NAMES_ITS_WORKSPACE.has(definition.operation.name) && !values.has("taskId");

  for (const { key, required } of definition.unnamedInputs) {
    const name = fieldName(key);
    const supply = SUPPLIED_BY_INPUT.get(name);

    if (supply !== undefined && (required || (inWorkspace && name === WORKSPACE_INPUT))) {
      values.set(key, yield* supply);
    }
  }

  const request = cliRequest(definition, values);
  const { input } = definition.operation;

  if (input !== undefined) {
    yield* Effect.mapError(
      Schema.decodeUnknownEffect(input, { onExcessProperty: "error" })(request),
      ({ message }) => new CommandFailed({ exit: CLI_EXIT.USAGE, message }),
    );
  }

  return request;
});

function shownAnswer({ output }: CliCommandDefinition, found: WireValue): Answer {
  const { format, at, columns: names } = output;

  const held = at.reduce<WireValue>(
    (value, name) => (isRecord(value) ? (value[name] ?? null) : null),
    found,
  );

  const cells = (row: WireValue) =>
    names.map((name) => (isRecord(row) ? String(row[name] ?? "") : ""));

  if (format === CLI_OUTPUT.ROWS && isWireArray(held)) {
    return {
      json: found,
      lines: columns(held.map(cells)),
      ids: held.flatMap((row) => (isRecord(row) && isString(row.id) ? [row.id] : [])),
    };
  }

  return format === CLI_OUTPUT.FIELDS
    ? { json: found, lines: columns(cells(held).map((cell, index) => [names[index] ?? "", cell])) }
    : { json: found, lines: [JSON.stringify(found, null, 2)] };
}

const run = Effect.fnUntraced(function* (
  definition: CliCommandDefinition,
  taken: Readonly<Record<string, Given>>,
) {
  const request = yield* requestOf(definition, taken);
  const { hosted } = yield* session;
  const [resource = "", procedure = ""] = definition.operation.name.split(".");

  // SAFETY: the hosted client holds each operation's procedure under its name's two parts, taking its encoded input.
  const procedures = hosted[resource as keyof HostedClient] as Readonly<
    Record<string, AnyProcedure>
  >;

  const asked = procedures[procedure];

  if (asked === undefined) return yield* Effect.die(new Error(`No ${resource}.${procedure}`));

  yield* answer(shownAnswer(definition, yield* askService(asked, request)));
});

function generatedCommand(definition: CliCommandDefinition) {
  const inputs = Object.fromEntries(
    definition.inputs.map((input) => [
      input.key,
      input.positional ? argumentOf(input) : flagOf(input),
    ]),
  );

  return Command.make(definition.command.at(-1) ?? "", inputs, (taken) =>
    run(definition, taken),
  ).pipe(Command.withDescription(definition.description));
}

export function unsuppliedInputs({ unnamedInputs }: CliCommandDefinition): readonly string[] {
  return unnamedInputs.flatMap(({ key, required }) =>
    required && !SUPPLIED_BY_INPUT.has(fieldName(key)) ? [key] : [],
  );
}

export const GENERATED_COMMANDS = toCli(hostedOperations).map((definition) => ({
  definition,
  command: generatedCommand(definition),
}));
