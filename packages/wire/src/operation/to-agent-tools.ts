import { Data, Effect, Result, Schema, SchemaAST } from "effect";
import { emitJsonSchema } from "../effect/json-schema.js";
import type { UnparsedWireValue } from "../json.js";
import { EXCESS_KEYS, type JsonSchemaNode } from "../schema-vocabulary.js";
import type { Viewer } from "../viewer.js";
import { OPERATION_PART, OperationMismatch } from "./client.js";
import type { OperationTable } from "./define-operations.js";
import {
  type AnsweredOnce,
  isAnsweredOnce,
  OPERATION_STRUCTURE,
  type Operation,
} from "./operation.js";

type AgentViewer = typeof Viewer.cases.Agent.Type;

type ExposedToAgents = AnsweredOnce & {
  readonly expose: { readonly agentTool: { readonly name: string; readonly description: string } };
};

export interface AgentToolDefinition {
  readonly operation: string;
  readonly name: string;
  readonly description: string;
  readonly inputSchema: Result.Result<JsonSchemaNode, unknown>;
}

export class UnknownAgentTool extends Data.TaggedError("UnknownAgentTool")<{
  readonly tool: string;
}> {}

const NO_INPUT = Schema.Struct({});

function isExposedToAgents(operation: Operation): operation is ExposedToAgents {
  return isAnsweredOnce(operation) && operation.expose?.agentTool !== undefined;
}

function exposedByTool(table: OperationTable): ReadonlyMap<string, ExposedToAgents> {
  const exposed = new Map<string, ExposedToAgents>();

  for (const operation of Object.values(table).filter(isExposedToAgents)) {
    const { name } = operation.expose.agentTool;
    const taken = exposed.get(name);

    if (taken !== undefined) {
      throw new Error(`${taken.name} and ${operation.name} both declare the agent tool ${name}`);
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

function inputNode({ input = NO_INPUT, inputStructure }: Operation): JsonSchemaNode {
  return inputStructure === OPERATION_STRUCTURE.DETAILED && SchemaAST.isObjects(input.ast)
    ? requestNode(input.ast)
    : emitJsonSchema(input);
}

export function toAgentTools(table: OperationTable): readonly AgentToolDefinition[] {
  return [...exposedByTool(table).values()].map((operation) => ({
    operation: operation.name,
    name: operation.expose.agentTool.name,
    description: operation.expose.agentTool.description,
    inputSchema: Result.try(() => inputNode(operation)),
  }));
}

type HandledInput<Entry extends Operation> = Entry extends {
  readonly input: Schema.Codec<infer Input, unknown>;
}
  ? Input
  : typeof NO_INPUT.Type;

type AgentToolHandlers<Table extends OperationTable, Failure, Requirements> = {
  readonly [Name in keyof Table as Table[Name] extends ExposedToAgents ? Name : never]: (
    viewer: AgentViewer,
    input: HandledInput<Table[Name]>,
  ) => Effect.Effect<Table[Name]["output"]["Type"], Failure, Requirements>;
};

type DecodedInput = NonNullable<Operation["input"]>["Type"];

type AnyHandler<Failure, Requirements> = (
  viewer: AgentViewer,
  input: DecodedInput,
) => Effect.Effect<unknown, Failure, Requirements>;

type Returned<Handlers> = {
  readonly [Name in keyof Handlers]: Handlers[Name] extends (...args: never) => infer Answer
    ? Answer
    : never;
}[keyof Handlers];

export function agentToolDispatcher<
  const Table extends OperationTable,
  Handlers extends AgentToolHandlers<Table, unknown, unknown>,
>(table: Table, handlers: Handlers) {
  type Handler = AnyHandler<Effect.Error<Returned<Handlers>>, Effect.Services<Returned<Handlers>>>;

  const exposed = exposedByTool(table);
  // SAFETY: each handler is held under its operation's name and is handed what that operation's input decodes to.
  const byOperation = new Map(Object.entries(handlers) as [string, Handler][]);

  return Effect.fnUntraced(function* (viewer: AgentViewer, tool: string, input: UnparsedWireValue) {
    const operation = exposed.get(tool);
    const handler = operation === undefined ? undefined : byOperation.get(operation.name);

    if (operation === undefined || handler === undefined) {
      return yield* new UnknownAgentTool({ tool });
    }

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
