import { createMcpHandler, originValidationResponse } from "@modelcontextprotocol/server";
import { Database } from "@repo/database/core/query";
import { scopedDb } from "@repo/database/core/scoped-db";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { HTTP_METHOD, isRecord, Viewer } from "@repo/wire";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { withSharedWithNamed } from "../agents/coder-host/manager-create.js";
import { CREATE_TASK_REFUSAL } from "../agents/task-tools.js";
import { AUTH_BASE_PATH } from "../auth/auth-policy.js";
import { HOSTED_REFUSAL, hostedNotFoundRoute, hostedRefusing } from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  type AdmittedMemberValues,
  admitMember,
  type MemberMcpResourceClient,
  type VerifiedToken,
} from "./admission.js";
import { MEMBER_MCP_PATH, MEMBER_MCP_SCOPE, memberMcpResourceUrl } from "./resource.js";
import {
  type MemberMcpAgentSandbox,
  type MemberMcpRequestServices,
  memberMcpServer,
} from "./server.js";
import { ALIASED_MEMBER_MCP_TOOL, MEMBER_MCP_TOOL, RENAMED_MEMBER_MCP_TOOL } from "./tools.js";

export const MEMBER_MCP_METADATA_ROUTE = "/api/mcp/resource-metadata";

const PROTECTED_RESOURCE_WELL_KNOWN = "/.well-known/oauth-protected-resource";

export const MEMBER_MCP_METADATA_PATHS = [
  `${PROTECTED_RESOURCE_WELL_KNOWN}${MEMBER_MCP_PATH}`,
  PROTECTED_RESOURCE_WELL_KNOWN,
] as const;

export const MEMBER_MCP_FUNCTION = {
  MAX_DURATION_SECONDS: 300,
} as const;

function memberMcpIssuer(baseURL: string): string {
  return `${baseURL}${AUTH_BASE_PATH}`;
}

const NO_ORIGINS: readonly string[] = [];

export interface MemberMcpAuth {
  readonly verify: (request: Request) => Promise<VerifiedToken>;
  readonly metadata: () => Promise<object>;
  readonly baseURL: string;
}

export function memberMcpAuth(client: MemberMcpResourceClient, baseURL: string): MemberMcpAuth {
  const resource = memberMcpResourceUrl(baseURL);
  const issuer = memberMcpIssuer(baseURL);

  return {
    verify: (request) =>
      client.verifyAccessTokenRequest(request, {
        verifyOptions: { audience: resource, issuer },
        requiredScopes: [MEMBER_MCP_SCOPE.MCP],
      }),
    metadata: () =>
      client.getProtectedResourceMetadata({
        resource,
        authorization_servers: [issuer],
        scopes_supported: Object.values(MEMBER_MCP_SCOPE),
        bearer_methods_supported: ["header"],
      }),
    baseURL,
  };
}

const toolCallSchema = Schema.Struct({
  jsonrpc: Schema.Literal("2.0"),
  id: Schema.Union([Schema.String, Schema.Number]),
  method: Schema.Literal("tools/call"),
  params: Schema.Struct({
    name: Schema.String,
    arguments: Schema.optionalKey(
      Schema.Struct({
        plan: Schema.optionalKey(Schema.Unknown),
        relation: Schema.optionalKey(Schema.Unknown),
      }),
    ),
  }),
});

function renamedWords(params: (typeof toolCallSchema.Type)["params"]): string | undefined {
  const { name } = params;
  const renamed = RENAMED_MEMBER_MCP_TOOL.get(name);

  if (renamed !== undefined) {
    return `\`${name}\` was renamed \`${renamed}\`, and nothing was done: call \`${renamed}\` with the same input.`;
  }

  if (name !== MEMBER_MCP_TOOL.CREATE_TASK || params.arguments === undefined) return undefined;

  if ("plan" in params.arguments) return CREATE_TASK_REFUSAL.RENAMED_DESCRIPTION;

  if ("relation" in params.arguments) return CREATE_TASK_REFUSAL.RENAMED_RELATION;

  return undefined;
}

const renamedToolAnswer = /* @__PURE__ */ Effect.fn("web/memberMcpRenamedTool")(function* (
  request: Request,
) {
  const body = yield* Effect.promise(() =>
    request
      .clone()
      .json()
      .catch(() => undefined),
  );

  const call = Schema.decodeUnknownOption(toolCallSchema)(body);

  if (Option.isNone(call)) return Option.none<Response>();
  const { id, params } = call.value;
  const text = renamedWords(params);

  if (text === undefined) return Option.none<Response>();

  return Option.some(
    Response.json({
      jsonrpc: "2.0",
      id,
      result: { resultType: "complete", content: [{ type: "text", text }], isError: true },
    }),
  );
});

