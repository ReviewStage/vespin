import { Schema } from "effect";
import type { AdminError } from "../admin/admin-error.js";
import type { HostedApiError } from "../hosted-api-error.js";
import type { HttpMethod } from "../json.js";

export const OPERATION_KIND = {
  QUERY: "query",
  MUTATION: "mutation",
  CALL: "call",
  STREAM: "stream",
} as const;

type OperationKind = (typeof OPERATION_KIND)[keyof typeof OPERATION_KIND];

export const OPERATION_SCOPE = {
  ACCOUNT: "account",
  WORKSPACE: "workspace",
  TASK: "task",
  AGENT: "agent",
  ITEM: "item",
} as const;

type OperationScope = (typeof OPERATION_SCOPE)[keyof typeof OPERATION_SCOPE];

export const OPERATION_STRUCTURE = {
  DETAILED: "detailed",
} as const;

type OperationStructure = (typeof OPERATION_STRUCTURE)[keyof typeof OPERATION_STRUCTURE];

type OperationSchema = Schema.Codec<unknown, unknown>;

export const UNDECLARED_OUTPUT = Schema.Unknown.annotate({
  description: "An answer its contract does not describe",
});

interface Exposure {
  readonly description: string;
}

interface NamedExposure extends Exposure {
  readonly name: string;
}

interface CliExposure extends Exposure {
  readonly command: readonly [string, ...string[]];
  readonly flagByInput: Readonly<Record<string, NamedExposure>>;
}

interface OperationExposure {
  readonly client?: Exposure;
  readonly agentTool?: NamedExposure;
  readonly memberTool?: NamedExposure;
  readonly cli?: CliExposure;
}

interface OperationDeclaration {
  readonly name: string;
  readonly scope: OperationScope;
  readonly since: number;
  readonly method: HttpMethod;
  readonly path: `/${string}`;
  readonly input: OperationSchema | undefined;
  readonly output: OperationSchema;
  readonly inputStructure?: OperationStructure;
  readonly outputStructure?: OperationStructure;
  readonly successStatus?: number;
  readonly bodyCapBytes?: number;
  readonly navigable?: true;
  readonly refuses?: readonly (HostedApiError | AdminError)[];
  readonly expose?: OperationExposure;
}

type QueryDeclaration = Omit<OperationDeclaration, "input"> &
  Partial<Pick<OperationDeclaration, "input">>;

export type Operation =
  | (QueryDeclaration & { readonly kind: typeof OPERATION_KIND.QUERY })
  | (OperationDeclaration & {
      readonly kind: Exclude<OperationKind, typeof OPERATION_KIND.QUERY>;
    });

export type AnsweredOnce = Operation & {
  readonly kind: Exclude<Operation["kind"], typeof OPERATION_KIND.STREAM>;
};

export function isAnsweredOnce(operation: Operation): operation is AnsweredOnce {
  return operation.kind !== OPERATION_KIND.STREAM;
}

export function servedSince(
  operation: Pick<Operation, "since">,
  clientVersion: number | undefined,
): boolean {
  return clientVersion !== undefined && clientVersion >= operation.since;
}

export function query<const Declaration extends QueryDeclaration>(declaration: Declaration) {
  return { ...declaration, kind: OPERATION_KIND.QUERY };
}

export function mutation<const Declaration extends OperationDeclaration>(declaration: Declaration) {
  return { ...declaration, kind: OPERATION_KIND.MUTATION };
}

export function call<const Declaration extends OperationDeclaration>(declaration: Declaration) {
  return { ...declaration, kind: OPERATION_KIND.CALL };
}

export function stream<const Declaration extends OperationDeclaration>(declaration: Declaration) {
  return { ...declaration, kind: OPERATION_KIND.STREAM };
}
