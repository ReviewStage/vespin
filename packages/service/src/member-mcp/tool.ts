import { randomUUID } from "node:crypto";
import type { ToolAnnotations } from "@modelcontextprotocol/server";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { taskIdOfNumber } from "@repo/database/models/task-number-store";
import { readTaskWorkspace } from "@repo/database/models/task-store";
import { listWorkspaces } from "@repo/database/models/workspace-store";
import { storeWriter } from "@repo/database/models/writer";
import { cliTaskRefOf } from "@repo/features/cli-task-ref";
import { MEMBER_MCP_TOOL, type MemberMcpToolName } from "@repo/features/member-mcp-tool";
import { type TaskKeyParts, taskKeyPrefix } from "@repo/features/workspace-key";
import { WORKSPACE_BOUNDS, type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import type { WorkspaceExperiment } from "@repo/settings";
import { describeWire, type StandardSchemaWithJson } from "@repo/wire/effect";
import { Array as Arr, Effect, Option, Predicate, Result, Schema } from "effect";
import type { HttpClient } from "effect/http";
import type { WorkspacePlugin } from "../accounts/workspace-create.js";
import {
  AGENT_CALLER,
  type AgentCall,
  type AgentReadCall,
  agentToolRejected,
  callerUserId,
} from "../agents/agent-tools.js";
import type { AgentBrowser } from "../agents/browser/agent-browser.js";
import { productionSummaryModel } from "../agents/coder-host/replay-summary.js";
import { sessionsRouter } from "../agents/coder-host/runtime-sessions.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import {
  TASK_REF_INPUT,
  TASK_REF_MISS,
  taskIdOfInput,
  taskRefRefusal,
} from "../agents/task-ref.js";
import type { AgentSandbox } from "../agents/terminal/agent-sandbox.js";
import type { WireRecord } from "../core.js";
import { HostedEnvironment } from "../environment.js";
import type { GitHubApp } from "../github/github-app.js";
import type { PullRequestLinks } from "../github/pull-request-links.js";
import type { IntegrationConnect } from "../integrations/integration-connect.js";
import type { PageLinks } from "../pages/page-links.js";
import type { ModelCatalog } from "../providers/model-catalog.js";
import type { SlackApp } from "../slack/slack-app.js";
import type { SlackBot } from "../slack/slack-bot.js";
import type { LinearApp } from "../triggers/linear/linear-app-config.js";
import type { SentryApp } from "../triggers/sentry/sentry-app-config.js";
import { ACROSS_WORKSPACES_BOUNDS } from "./across-workspaces.js";
import { AdmittedMember, type AdmittedMemberValues } from "./admission.js";
import { listedSchemaOf } from "./listed-schema.js";

export type MemberMcpServices =
  | SandboxRegistry
  | WorkspacePlugin
  | AgentSandbox
  | AgentBrowser
  | PageLinks
  | DatabaseServices
  | HttpClient.HttpClient
  | GitHubApp
  | PullRequestLinks
  | ModelCatalog
  | HostedEnvironment
  | LinearApp
  | SentryApp
  | IntegrationConnect
  | SlackBot
  | SlackApp
  | AdmittedMember;

type MemberMcpToolInput = Schema.Top & Schema.ConstraintDecoder<unknown>;

export type MemberMcpToolResult = object;

export interface MemberMcpTool<Input extends MemberMcpToolInput = MemberMcpToolInput> {
  readonly name: MemberMcpToolName;
  readonly description: string;
  readonly input: Input;
  readonly annotations: ToolAnnotations;
  readonly inputSchema: StandardSchemaWithJson<Input>;
  run(input: Input["Type"]): Effect.Effect<MemberMcpToolResult, StoreFailure, MemberMcpServices>;
  readonly experiment?: WorkspaceExperiment;
  readonly needsPreviewLinks?: true;
}

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true };

