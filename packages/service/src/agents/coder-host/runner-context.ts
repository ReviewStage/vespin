import type {
  AgyToolListing,
  InputLine,
  IntegrationServer,
  RunnerConfig,
} from "@repo/agent-runner/protocol";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  latestTurnOfReached,
  readAgent,
  readAgentOfConversation,
  recordAgentFallback,
} from "@repo/database/models/agent-store";
import { turnStarted } from "@repo/database/models/turn-standing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Context, Effect, Option } from "effect";
import type { HostedEnvironment } from "../../environment.js";
import { AfterResponse } from "../../http/after-response.js";
import {
  type AgentMachine,
  type AgentMachineService,
  type FoundPlace,
  LaunchRefused,
  type MachineLayout,
  type RunnerCredential,
} from "../machine/agent-machine.js";
import type { AgentImage } from "./agent-image.js";
import { onFallbackModel, planFallbackOf, type TurnPayer } from "./agent-runtime-choice.js";
import type { CheckoutServices } from "./checkout.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import type { PromptHeld } from "./turn-context.js";

export type RunnerServices =
  | CheckoutServices
  | AgentMachine
  | AgentImage
  | HostedEnvironment
  | SandboxRegistry;

export interface RunnerSessionsOptions {
  readonly userId: string;
  readonly eventsUrl: string;
  readonly linesUrl: string;
  readonly mcpUrl: string;
  readonly mcpToolTimeoutSeconds: number;
  readonly transcriptsUrl: string;
  readonly picturesUrl: string;
  readonly tokenUrl: string;
  readonly integrations: (agent: Agent) => Effect.Effect<readonly IntegrationServer[]>;
  readonly agyToolLists: (
    agent: Agent,
    integrations: readonly IntegrationServer[],
  ) => Effect.Effect<Readonly<Record<string, AgyToolListing>>>;
  readonly instructions: (
    agent: Agent,
    place: Pick<MachineLayout, "cwd" | "checkoutPath" | "sharedFiles">,
  ) => Effect.Effect<LaunchInstructions>;
  readonly nextSequence: (
    conversationId: string,
  ) => Effect.Effect<number, { readonly _tag: string }>;
}

export interface LaunchInstructions {
  readonly text: string;
  readonly held: PromptHeld;
}

export interface LaunchConfig {
  readonly config: RunnerConfig;
  readonly held: PromptHeld;
}

export interface HarnessLaunch {
  readonly env: Readonly<Record<string, string>>;
  readonly credentials?: readonly RunnerCredential[];
}

export interface PaidLaunch extends HarnessLaunch {
  readonly paidBy: TurnPayer;
}

export interface HarnessAhead {
  readonly lines: readonly InputLine[];
}

export interface RunnerContext {
  readonly harness: LaunchAdapter;
  readonly options: RunnerSessionsOptions;
  readonly machine: AgentMachineService;
  readonly userId: string;
  readonly services: Context.Context<RunnerServices>;
}

export const withCallerServices =
  (ctx: RunnerContext) =>
  <A, E, R>(work: Effect.Effect<A, E, R>) =>
    Effect.flatMap(Effect.serviceOption(AfterResponse), (after) =>
      Effect.provideContext(
        work,
        Option.isSome(after) ? Context.add(ctx.services, AfterResponse, after.value) : ctx.services,
      ),
    );

export const onTurnModel = /* @__PURE__ */ Effect.fnUntraced(function* (agent: Agent) {
  if (agent.kind !== AGENT_KIND.MANAGER) return agent;
  const turn = yield* latestTurnOfReached(agent.conversationId);

  const fallbackModel =
    turn !== undefined && turnStarted(turn)
      ? (agent.fallbackModel ?? null)
      : yield* planFallbackOf(agent);

  return onFallbackModel({ ...agent, fallbackModel });
});

const chosenAgentOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  ctx: RunnerContext,
  conversationId: string,
) {
  const agent = yield* readAgentOfConversation(ctx.userId, conversationId);

  if (Option.isNone(agent)) return yield* new LaunchRefused({ reason: "no agent" });

  return agent.value;
});

export const agentOf = (ctx: RunnerContext, conversationId: string) =>
  Effect.flatMap(chosenAgentOf(ctx, conversationId), onTurnModel);

export const agentForTurn = /* @__PURE__ */ Effect.fnUntraced(function* (
  ctx: RunnerContext,
  conversationId: string,
) {
  const chosen = yield* chosenAgentOf(ctx, conversationId);
  const agent = yield* onTurnModel(chosen);

  if (agent.kind === AGENT_KIND.MANAGER) {
    yield* recordAgentFallback({
      db: yield* memberDb(ctx.userId),
      agentId: agent.id,
      model: chosen.model,
      fallbackModel: agent.fallbackModel ?? null,
    });
  }

  return agent;
});

export const ownsPlace = (ctx: RunnerContext, found: FoundPlace) =>
  found.agentId === undefined
    ? Effect.succeed(false)
    : Effect.map(readAgent(ctx.userId, found.agentId), Option.isSome);
