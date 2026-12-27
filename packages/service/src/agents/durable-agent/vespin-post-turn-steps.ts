import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readAgentOfConversation } from "@repo/database/models/agent-store";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { POST_TURN_POLICY, type PostTurnStep, RetryableError } from "@repo/durable-agent";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Cause, Context, Effect, Exit, Option } from "effect";
import type { HttpClient } from "effect/http";
import { SqlClient } from "effect/sql";
import { reconsiderRunArchiveAfterTurn } from "../../automations/run-archive.js";
import { recordRunOutcomeAfterTurn } from "../../automations/run-failures.js";
import type { HostedEnvironment } from "../../environment.js";
import { turnEndCounted } from "../../events/server-events.js";
import type { GitHubApp } from "../../github/github-app.js";
import { postTurnToGitHub } from "../../github/github-mentions.js";
import { ApnsSender } from "../../push/apns.js";
import { pushSettledTurn } from "../../push/inbox-pushes.js";
import { refreshLiveActivitiesOfTurn } from "../../push/live-activities.js";
import { postTurnToSlack } from "../../slack/slack-agent-starts.js";
import type { SlackBot } from "../../slack/slack-bot.js";
import { settleTaskAfterTurn } from "../../tasks/task-finish.js";
import { chiefOfStaffRoundsMoved } from "../chief-of-staff-round-clock.js";
import { queueAfterSettle } from "../coder-host/agent-queue.js";
import { routedSessions } from "../coder-host/runtime-sessions.js";
import { reportToStarter } from "../coder-host/starter-report.js";
import { waitedTurnsResumed } from "../coder-host/steer.js";
import { agentAfterPendingSwitch } from "../coder-host/switch.js";

export type SettledTurnReach =
  | HttpClient.HttpClient
  | GitHubApp
  | HostedEnvironment
  | SlackBot
  | SandboxRegistry;

type Apns = Option.Option<ApnsSender["Service"]>;

export type SettledTurnAgentRead = (
  turn: SettledAgentTurn,
) => Effect.Effect<Option.Option<Agent>, StoreFailure, DatabaseServices>;

export const agentOfConversation: SettledTurnAgentRead = (turn) =>
  readAgentOfConversation(turn.userId, turn.conversationId);

const withApns = <E>(
  apns: Apns,
  work: Effect.Effect<void, E, DatabaseServices | ApnsSender>,
): Effect.Effect<void, E, DatabaseServices> =>
  Option.match(apns, {
    onNone: () => Effect.void,
    onSome: (sender) => work.pipe(Effect.provideService(ApnsSender, sender)),
  });

