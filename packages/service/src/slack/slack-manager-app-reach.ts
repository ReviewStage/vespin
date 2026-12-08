import type { DatabaseServices } from "@repo/database/core/query";
import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  type SlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { EXPERIMENT } from "@repo/settings";
import { Effect, Option } from "effect";
import { answeredWorkspace } from "../accounts/workspace-access.js";
import { experimentOnIn } from "../agents/workspace-experiment-on.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

export interface ManagerInstaller {
  readonly userId: string;
  readonly organizationId: string;
  readonly agentId: string;
}

export const workspaceWithManagerApps = Effect.fn("web/slackManagerAppWorkspace")(function* (
  userId: string,
  workspaceId: string,
): Effect.fn.Return<string, HostedRefusal, DatabaseServices> {
  const workspace = yield* answeredWorkspace(userId, workspaceId);

  if (!(yield* experimentOnIn(workspace.id, EXPERIMENT.MANAGER_SLACK_APPS))) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  return workspace.id;
});

export const workspaceManager = Effect.fn("web/slackManagerAppManager")(function* (
  userId: string,
  workspaceId: string,
  agentId: string,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  const organizationId = yield* workspaceWithManagerApps(userId, workspaceId);

  const agent = Option.filter(
    yield* hostedStoreOrUnavailable(readVisibleAgent(userId, agentId)),
    (found) => found.organizationId === organizationId && found.kind === AGENT_KIND.MANAGER,
  );

  if (Option.isNone(agent)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return agent.value;
});

export interface ReachedManagerApp {
  readonly agent: Agent;
  readonly app: SlackManagerApp;
}

export const readManagerApp = Effect.fn("web/slackManagerAppRead")(function* (
  ring: KeyRing,
  installer: ManagerInstaller,
): Effect.fn.Return<Option.Option<ReachedManagerApp>, HostedRefusal, DatabaseServices> {
  const agent = yield* workspaceManager(
    installer.userId,
    installer.organizationId,
    installer.agentId,
  ).pipe(
    Effect.map(Option.some),
    Effect.catchIf(
      (refusal) => refusal === HOSTED_REFUSAL.NOT_FOUND,
      () => Effect.succeedNone,
    ),
  );

  if (Option.isNone(agent)) return Option.none();

  const app = yield* hostedStoreOrUnavailable(
    slackManagerAppOfAgent(ring, agent.value.organizationId, agent.value.id),
  );

  return Option.map(app, (found) => ({ agent: agent.value, app: found }));
});
