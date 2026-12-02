/**
 * agent-reach.ts -- the one rule for which coding agent a request reaches: the bearer's account, and an agent of a workspace it belongs to.
 *
 * Every route that names an agent by its id reads it through here, its
 * transcript, its controls, and its terminals alike, so who may reach an
 * agent is decided once. An id that is no UUID names no row, and another
 * workspace's agent reads as none at all.
 *
 * An agent that runs on its starter's own GitHub token is reached by the
 * members who see it (`@repo/database/models/workspace-store`), but steered,
 * given a shell, or started from by its starter alone (`controlsAgent`,
 * `startsFromAgent`), since all of that acts on GitHub as them. One on its
 * starter's own Mac is steered and given a shell by its starter alone, since
 * the Mac is theirs to drive, but started from by any member who reaches it:
 * the Start reads its session from the service and its work from the branch
 * it pushed, and runs nothing on the Mac but the stop a continue sends.
 *
 * An agent its starter's Claude, ChatGPT, or Google AI plan pays for is read
 * and forked by every member who reaches it, a fork running on the forker's
 * own payer, but written to (messaged, steered, continued, or stopped) by
 * those its plan's `PLAN_AGENT_WRITER_POLICY` admits (`admitsPlanWriter`):
 * every message reaches its agent through one steer (`steer.ts`), which
 * reads the payer its last launch recorded, and for a plan its starter alone
 * writes to, whether its next launch could spend that plan, so a teammate's
 * line, and one from an agent, automation, or wake a teammate started, is
 * refused there.
 */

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
import {
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentPayer,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { HARNESS_SPEC, planPayerOfHarness } from "@repo/features/harness-spec";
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

/** What resolves a request's bearer to the account it answers for. */
export interface AccountResolving {
  readonly resolveUserId: UserIdResolver;
}

/** The query name a rewrite moves the path's agent id into. */
const AGENT_ID_QUERY = "id";

/** Who an owner-only refusal names where the starter's account is gone. */
const UNNAMED_STARTER = "the member who started it";

/** An agent reached, the account that reached it, and its conversation targeted under the member who started it, whom it belongs to. */
export interface ReachedAgent {
  readonly userId: string;
  readonly agent: Agent;
  readonly target: ConversationTarget;
}

/**
 * The agent the path names, where the account may
 * read it (`readVisibleAgent`), its task included, or not found; its
 * conversation is targeted under the member who started it, which is whom
 * the conversation belongs to.
 */
export const reachedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountResolving,
  request: Request,
): Effect.fn.Return<ReachedAgent, HostedRefusal, DatabaseServices | Scope.Scope> {
  const agentId = yield* uuidOf(request, AGENT_ID_QUERY);
  const userId = yield* resolvedUserId(seams, request);

  return yield* reachedAgentById(userId, agentId);
});

/**
 * The agent an id names for an account already resolved, as `reachedAgent`
 * reads it, for a procedure whose path carries the id: an id that is no
 * UUID names no row, and is not found.
 */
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

/**
 * Whether the account may message the agent, open or use a shell in its
 * sandbox, or start an agent from it: any member who reaches it, but only
 * its starter for one that runs on the starter's own GitHub token, or on
 * the starter's own Mac, whose machine is theirs alone to drive.
 */
export function controlsAgent(
  userId: string,
  agent: Pick<Agent, "userId" | "githubAccess" | "machine">,
): boolean {
  if (agent.userId === userId) return true;

  return agent.githubAccess !== GITHUB_ACCESS.TOKEN && agent.machine !== AGENT_MACHINE.DEVICE;
}

/**
 * Whether the account may continue or fork the agent: any member who
 * reaches it, but only its starter for one that runs on the starter's own
 * GitHub token, whose work is copied on that token. One on its starter's own
 * Mac is started from by any member, unlike `controlsAgent`, since the Start
 * acts on nothing of the Mac's but the stop a continue sends.
 */
export function startsFromAgent(
  userId: string,
  agent: Pick<Agent, "userId" | "githubAccess">,
): boolean {
  return agent.userId === userId || agent.githubAccess !== GITHUB_ACCESS.TOKEN;
}

/** The name of the member who alone controls the agent, as a refusal says it: their name now, or who they were where their account is gone. */
export function agentStarterName(
  agent: Pick<Agent, "userId">,
): Effect.Effect<string, StoreFailure, DatabaseServices> {
  return Effect.map(
    readAccountNames([agent.userId]),
    (names) => names.get(agent.userId) ?? UNNAMED_STARTER,
  );
}

/**
 * Who may write to an agent its starter's plan pays for: message it, steer
 * it, continue it, or stop it. Everyone who reaches it still reads it and
 * forks it onto their own payer.
 *
 * - `STARTER`: its starter alone, and the agents its starter started, which
 *   act as the starter.
 * - `WORKSPACE`: any member who reaches it, as for an agent on any other payer.
 */