const MCP_NAME_HEADER = "mcp-name";

const TASK_WRITES: ReadonlySet<string> = new Set([
  MEMBER_MCP_TOOL.CREATE_TASK,
  MEMBER_MCP_TOOL.UPDATE_TASK,
]);

const aliasedCallSchema = Schema.Struct({
  method: Schema.Literal("tools/call"),
  params: Schema.Struct({ name: Schema.String }),
});

const servedRequest = /* @__PURE__ */ Effect.fn("web/memberMcpAliasedTool")(function* (
  request: Request,
) {
  const body = yield* Effect.promise(() =>
    request
      .clone()
      .json()
      .catch(() => undefined),
  );

  const call = Schema.decodeUnknownOption(aliasedCallSchema)(body);

  if (Option.isNone(call) || !isRecord(body) || !isRecord(body.params)) return request;
  const { name } = call.value.params;
  const aliased = ALIASED_MEMBER_MCP_TOOL.get(name);
  const sent = isRecord(body.params.arguments) ? body.params.arguments : {};
  const namesRepository = TASK_WRITES.has(name) && "repository" in sent;
  const renamed = name === MEMBER_MCP_TOOL.CREATE_MANAGER ? withSharedWithNamed(sent) : sent;

  if (aliased === undefined && !namesRepository && renamed === sent) return request;
  const served = aliased?.tool ?? name;
  const headers = new Headers(request.headers);
  headers.delete("content-length");

  if (headers.has(MCP_NAME_HEADER)) headers.set(MCP_NAME_HEADER, served);
  const { repository: _ignored, ...withoutRepository } = renamed;
  const kept = namesRepository ? withoutRepository : renamed;

  const params = { ...body.params, name: served, arguments: { ...kept, ...aliased?.arguments } };

  return new Request(request.url, {
    method: request.method,
    headers,
    body: JSON.stringify({ ...body, params }),
  });
});

const mcpEndpoint = /* @__PURE__ */ Effect.fn("web/memberMcpEndpoint")(function* (
  auth: MemberMcpAuth,
  agentSandbox: MemberMcpAgentSandbox,
  workspaces: WorkspaceSeams,
): Effect.fn.Return<
  HttpServerResponse.HttpServerResponse,
  never,
  HttpServerRequest.HttpServerRequest | MemberMcpRequestServices
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;
  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const crossOrigin = originValidationResponse(request, [...NO_ORIGINS]);

  if (crossOrigin !== undefined) return HttpServerResponse.raw(crossOrigin);
  const admitted = yield* admitMember(auth.verify, request);

  if (Result.isFailure(admitted)) return HttpServerResponse.raw(admitted.failure);

  const viewer = Viewer.cases.Member.make({ userId: admitted.success.userId });

  const member: AdmittedMemberValues = {
    ...admitted.success,
    baseURL: auth.baseURL,
    viewer,
    db: scopedDb(yield* Database).forMember(viewer.userId),
  };

  const renamed = yield* renamedToolAnswer(request);

  if (Option.isSome(renamed)) return HttpServerResponse.raw(renamed.value);

  const services = yield* Effect.context<MemberMcpRequestServices>();

  const handler = createMcpHandler(() =>
    memberMcpServer(services, agentSandbox, workspaces, member),
  );

  const served = yield* servedRequest(request);
  const answer = yield* Effect.promise(() => handler.fetch(served));

  return HttpServerResponse.raw(answer);
});

const metadataEndpoint = /* @__PURE__ */ Effect.fn("web/memberMcpMetadataEndpoint")(function* (
  auth: MemberMcpAuth,
) {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.GET) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const metadata = yield* Effect.orDie(Effect.tryPromise(auth.metadata));

  return HttpServerResponse.jsonUnsafe(metadata);
});

const metadataRoute = (auth: MemberMcpAuth) =>
  HttpRouter.add(ANY_METHOD, MEMBER_MCP_METADATA_ROUTE, hostedRefusing(metadataEndpoint(auth)));

export function memberMcpApp(
  auth: MemberMcpAuth,
  agentSandbox: MemberMcpAgentSandbox,
  workspaces: WorkspaceSeams,
): WebRoutes<MemberMcpRequestServices> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, MEMBER_MCP_PATH, mcpEndpoint(auth, agentSandbox, workspaces)),
    metadataRoute(auth),
    hostedNotFoundRoute,
  );
}

export function memberMcpMetadataApp(auth: MemberMcpAuth): WebRoutes<MemberMcpRequestServices> {
  return Layer.mergeAll(metadataRoute(auth), hostedNotFoundRoute);
}
