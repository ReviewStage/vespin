import { type Harness, RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  type AgentRouting,
  readAgentRouting,
  readAgentStarter,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import { listAccountProviderKeyRows } from "@repo/database/models/provider-key-store";
import { isWorkspaceMember, readAccountNames } from "@repo/database/models/workspace-store";
import type { ConversationTarget, LineSender } from "@repo/database/models/writer";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { AGENT_PAYER, type AgentPayer, MANAGER_ROLE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC, planPayerOfHarness } from "@repo/features/harness-spec";
import { controlsQueue } from "@repo/features/task-agents-model";
import { Effect, Option, type Scope } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
  pathUuid,
  resolvedUserId,
  type UserIdResolver,
  uuidOf,
} from "../http/http-effect.js";

export interface AccountResolving {
  readonly resolveUserId: UserIdResolver;
}

const AGENT_ID_QUERY = "id";

const UNNAMED_STARTER = "the member who started it";

export interface ReachedAgent {
  readonly userId: string;
  readonly agent: Agent;
  readonly target: ConversationTarget;
}

export const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountResolving,
  request: Request,
): Effect.fn.Return<ReachedAgent, HostedRefusal, DatabaseServices | Scope.Scope> {
  const agentId = yield* uuidOf(request, AGENT_ID_QUERY);
  const userId = yield* resolvedUserId(seams, request);

  return yield* reachedAgentById(userId, agentId);
});

export const reachedAgentById = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  id: string,
): Effect.fn.Return<ReachedAgent, HostedRefusal, DatabaseServices> {
  const agent = yield* hostedStoreOrUnavailable(readVisibleAgent(userId, yield* pathUuid(id)));

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return {
    userId,
    agent: agent.value,
    target: { userId: agent.value.userId, conversationId: agent.value.conversationId },
  };
});

export function controlsAgent(
  userId: string,
  agent: Pick<Agent, "userId" | "githubAccess" | "machine">,
): boolean {
  return controlsQueue(
    { starterId: agent.userId, machine: agent.machine, githubAccess: agent.githubAccess },
    userId,
  );
}

export function startsFromAgent(
  userId: string,
  agent: Pick<Agent, "userId" | "githubAccess">,
): boolean {
  return agent.userId === userId || agent.githubAccess !== GITHUB_ACCESS.TOKEN;
}

export function agentStarterName(
  agent: Pick<Agent, "userId">,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    readAccountNames([agent.userId]),
    (names) => names.get(agent.userId) ?? UNNAMED_STARTER,
  );
}

const PLAN_AGENT_WRITERS = {
  STARTER: "starter",
  WORKSPACE: "workspace",
} as const;

type PlanAgentWriters = (typeof PLAN_AGENT_WRITERS)[keyof typeof PLAN_AGENT_WRITERS];

const PLAN_AGENT_WRITER_POLICY: ReadonlyMap<AgentPayer, PlanAgentWriters> = new Map([
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION, PLAN_AGENT_WRITERS.WORKSPACE],
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION, PLAN_AGENT_WRITERS.WORKSPACE],
  [AGENT_PAYER.GEMINI_SUBSCRIPTION, PLAN_AGENT_WRITERS.STARTER],
]);

const RUNTIME_HARNESS: ReadonlyMap<string, Harness> = new Map(
  Object.values(RUNNER_HARNESS).map((harness) => [harness, harness]),
);

const planPolicyOf = Effect.fnUntraced(function* (
  agent: Pick<Agent, "userId">,
  routing: Pick<AgentRouting, "runtime" | "payer">,
): Effect.fn.Return<PlanAgentWriters | undefined, StoreFailure, DatabaseServices> {
  const { payer } = routing;
  const recorded = payer === null ? undefined : PLAN_AGENT_WRITER_POLICY.get(payer);

  if (recorded === PLAN_AGENT_WRITERS.STARTER || payer === AGENT_PAYER.MAC_SIGN_IN) return recorded;
  const harness = RUNTIME_HARNESS.get(routing.runtime);
  const plan = harness === undefined ? undefined : HARNESS_SPEC[harness].plan;

  if (harness === undefined || plan === undefined) return recorded;
  const policy = PLAN_AGENT_WRITER_POLICY.get(planPayerOfHarness(harness));

  if (policy !== PLAN_AGENT_WRITERS.STARTER) return recorded;
  const rows = yield* listAccountProviderKeyRows(agent.userId);

  return rows.some((row) => row.kind === plan) ? policy : recorded;
});

export const writesToAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "userId">,
  routing: Pick<AgentRouting, "runtime" | "payer">,
): Effect.fn.Return<boolean, StoreFailure, DatabaseServices> {
  const policy = yield* planPolicyOf(agent, routing);

  return policy !== PLAN_AGENT_WRITERS.STARTER || agent.userId === userId;
});

export const admitsPlanWriter = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "id" | "userId">,
): Effect.fn.Return<void, HostedRefusal, DatabaseServices> {
  const routing = yield* hostedStoreOrUnavailable(readAgentRouting(userId, agent.id));

  if (Option.isNone(routing)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  if (!(yield* hostedStoreOrUnavailable(writesToAgent(userId, agent, routing.value)))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);
  }
});

export function handedAs(userId: string, target: Agent): string {
  return target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? target.userId : userId;
}

export const senderWrites = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  target: Agent,
) {
  if (!controlsAgent(userId, target)) return false;
  const routing = yield* readAgentRouting(target.userId, target.id);

  return Option.isSome(routing) && (yield* writesToAgent(userId, target, routing.value));
});

export const handedForOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  target: Agent,
  sender: LineSender | undefined,
) {
  if (target.managerRole !== MANAGER_ROLE.CHIEF_OF_STAFF || sender?.kind !== MESSAGE_SENDER.AGENT) {
    return Option.none<string>();
  }

  const starter = yield* readAgentStarter(sender.agentId);

  if (Option.isSome(starter) && starter.value === target.userId) return Option.none<string>();

  return Option.some(Option.getOrElse(starter, () => ""));
});

export const handedSenderWrites = /* @__PURE__ */ Effect.fnUntraced(function* (
  handedFor: string,
  target: Agent,
) {
  return (
    (yield* isWorkspaceMember(handedFor, target.organizationId)) &&
    (yield* senderWrites(handedFor, target))
  );
});