const PLAN_AGENT_WRITERS = {
  STARTER: "starter",
  WORKSPACE: "workspace",
} as const;

type PlanAgentWriters = (typeof PLAN_AGENT_WRITERS)[keyof typeof PLAN_AGENT_WRITERS];

/**
 * The switch: who writes to an agent each plan funds. The developer decided
 * "same as today" for a Claude or ChatGPT plan: any member who reaches it
 * messages, steers, continues, or stops it, billed to its starter's plan, as
 * with an agent on any other payer. A Google AI plan is its starter's alone
 * (Charles, Dec 1, 2026), so no other member spends it, nor an agent,
 * automation, or wake another member started. Changing one is its one line.
 */
const PLAN_AGENT_WRITER_POLICY: ReadonlyMap<AgentPayer, PlanAgentWriters> = new Map([
  [AGENT_PAYER.CLAUDE_SUBSCRIPTION, PLAN_AGENT_WRITERS.WORKSPACE],
  [AGENT_PAYER.CHATGPT_SUBSCRIPTION, PLAN_AGENT_WRITERS.WORKSPACE],
  [AGENT_PAYER.GEMINI_SUBSCRIPTION, PLAN_AGENT_WRITERS.STARTER],
]);

/** The harness a conversation's runtime names, none for the retired runtime. */
const RUNTIME_HARNESS: ReadonlyMap<string, Harness> = new Map(
  Object.values(RUNNER_HARNESS).map((harness) => [harness, harness]),
);

/**
 * The policy of the plan the agent's next launch could spend: its
 * starter's alone where its last launch recorded such a plan, or where the
 * plan its harness launches on is, and its starter keeps a subscription of
 * it, since each launch chooses its payer afresh (`turnPayerOf`): one that
 * fell back to a key, or that ran on another provider's plan before a
 * switch moved the agent to this harness (`switch.ts`), may be followed by
 * one on this plan; else the recorded plan's; none where no plan pays, as
 * for a local agent on its Mac's own login. Note that a plan open to every
 * member admits as any other payer does, so only a starter-only plan reads
 * the starter's credentials.
 */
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

/**
 * Whether the account may write to the agent: any member who reaches an
 * agent no plan could pay for (`planPolicyOf`); and for one a plan could,
 * those its plan's policy admits.
 */
export const writesToAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Pick<Agent, "userId">,
  routing: Pick<AgentRouting, "runtime" | "payer">,
): Effect.fn.Return<boolean, StoreFailure, DatabaseServices> {
  const policy = yield* planPolicyOf(agent, routing);

  return policy !== PLAN_AGENT_WRITERS.STARTER || agent.userId === userId;
});

/**
 * The account admitted to write to the agent (`writesToAgent`), its payer
 * read now, or refused as not permitted; an agent the account no longer
 * reaches is not found.
 */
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

/**
 * The account the line is handed to the agent under: the sender's, or a
 * Chief of Staff's own member's, since none but that member reads it, so
 * the steer's reads of it as the sender's would find no agent. Note that
 * the line is written in the agent's conversation, its member's, either way.
 */
export function handedAs(userId: string, target: Agent): string {
  return target.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? target.userId : userId;
}

/**
 * Whether the sender may write to an agent the line is handed to under
 * another account (`handedAs`): as a steer would ask it of the sender, its
 * GitHub token and Mac (`controlsAgent`) and the plan it runs on
 * (`writesToAgent`), the plan read as the agent's member, the sender being
 * unable to read the agent at all. So a teammate's message never spends a
 * plan that is its member's alone.
 */
export const senderWrites = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  target: Agent,
) {
  if (!controlsAgent(userId, target)) return false;
  const routing = yield* readAgentRouting(target.userId, target.id);

  return Option.isSome(routing) && (yield* writesToAgent(userId, target, routing.value));
});

/**
 * The account another agent's line into a Chief of Staff stands for, which
 * a send held under the Chief of Staff's member (`handedAs`) asks again as
 * it goes (`handedSenderWrites`): the sending agent's starter, where that is
 * not the member; none for any other line, which goes under its sender's
 * own account. Note that a sending agent since deleted stands for no account
 * at all, which no workspace holds, so its line is refused.
 */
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

/**
 * Whether the account a line handed under another stands for (`handedForOf`)
 * may still write to the agent: a member of its workspace, free to write to
 * it on its token, Mac, and the plan read now (`senderWrites`). The steer asks
 * it under the conversation's dispatch claim, so a switch to a plan its
 * member's alone that lands before the line goes refuses it.
 */
export const handedSenderWrites = /* @__PURE__ */ Effect.fnUntraced(function* (
  handedFor: string,
  target: Agent,
) {
  return (
    (yield* isWorkspaceMember(handedFor, target.organizationId)) &&
    (yield* senderWrites(handedFor, target))
  );
});