export const settledTurnChain = {
  count: turnEndCounted,
  liveActivity: (turn: SettledAgentTurn, apns: Apns) =>
    withApns(apns, refreshLiveActivitiesOfTurn(turn)),
  starterReport: (turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
    reportToStarter(routedSessions, turn, agent),
  slackPost: postTurnToSlack,
  gitHubPost: postTurnToGitHub,
  push: (turn: SettledAgentTurn, agent: Option.Option<Agent>, apns: Apns) =>
    withApns(apns, pushSettledTurn(turn, agent)),
  archiveReconsider: (_turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
    reconsiderRunArchiveAfterTurn(agent),
  taskArchive: (_turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
    Option.isNone(agent) || agent.value.taskId === null
      ? Effect.void
      : settleTaskAfterTurn(agent.value.userId, agent.value.taskId, agent.value.id),
  runOutcome: recordRunOutcomeAfterTurn,
  chiefOfStaffRounds: (_turn: SettledAgentTurn, agent: Option.Option<Agent>) =>
    Option.isNone(agent) || agent.value.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF
      ? Effect.void
      : chiefOfStaffRoundsMoved(agent.value.userId),
  queueAfterSettle: (turn: SettledAgentTurn) =>
    queueAfterSettle(turn, (ended) => agentAfterPendingSwitch(ended, waitedTurnsResumed)),
} as const;

export const VESPIN_POST_TURN_STEP = {
  COUNT: "count",
  LIVE_ACTIVITY: "live-activity",
  STARTER_REPORT: "starter-report",
  SLACK_POST: "slack-post",
  PUSH: "push",
  ARCHIVE_RECONSIDER: "archive-reconsider",
  TASK_ARCHIVE: "task-archive",
  RUN_OUTCOME: "run-outcome",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
  QUEUE_AFTER_SETTLE: "queue-after-settle",
  GITHUB_POST: "github-post",
} as const;

type StepWork = Effect.Effect<void, unknown, DatabaseServices | SettledTurnReach>;

const stepFailure = (cause: Cause.Cause<unknown>): Error => {
  const error = Cause.findErrorOption(cause);

  if (Option.isSome(error) && error.value instanceof RetryableError) return error.value;

  return new Error(`a settled turn's step failed: ${Cause.pretty(cause)}`);
};

export const vespinPostTurnSteps = Effect.fnUntraced(function* (
  agentOf: SettledTurnAgentRead = agentOfConversation,
) {
  const client = yield* SqlClient.SqlClient;

  const context = Context.omit(client.transactionService)(
    yield* Effect.context<DatabaseServices | SettledTurnReach>(),
  );

  const apns = yield* Effect.serviceOption(ApnsSender);

  const run = async (work: StepWork): Promise<void> => {
    const exit = await Effect.runPromiseExit(Effect.provideContext(work, context));

    if (Exit.isFailure(exit)) throw stepFailure(exit.cause);
  };

  const agentRead = (turn: SettledAgentTurn) =>
    agentOf(turn).pipe(
      Effect.mapError(
        (failure) => new RetryableError("a settled turn's agent read failed", { cause: failure }),
      ),
    );

  const withAgent =
    (
      work: (
        turn: SettledAgentTurn,
        agent: Option.Option<Agent>,
      ) => Effect.Effect<void, StoreFailure, DatabaseServices | SettledTurnReach>,
    ) =>
    (turn: SettledAgentTurn) =>
      run(Effect.flatMap(agentRead(turn), (agent) => work(turn, agent)));

  const steps: readonly PostTurnStep<SettledAgentTurn>[] = [
    {
      name: VESPIN_POST_TURN_STEP.COUNT,
      policy: POST_TURN_POLICY.ONCE,
      run: (turn) => run(settledTurnChain.count(turn)),
    },
    {
      name: VESPIN_POST_TURN_STEP.LIVE_ACTIVITY,
      policy: POST_TURN_POLICY.SAFE,
      run: (turn) => run(settledTurnChain.liveActivity(turn, apns)),
    },
    {
      name: VESPIN_POST_TURN_STEP.STARTER_REPORT,
      policy: POST_TURN_POLICY.SAFE,
      run: withAgent(settledTurnChain.starterReport),
    },
    {
      name: VESPIN_POST_TURN_STEP.SLACK_POST,
      policy: POST_TURN_POLICY.ONCE,
      run: withAgent(settledTurnChain.slackPost),
    },
    {
      name: VESPIN_POST_TURN_STEP.PUSH,
      policy: POST_TURN_POLICY.ONCE,
      run: withAgent((turn, agent) => settledTurnChain.push(turn, agent, apns)),
    },
    {
      name: VESPIN_POST_TURN_STEP.ARCHIVE_RECONSIDER,
      policy: POST_TURN_POLICY.SAFE,
      run: withAgent(settledTurnChain.archiveReconsider),
    },
    {
      name: VESPIN_POST_TURN_STEP.TASK_ARCHIVE,
      policy: POST_TURN_POLICY.SAFE,
      run: withAgent(settledTurnChain.taskArchive),
    },
    {
      name: VESPIN_POST_TURN_STEP.RUN_OUTCOME,
      policy: POST_TURN_POLICY.SAFE,
      run: withAgent(settledTurnChain.runOutcome),
    },
    {
      name: VESPIN_POST_TURN_STEP.CHIEF_OF_STAFF_ROUNDS,
      policy: POST_TURN_POLICY.SAFE,
      run: withAgent(settledTurnChain.chiefOfStaffRounds),
    },
    {
      name: VESPIN_POST_TURN_STEP.QUEUE_AFTER_SETTLE,
      policy: POST_TURN_POLICY.SAFE,
      inlineFastPath: true,
      run: (turn) => run(settledTurnChain.queueAfterSettle(turn)),
    },
    {
      name: VESPIN_POST_TURN_STEP.GITHUB_POST,
      policy: POST_TURN_POLICY.ONCE,
      run: withAgent(settledTurnChain.gitHubPost),
    },
  ];

  return steps;
});
