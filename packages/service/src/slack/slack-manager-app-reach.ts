import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import { type Agent, readVisibleAgent } from "@repo/database/models/agent-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import {
  type SlackManagerApp,
  slackManagerAppOfAgent,
} from "@repo/database/models/slack-manager-app-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";

export interface NamedManager {
  readonly organizationId: string;
  readonly agentId: string;
}

export const workspaceManager = Effect.fn("web/slackManagerAppManager")(function* (
  db: MemberDatabase,
  { organizationId, agentId }: NamedManager,
): Effect.fn.Return<Agent, HostedRefusal, DatabaseServices> {
  const agent = Option.filter(
    yield* hostedStoreOrUnavailable(readVisibleAgent(db.userId, agentId)),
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
  db: MemberDatabase,
  named: NamedManager,
): Effect.fn.Return<Option.Option<ReachedManagerApp>, HostedRefusal, DatabaseServices> {
  const agent = yield* workspaceManager(db, named).pipe(
    Effect.map(Option.some),
    Effect.catchIf(
      (refusal) => refusal === HOSTED_REFUSAL.NOT_FOUND,
      () => Effect.succeedNone,
    ),
  );

  if (Option.isNone(agent)) return Option.none();

  const app = yield* hostedStoreOrUnavailable(slackManagerAppOfAgent(ring, db, named));

  return Option.map(app, (found) => ({ agent: agent.value, app: found }));
});
