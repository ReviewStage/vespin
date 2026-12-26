import { Data, Effect, type Result, Schema, SchemaAST } from "effect";
import { emitJsonSchema } from "../effect/json-schema.js";
import type { UnparsedWireValue } from "../json.js";
import { EXCESS_KEYS, type JsonSchemaNode } from "../schema-vocabulary.js";
import { OPERATION_PART, OperationMismatch } from "./client.js";
import type { OperationTable } from "./define-operations.js";
import {
  type AnsweredOnce,
  isAnsweredOnce,
  OPERATION_STRUCTURE,
  type Operation,
} from "./operation.js";

export const TOOL_DOOR = { AGENT: "agentTool", MEMBER: "memberTool" } as const;

type ToolDoor = (typeof TOOL_DOOR)[keyof typeof TOOL_DOOR];

type ExposedThrough<Door extends ToolDoor> = AnsweredOnce & {
  readonly expose: {
    readonly [Name in Door]: { readonly name: string; readonly description: string };
  };
};

export interface ToolDefinition {
  readonly operation: string;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Result.Result<JsonSchemaNode, unknown>;
}

export class UnknownTool extends Data.TaggedError("UnknownTool")<{
  readonly tool: string;
}> {}

const NO_INPUT = Schema.Struct({});

export function exposedByTool<Door extends ToolDoor>(
  table: OperationTable,
  door: Door,
): ReadonlyMap<string, ExposedThrough<Door>> {
  const isExposed = (operation: Operation): operation is ExposedThrough<Door> =>
    isAnsweredOnce(operation) && operation.expose?.[door] !== undefined;

  const exposed = new Map<string, ExposedThrough<Door>>();

  for (const operation of Object.values(table).filter(isExposed)) {
    const { name } = operation.expose[door];
    const taken = exposed.get(name);

    if (taken !== undefined) {
      throw new Error(`${taken.name} and ${operation.name} both declare the ${door} ${name}`);
    }

    exposed.set(name, operation);
  }

  return exposed;
}

function requestNode(ast: SchemaAST.Objects): JsonSchemaNode {
  const parts = ast.propertySignatures.filter(({ type }) => !SchemaAST.isUnknown(type));

  return {
    type: "object",
    properties: Object.fromEntries(
      parts.map(({ name, type }) => [String(name), emitJsonSchema(Schema.make(type))]),
    ),
    required: parts
      .filter(({ type }) => !SchemaAST.isOptional(type))
      .map(({ name }) => String(name)),
    additionalProperties: false,
  };
}

export function inputNode({ input = NO_INPUT, inputStructure }: Operation): JsonSchemaNode {
  return inputStructure === OPERATION_STRUCTURE.DETAILED && SchemaAST.isObjects(input.ast)
    ? requestNode(input.ast)
    : emitJsonSchema(input);
}

type HandledInput<Entry extends Operation> = Entry extends {
  readonly input: Schema.Codec<infer Input, unknown>;
}
  ? Input
  : typeof NO_INPUT.Type;

export type ToolHandlers<
  Table extends OperationTable,
  Door extends ToolDoor,
  Caller,
  Failure,
  Requirements,
> = {
  readonly [Name in keyof Table as Table[Name] extends ExposedThrough<Door> ? Name : never]: (
    viewer: Caller,
    input: HandledInput<Table[Name]>,
  ) => Effect.Effect<Table[Name]["output"]["Type"], Failure, Requirements>;
};

type DecodedInput = NonNullable<Operation["input"]>["Type"];

type AnyHandler<Caller, Failure, Requirements> = (
  viewer: Caller,
  input: DecodedInput,
) => Effect.Effect<unknown, Failure, Requirements>;

type Returned<Handlers> = {
  readonly [Name in keyof Handlers]: Handlers[Name] extends (...args: never) => infer Answer
    ? Answer
    : never;
}[keyof Handlers];

export function toolDispatcher<Caller, Handlers extends object>(
  exposed: ReadonlyMap<string, AnsweredOnce>,
  handlers: Handlers,
) {
  type Handler = AnyHandler<
    Caller,
    Effect.Error<Returned<Handlers>>,
    Effect.Services<Returned<Handlers>>
  >;

  // SAFETY: each handler is held under its operation's name and is handed what that operation's input decodes to.
  const byOperation = new Map(Object.entries(handlers) as [string, Handler][]);

  return Effect.fnUntraced(function* (viewer: Caller, tool: string, input: UnparsedWireValue) {
    const operation = exposed.get(tool);
    const handler = operation === undefined ? undefined : byOperation.get(operation.name);

    if (operation === undefined || handler === undefined) return yield* new UnknownTool({ tool });

    const mismatch = (part: OperationMismatch["part"]) => () =>
      new OperationMismatch({ operation: operation.name, part });

    const decoded = yield* Effect.mapError(
      Schema.decodeUnknownEffect(operation.input ?? NO_INPUT, {
        onExcessProperty: EXCESS_KEYS.REFUSE,
      })(input),
      mismatch(OPERATION_PART.INPUT),
    );

    return yield* Effect.mapError(
      Schema.encodeUnknownEffect(operation.output)(yield* handler(viewer, decoded)),
      mismatch(OPERATION_PART.OUTPUT),
    );
  });
}