export const MEMBER_WORKSPACE_REFUSAL = {
  NONE: "Not run: the member belongs to no workspace yet.",
  UNKNOWN: (choices: string) =>
    `Not run: the member belongs to no workspace of that slug; name one of theirs in workspace ` +
    `by the slug ${MEMBER_MCP_TOOL.LIST_WORKSPACES} answered: ${choices}.`,
  MISSING: (mode: string) =>
    `Not run: ${mode} names its workspace, so pass workspace by the slug ` +
    `${MEMBER_MCP_TOOL.LIST_WORKSPACES} answered.`,
} as const;

export function memberMcpTool<Input extends MemberMcpToolInput>(
  tool: Omit<MemberMcpTool<Input>, "inputSchema">,
): MemberMcpTool<Input> {
  return { ...tool, inputSchema: listedSchemaOf(tool.input) };
}

export function memberCaller(member: AdmittedMemberValues, workspaceId: string): AgentReadCall {
  return {
    caller: {
      kind: AGENT_CALLER.MEMBER,
      userId: member.userId,
      workspaceId,
      clientId: member.clientId,
    },
  };
}

export const listedWorkspace = (userId: string, slug: string) =>
  Effect.map(listWorkspaces(userId), (workspaces): Result.Result<string, string> => {
    if (workspaces.length === 0) return Result.fail(MEMBER_WORKSPACE_REFUSAL.NONE);
    const named = workspaceOfSlug(workspaces, slug);
    const choices = workspaces.map((one) => `${one.slug ?? one.id} (${one.name})`).join(", ");

    return named === undefined
      ? Result.fail(MEMBER_WORKSPACE_REFUSAL.UNKNOWN(choices))
      : Result.succeed(named.id);
  });

export const inListedWorkspace = <A, E, R>(
  slug: string,
  run: (member: AdmittedMemberValues, workspaceId: string) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;
    const workspace = yield* listedWorkspace(member.userId, slug);

    if (Result.isFailure(workspace)) return agentToolRejected(workspace.failure);

    return yield* run(member, workspace.success);
  });

export const listAsMember = <R>(
  slug: string,
  read: (call: AgentReadCall) => Effect.Effect<WireRecord, never, R>,
) => inListedWorkspace(slug, (member, workspaceId) => read(memberCaller(member, workspaceId)));

export const asMemberInWorkspace = (
  slug: string,
  run: (userId: string, workspaceId: string) => Effect.Effect<object, never, MemberMcpServices>,
) => inListedWorkspace(slug, (member, workspaceId) => run(member.userId, workspaceId));

export const readAsMember = <R, RRead, A extends object = WireRecord>(
  workspaceOf: (userId: string) => Effect.Effect<Option.Option<string>, StoreFailure, R>,
  refusal: string | WireRecord,
  read: (call: AgentReadCall) => Effect.Effect<A, never, RRead>,
) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;
    const workspace = yield* workspaceOf(member.userId);

    if (Option.isNone(workspace)) {
      return Predicate.isString(refusal) ? agentToolRejected(refusal) : refusal;
    }

    return yield* read(memberCaller(member, workspace.value));
  });

export interface MemberTaskNamed {
  readonly workspace?: string | undefined;
  readonly taskId: string;
}

export interface MemberTaskWords {
  readonly opening: string;
  readonly noTask: string;
}

const TASK_KEY_REFUSAL = {
  NUMBER_ALONE: (opening: string) =>
    `${opening}: a number alone names a task in no one workspace, so write its key whole, such ` +
    `as ACME-42, name its workspace in workspace by the slug ${MEMBER_MCP_TOOL.LIST_WORKSPACES} ` +
    `answered, or name the task in taskId by the id ${MEMBER_MCP_TOOL.LIST_TASKS} answered.`,
  NO_WORKSPACE: (opening: string, prefix: string, choices: string) =>
    `${opening}: keys opening with ${prefix}- name no workspace of the member's; ` +
    `${MEMBER_MCP_TOOL.LIST_WORKSPACES} names them, and their keys open with: ${choices}.`,
  SEVERAL: (opening: string, key: string, choices: string) =>
    `${opening}: ${key} names a task in more than one of the member's workspaces (${choices}); ` +
    "name the one meant in workspace by its slug, or the task in taskId by the id " +
    `${MEMBER_MCP_TOOL.LIST_TASKS} answered.`,
} as const;

