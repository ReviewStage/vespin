import { Effect, Result, Schema, SchemaAST } from "effect";
import { describeWire, emitJsonSchema } from "../effect/json-schema.js";
import { isRecord, type UnparsedWireValue } from "../json.js";
import type { JsonSchemaNode } from "../schema-vocabulary.js";
import type { Viewer } from "../viewer.js";
import { WORKSPACE_BOUNDS } from "../workspaces/workspaces-wire.js";
import { OPERATION_PART, OperationMismatch } from "./client.js";
import type { OperationTable } from "./define-operations.js";
import {
  exposedByTool,
  inputNode,
  TOOL_DOOR,
  type ToolDefinition,
  type ToolHandlers,
  toolDispatcher,
} from "./exposed-tools.js";
import type { Operation } from "./operation.js";

type MemberViewer = typeof Viewer.cases.Member.Type;

const WORKSPACE_ID = "workspaceId";

const WORKSPACE_ARGUMENT = "workspace";

const QUERY_PART = "query";

const WORKSPACE_PLACE = { INPUT: "input", QUERY: "query" } as const;

type ObjectNode = Extract<JsonSchemaNode, { readonly properties: unknown }>;

type WorkspacePlace = (typeof WORKSPACE_PLACE)[keyof typeof WORKSPACE_PLACE];

const WorkspaceSlugSchema = describeWire(
  Schema.String.check(Schema.isNonEmpty(), Schema.isMaxLength(WORKSPACE_BOUNDS.MAX_SLUG_CHARS)),
  "The workspace's slug.",
);

const isWorkspaceSlug = Schema.is(WorkspaceSlugSchema);

function propertiesOf(ast: SchemaAST.AST): readonly SchemaAST.PropertySignature[] {
  if (SchemaAST.isUnion(ast)) return ast.types.flatMap(propertiesOf);

  return SchemaAST.isObjects(ast) ? ast.propertySignatures : [];
}

function workspacePlaceOf({ input }: Operation): WorkspacePlace | undefined {
  if (input === undefined) return undefined;
  const properties = propertiesOf(input.ast);

  if (properties.some(({ name }) => name === WORKSPACE_ID)) return WORKSPACE_PLACE.INPUT;

  return properties.some(
    ({ name, type }) =>
      name === QUERY_PART && propertiesOf(type).some((inner) => inner.name === WORKSPACE_ID),
  )
    ? WORKSPACE_PLACE.QUERY
    : undefined;
}

function withoutWorkspaceId(node: ObjectNode) {
  const { [WORKSPACE_ID]: _id, ...properties } = node.properties;

  return {
    node: { ...node, properties, required: node.required.filter((name) => name !== WORKSPACE_ID) },
    required: node.required.includes(WORKSPACE_ID),
  };
}

function takingWorkspace(node: ObjectNode, required: boolean): JsonSchemaNode {
  return {
    ...node,
    properties: { [WORKSPACE_ARGUMENT]: emitJsonSchema(WorkspaceSlugSchema), ...node.properties },
    required: [...(required ? [WORKSPACE_ARGUMENT] : []), ...node.required],
  };
}

function namingWorkspace(node: JsonSchemaNode): JsonSchemaNode {
  if ("anyOf" in node) return { ...node, anyOf: node.anyOf.map(namingWorkspace) };

  if (!("properties" in node)) return node;

  if (WORKSPACE_ID in node.properties) {
    const rest = withoutWorkspaceId(node);

    return takingWorkspace(rest.node, rest.required);
  }

  const query = node.properties[QUERY_PART];

  if (query === undefined || !("properties" in query) || !(WORKSPACE_ID in query.properties)) {
    return node;
  }

  const rest = withoutWorkspaceId(query);

  return takingWorkspace(
    { ...node, properties: { ...node.properties, [QUERY_PART]: rest.node } },
    rest.required,
  );
}

export function toMemberTools(table: OperationTable): readonly ToolDefinition[] {
  return [...exposedByTool(table, TOOL_DOOR.MEMBER).values()].map((operation) => ({
    operation: operation.name,
    name: operation.expose.memberTool.name,
    description: operation.expose.memberTool.description,
    inputSchema: Result.try(() => namingWorkspace(inputNode(operation))),
  }));
}

export function memberToolDispatcher<
  const Table extends OperationTable,
  Handlers extends ToolHandlers<Table, typeof TOOL_DOOR.MEMBER, MemberViewer, unknown, unknown>,
  Failure,
  Requirements,
>(
  table: Table,
  handlers: Handlers,
  workspaceIdOf: (
    viewer: MemberViewer,
    slug: string,
  ) => Effect.Effect<string, Failure, Requirements>,
) {
  const exposed = exposedByTool(table, TOOL_DOOR.MEMBER);
  const dispatch = toolDispatcher<MemberViewer, Handlers>(exposed, handlers);

  return Effect.fnUntraced(function* (
    viewer: MemberViewer,
    tool: string,
    input: UnparsedWireValue,
  ) {
    const operation = exposed.get(tool);
    const place = operation === undefined ? undefined : workspacePlaceOf(operation);

    if (operation === undefined || place === undefined || !isRecord(input)) {
      return yield* dispatch(viewer, tool, input);
    }

    const { [WORKSPACE_ARGUMENT]: slug, ...rest } = input;
    const query = isRecord(rest[QUERY_PART]) ? rest[QUERY_PART] : {};
    const holder = place === WORKSPACE_PLACE.QUERY ? query : rest;

    if (WORKSPACE_ID in holder || (slug !== undefined && !isWorkspaceSlug(slug))) {
      return yield* new OperationMismatch({
        operation: operation.name,
        part: OPERATION_PART.INPUT,
      });
    }

    if (slug === undefined) return yield* dispatch(viewer, tool, rest);
    const held = { ...holder, [WORKSPACE_ID]: yield* workspaceIdOf(viewer, slug) };

    return yield* dispatch(
      viewer,
      tool,
      place === WORKSPACE_PLACE.QUERY ? { ...rest, [QUERY_PART]: held } : held,
    );
  });
}
