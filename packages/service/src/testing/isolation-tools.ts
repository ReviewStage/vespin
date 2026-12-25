import { Database } from "@repo/database/core/query";
import { scopedDb } from "@repo/database/core/scoped-db";
import type { TestTenant } from "@repo/database/testing";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, Viewer } from "@repo/wire";
import { Cause, type Context, Effect, Exit, Layer, Option, Schema } from "effect";
import { WorkspacePlugin } from "../accounts/workspace-create.js";
import { CallerConnection } from "../auth/caller-connection.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { AdmittedMember } from "../member-mcp/admission.js";
import { PicturedAnswer } from "../member-mcp/shown-results.js";
import type { MemberMcpServices } from "../member-mcp/tool.js";
import { MEMBER_MCP_TOOLS } from "../member-mcp/tools.js";
import {
  type Answered,
  IsolationTenants,
  isolationServicesOf,
  type OpenCaller,
} from "./isolation-tenants.js";
import { MCP_CLIENT, MEMBER_MCP_AGENT_SANDBOX, MEMBER_MCP_TEST } from "./member-mcp-auth.js";

export const MEMBER_TOOLS = "memberTools";

const TOOLS = new Map(MEMBER_MCP_TOOLS.map((tool) => [String(tool.name), tool]));

const isRefusal = Schema.is(
  Schema.Struct({ status: Schema.Literal(ACTION_RESULT_STATUS.REJECTED) }),
);

const answeredOf = (exit: Exit.Exit<object, unknown>): Answered => {
  if (Exit.isFailure(exit)) {
    return { status: HOSTED_HTTP_STATUS.INTERNAL_ERROR, text: Cause.pretty(exit.cause) };
  }

  const answer = exit.value instanceof PicturedAnswer ? exit.value.answer : exit.value;

  return {
    status: isRefusal(answer) ? HOSTED_HTTP_STATUS.FORBIDDEN : HOSTED_HTTP_STATUS.OK,
    text: JSON.stringify(answer),
  };
};

export const openToolCaller: OpenCaller = Effect.gen(function* () {
  const { plugin } = yield* IsolationTenants;
  const held = { now: false };
  const services = yield* isolationServicesOf(held);
  const db = yield* Database;

  return ({ userId }: TestTenant, [, name]: readonly [string, string], input: UnparsedWireValue) =>
    Effect.gen(function* () {
      const tool = TOOLS.get(name);

      if (tool === undefined) return yield* Effect.die(`no member tool is named ${name}`);
      const viewer = Viewer.cases.Member.make({ userId });
      const clientId = MCP_CLIENT.id;
      held.now = tool.annotations.readOnlyHint === true;

      const member = Layer.mergeAll(
        Layer.succeed(AdmittedMember, {
          userId,
          clientId,
          baseURL: MEMBER_MCP_TEST.ORIGIN,
          viewer,
          db: scopedDb(db).forMember(userId),
        }),
        Layer.succeed(CallerConnection, { connection: Option.some({ userId, clientId }) }),
        Layer.succeed(WorkspacePlugin, plugin.seams),
      );

      // SAFETY: a tool that yields a service this rig leaves out dies, which fails its test.
      const context = (yield* Effect.context<never>().pipe(
        Effect.provide(
          Layer.mergeAll(member, MEMBER_MCP_AGENT_SANDBOX).pipe(Layer.provideMerge(services)),
        ),
      )) as Context.Context<MemberMcpServices>;

      const answer = Effect.flatMap(Schema.decodeUnknownEffect(tool.input)(input), (asked) =>
        tool.run(asked),
      );

      return answeredOf(yield* Effect.exit(Effect.provideContext(answer, context)));
    }).pipe(Effect.scoped);
});
