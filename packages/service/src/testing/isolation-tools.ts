import { randomUUID } from "node:crypto";
import { Database } from "@repo/database/core/query";
import { scopedDb } from "@repo/database/core/scoped-db";
import { storeWriter } from "@repo/database/models/writer";
import { agentTable } from "@repo/database/schemas/agent";
import type { TestTenant } from "@repo/database/testing";
import { ACTION_RESULT_STATUS, type UnparsedWireValue, Viewer } from "@repo/wire";
import { eq } from "drizzle-orm";
import { Cause, type Context, Effect, Exit, Layer, Option, Schema } from "effect";
import { WorkspacePlugin } from "../accounts/workspace-create.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { SandboxDesktop } from "../agents/desktop/sandbox-desktop.js";
import { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import { callTool, isServedTool, offers } from "../agents/tool-catalog/catalog.js";
import { standingOf } from "../agents/tool-catalog/gates.js";
import { CallerConnection } from "../auth/caller-connection.js";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import { AdmittedMember } from "../member-mcp/admission.js";
import { PicturedAnswer } from "../member-mcp/shown-results.js";
import type { MemberMcpServices } from "../member-mcp/tool.js";
import { MEMBER_MCP_TOOLS } from "../member-mcp/tools.js";
import { noSandboxBrowserLayer } from "./agent-browser-fake.js";
import {
  type Answered,
  IsolationTenants,
  isolationServicesOf,
  type OpenCaller,
} from "./isolation-tenants.js";
import { MCP_CLIENT, MEMBER_MCP_AGENT_SANDBOX, MEMBER_MCP_TEST } from "./member-mcp-auth.js";

export const MEMBER_TOOLS = "memberTools";

export const AGENT_TOOLS = "agentTools";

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

const NO_MACHINE = Layer.mergeAll(
  noSandboxBrowserLayer,
  Layer.mock(AgentSandbox)({}),
  Layer.mock(SandboxDesktop)({}),
);

const statusOfEvery = (answers: readonly Answered[]) => {
  const statuses = answers.map(({ status }) => status);

  if (statuses.includes(HOSTED_HTTP_STATUS.INTERNAL_ERROR))
    return HOSTED_HTTP_STATUS.INTERNAL_ERROR;

  return statuses.includes(HOSTED_HTTP_STATUS.OK)
    ? HOSTED_HTTP_STATUS.OK
    : HOSTED_HTTP_STATUS.FORBIDDEN;
};

export const openAgentToolCaller: OpenCaller = Effect.gen(function* () {
  const services = Layer.merge(yield* isolationServicesOf({ now: true }), NO_MACHINE);
  const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
  const db = yield* Database;

  return ({ userId }: TestTenant, [, name]: readonly [string, string], input: UnparsedWireValue) =>
    Effect.gen(function* () {
      if (!isServedTool(name)) return yield* Effect.die(`no agent tool is named ${name}`);

      const agents = yield* Effect.orDie(
        db
          .select({ conversationId: agentTable.conversationId })
          .from(agentTable)
          .where(eq(agentTable.userId, userId)),
      );

      const answers: Answered[] = [];

      for (const { conversationId } of agents) {
        const admitted = {
          caller: userId,
          target: { userId, conversationId },
          runtimeSessionId: undefined,
          timeZone: undefined,
        };

        if (!offers(yield* Effect.orDie(standingOf(admitted)), name)) continue;

        const answered = yield* Effect.exit(
          callTool(admitted, name, input, {
            sandbox: () => Promise.reject(new Error("no sandbox runs")),
            callKey: Effect.succeed(randomUUID()),
            seams: { writer: () => Effect.succeed(writer) },
          }),
        );

        answers.push(
          Exit.isFailure(answered)
            ? answeredOf(answered)
            : {
                status: answered.value.isError
                  ? HOSTED_HTTP_STATUS.FORBIDDEN
                  : HOSTED_HTTP_STATUS.OK,
                text: JSON.stringify(answered.value.content),
              },
        );
      }

      return { status: statusOfEvery(answers), text: answers.map(({ text }) => text).join("\n") };
    }).pipe(Effect.provide(services));
});