const workspaceKeyChoice = (one: Workspace) =>
  `${one.slug ?? one.id} (${one.name}): ${taskKeyPrefix(one.name)}-`;

const keyedTaskId = (userId: string, key: TaskKeyParts, words: MemberTaskWords) =>
  Effect.gen(function* () {
    if (key.prefix === undefined) return Result.fail(TASK_KEY_REFUSAL.NUMBER_ALONE(words.opening));
    const prefix = key.prefix.toLocaleUpperCase();
    const workspaces = yield* listWorkspaces(userId);
    const keyed = workspaces.filter((one) => taskKeyPrefix(one.name) === prefix);

    if (keyed.length === 0) {
      const choices = workspaces.map(workspaceKeyChoice).join(", ");

      return Result.fail(TASK_KEY_REFUSAL.NO_WORKSPACE(words.opening, prefix, choices));
    }

    const found = yield* Effect.forEach(keyed, (one) =>
      Effect.map(
        Effect.flatMap(memberDb(userId), (db) => taskIdOfNumber(db, one.id, key.number)),
        Option.map((taskId) => ({ one, taskId })),
      ),
    );

    const held = Arr.getSomes(found);
    const [only] = held;

    if (only === undefined) return Result.fail(words.noTask);

    if (held.length > 1) {
      const choices = held.map(({ one }) => workspaceKeyChoice(one)).join(", ");

      return Result.fail(
        TASK_KEY_REFUSAL.SEVERAL(words.opening, `${prefix}-${key.number}`, choices),
      );
    }

    return Result.succeed(only.taskId);
  });

const memberTaskOf = (userId: string, named: MemberTaskNamed, words: MemberTaskWords) =>
  Effect.gen(function* () {
    const ref = cliTaskRefOf(named.taskId);

    if (ref === undefined) {
      return Result.fail(
        taskRefRefusal(words.opening, "taskId", { kind: TASK_REF_MISS.UNREADABLE }),
      );
    }

    const listed =
      named.workspace === undefined
        ? Result.succeed(undefined)
        : yield* listedWorkspace(userId, named.workspace);

    if (Result.isFailure(listed)) return Result.fail(listed.failure);

    const taskId =
      "id" in ref
        ? Result.succeed(ref.id)
        : listed.success === undefined
          ? yield* keyedTaskId(userId, ref, words)
          : yield* taskIdOfInput(
              userId,
              listed.success,
              { opening: words.opening, field: "taskId" },
              named.taskId,
            );

    if (Result.isFailure(taskId)) return Result.fail(taskId.failure);
    const holding = yield* readTaskWorkspace(yield* memberDb(userId), taskId.success);

    if (
      Option.isNone(holding) ||
      (listed.success !== undefined && holding.value !== listed.success)
    ) {
      return Result.fail(words.noTask);
    }

    return Result.succeed({ taskId: taskId.success, workspaceId: holding.value });
  });

export const onMemberTask = <E, R>(
  named: MemberTaskNamed,
  words: MemberTaskWords,
  read: (call: AgentReadCall, taskId: string) => Effect.Effect<WireRecord, E, R>,
) =>
  Effect.gen(function* () {
    const member = yield* AdmittedMember;
    const task = yield* memberTaskOf(member.userId, named, words);

    if (Result.isFailure(task)) return agentToolRejected(task.failure);

    return yield* read(memberCaller(member, task.success.workspaceId), task.success.taskId);
  });

export const WORKSPACE_SLUG = Schema.String.check(
  Schema.isNonEmpty(),
  Schema.isMaxLength(WORKSPACE_BOUNDS.MAX_SLUG_CHARS),
);

export const TASK_WORKSPACE_INPUT = Schema.optionalKey(
  describeWire(WORKSPACE_SLUG, "The slug of the workspace that must hold the task; optional."),
);

export const memberTaskInput = (whose: string) =>
  describeWire(
    TASK_REF_INPUT,
    `${whose}, by the id ${MEMBER_MCP_TOOL.LIST_TASKS} answered, or by its key, such as ACME-42, ` +
      "whose prefix names its workspace.",
  );

export const WORKSPACE_INPUT = describeWire(WORKSPACE_SLUG, "The workspace's slug.");

export const ACROSS_WORKSPACES_REFUSAL = {
  OFFSET:
    "Not run: offset pages one workspace's list, so name that workspace in workspace by the " +
    "slug its group answered, with the nextOffset that group answered.",
} as const;

export const ACROSS_WORKSPACES_INPUT = Schema.optionalKey(
  describeWire(
    WORKSPACE_SLUG,
    "The workspace's slug; leave it out to list every workspace the member belongs to in " +
      "one answer.",
  ),
);

export const acrossWorkspacesWords = (rows: string) =>
  "Leave workspace out to list every workspace the member belongs to in one answer: " +
  `workspaces, one group each in the order ${MEMBER_MCP_TOOL.LIST_WORKSPACES} answers them, ` +
  "each naming its workspace (id, slug, name, keyPrefix) beside that workspace's own list, at " +
  `most ${ACROSS_WORKSPACES_BOUNDS.GROUP_ROWS} ${rows} a group, with nextOffset where more ` +
  "stand, which offset reads on by with that workspace named; once the answer passes about " +
  `${ACROSS_WORKSPACES_BOUNDS.ANSWER_CHARS} characters, each group left answers cut instead, ` +
  "to list by naming its workspace, and omittedWorkspaces counts those past even that, which " +
  `${MEMBER_MCP_TOOL.LIST_WORKSPACES} names.`;

export const ADDITIVE: ToolAnnotations = { readOnlyHint: false, destructiveHint: false };

export const IDEMPOTENT_CHANGE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
};

export const DESTRUCTIVE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
};

const MEMBER_WRITER = storeWriter({ tools: CODER_TOOL_SET });

const memberWriteCall = (read: AgentReadCall) =>
  Effect.gen(function* () {
    const agentSessionsAs = yield* sessionsRouter;
    const environment = yield* HostedEnvironment;

    const call: AgentCall = {
      ...read,
      agentSessions: agentSessionsAs(callerUserId(read.caller)),
      agentSessionsAs,
      writer: MEMBER_WRITER,
      clientKey: randomUUID(),
      summaryModel: (owner, workspaceId, chosen, effort) =>
        productionSummaryModel(owner, workspaceId, chosen, effort).pipe(
          Effect.provideService(HostedEnvironment, environment),
        ),
    };

    return call;
  });

export const listWriteAsMember = <R>(
  slug: string,
  write: (call: AgentCall) => Effect.Effect<WireRecord, never, R>,
) => listAsMember(slug, (read) => Effect.flatMap(memberWriteCall(read), write));

export const writeAsMember = <R, RWrite>(
  workspaceOf: (userId: string) => Effect.Effect<Option.Option<string>, StoreFailure, R>,
  refusal: string | WireRecord,
  write: (call: AgentCall) => Effect.Effect<WireRecord, never, RWrite>,
) => readAsMember(workspaceOf, refusal, (read) => Effect.flatMap(memberWriteCall(read), write));

export const writeOnMemberTask = <R>(
  named: MemberTaskNamed,
  words: MemberTaskWords,
  write: (call: AgentCall, taskId: string) => Effect.Effect<WireRecord, never, R>,
) =>
  onMemberTask(named, words, (read, taskId) =>
    Effect.flatMap(memberWriteCall(read), (call) => write(call, taskId)),
  );
