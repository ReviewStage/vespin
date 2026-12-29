import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import { SETTINGS_PAGE, type SettingsPage } from "@repo/settings";
import { Duration, Effect, FiberHandle, FiberMap, type Scope } from "effect";
import type {
  ACCOUNT_ASK_FOLLOWS,
  AGENT_FOLLOWS,
  INSTALLED_SKILL_FOLLOWS,
  INTEGRATION_FOLLOWS,
  PULL_REQUEST_FOLLOWS,
  TASKS_FOLLOWS,
  WORKSPACE_FOLLOWS,
} from "./contract/index.js";
import type { HostActTable } from "./host-acts.js";
import { type ViewPointed, WARM_VIEW, type WarmView } from "./warm-view.js";

const INTENT_AFTER = Duration.millis(80);

const WARM_FOR = Duration.seconds(10);

const WARM_MOST = 4;

type Hold = Effect.Effect<void, never, Scope.Scope>;

type WarmedActs = Pick<
  HostActTable<
    typeof ACCOUNT_ASK_FOLLOWS &
      typeof AGENT_FOLLOWS &
      typeof INSTALLED_SKILL_FOLLOWS &
      typeof INTEGRATION_FOLLOWS &
      typeof PULL_REQUEST_FOLLOWS &
      typeof TASKS_FOLLOWS &
      typeof WORKSPACE_FOLLOWS
  >,
  | "CUSTOM_MCP_SERVERS_FOLLOW"
  | "HOSTS_FOLLOW"
  | "INSTALLED_SKILLS_FOLLOW"
  | "INTEGRATIONS_FOLLOW"
  | "MACHINES_FOLLOW"
  | "MCP_CLIENTS_FOLLOW"
  | "MEMORIES_FOLLOW"
  | "PROVIDER_KEYS_FOLLOW"
  | "PULL_REQUESTS_PART_FOLLOW"
  | "SENT_FOLLOW"
  | "TASKS_REPOSITORIES_FOLLOW"
  | "WORKSPACE_BILLING_FOLLOW"
  | "WORKSPACE_BILLING_USAGE_FOLLOW"
  | "WORKSPACE_ENVIRONMENT_FOLLOW"
  | "WORKSPACE_INTEGRATIONS_FOLLOW"
  | "WORKSPACE_INVITATIONS_FOLLOW"
  | "WORKSPACE_MEMBERS_FOLLOW"
  | "WORKSPACE_SANDBOX_SETUP_FOLLOW"
  | "WORKSPACE_SANDBOX_SIZE_FOLLOW"
>;

const PULL_REQUEST_PARTS = [
  PULL_REQUEST_PART.PULL_REQUEST,
  PULL_REQUEST_PART.CONVERSATION,
  PULL_REQUEST_PART.CHECKS,
  PULL_REQUEST_PART.PUBLISHED,
  PULL_REQUEST_PART.CHANGES,
] as const;

function settingsHolds(acts: WarmedActs, page: SettingsPage, workspaceId: string): readonly Hold[] {
  const workspace = { workspaceId };

  switch (page) {
    case SETTINGS_PAGE.WORKSPACE:
      return [
        acts.WORKSPACE_MEMBERS_FOLLOW.hold(workspace),
        acts.WORKSPACE_INVITATIONS_FOLLOW.hold(workspace),
        acts.WORKSPACE_INTEGRATIONS_FOLLOW.hold(workspace),
      ];
    case SETTINGS_PAGE.AGENTS:
      return [acts.PROVIDER_KEYS_FOLLOW.hold(undefined)];
    case SETTINGS_PAGE.CONNECTED_ACCOUNTS:
      return [
        acts.INTEGRATIONS_FOLLOW.hold(workspace),
        acts.CUSTOM_MCP_SERVERS_FOLLOW.hold(workspace),
      ];
    case SETTINGS_PAGE.SKILLS:
      return [
        acts.INSTALLED_SKILLS_FOLLOW.hold(workspace),
        acts.WORKSPACE_MEMBERS_FOLLOW.hold(workspace),
      ];
    case SETTINGS_PAGE.ENVIRONMENT:
      return [
        acts.WORKSPACE_SANDBOX_SIZE_FOLLOW.hold(workspace),
        acts.WORKSPACE_SANDBOX_SETUP_FOLLOW.hold(workspace),
        acts.WORKSPACE_ENVIRONMENT_FOLLOW.hold(workspace),
        acts.TASKS_REPOSITORIES_FOLLOW.hold(workspace),
      ];
    case SETTINGS_PAGE.MEMORY:
      return [acts.MEMORIES_FOLLOW.hold(workspace)];
    case SETTINGS_PAGE.BILLING:
      return [
        acts.WORKSPACE_BILLING_FOLLOW.hold(workspace),
        acts.WORKSPACE_BILLING_USAGE_FOLLOW.hold(workspace),
      ];
    case SETTINGS_PAGE.HOSTS:
      return [acts.HOSTS_FOLLOW.hold(undefined), acts.MACHINES_FOLLOW.hold(undefined)];
    case SETTINGS_PAGE.MCP:
      return [acts.MCP_CLIENTS_FOLLOW.hold(undefined)];
    default:
      return [];
  }
}

function holdsOf(acts: WarmedActs, view: WarmView): readonly Hold[] {
  switch (view.kind) {
    case WARM_VIEW.PULL_REQUEST: {
      const { workspaceId, repository, number } = view;

      return PULL_REQUEST_PARTS.map((part) =>
        acts.PULL_REQUESTS_PART_FOLLOW.hold({ part, workspaceId, repository, number }),
      );
    }

    case WARM_VIEW.SENT:
      return [acts.SENT_FOLLOW.hold({ workspaceId: view.workspaceId })];
    case WARM_VIEW.SETTINGS:
      return settingsHolds(acts, view.page, view.workspaceId);
  }
}

export interface ViewWarming {
  readonly point: (pointed: ViewPointed) => Effect.Effect<void>;
  readonly reset: Effect.Effect<void>;
}

export function viewWarming(acts: WarmedActs): Effect.Effect<ViewWarming, never, Scope.Scope> {
  return Effect.gen(function* () {
    const intent = yield* FiberHandle.make<void>();
    const warm = yield* FiberMap.make<string>();

    const warmed = (view: WarmView) =>
      Effect.gen(function* () {
        const key = JSON.stringify(view);

        if (yield* FiberMap.has(warm, key)) return;
        const [oldest] = [...warm].map(([each]) => each);

        if (oldest !== undefined && (yield* FiberMap.size(warm)) >= WARM_MOST) {
          yield* FiberMap.remove(warm, oldest);
        }

        yield* FiberMap.run(
          warm,
          key,
          Effect.scoped(
            Effect.andThen(
              Effect.all(holdsOf(acts, view), { concurrency: "unbounded", discard: true }),
              Effect.sleep(WARM_FOR),
            ),
          ),
        );
      });

    return {
      point: ({ view }) =>
        view === undefined
          ? FiberHandle.clear(intent)
          : Effect.asVoid(FiberHandle.run(intent, Effect.delay(warmed(view), INTENT_AFTER))),
      reset: Effect.andThen(FiberHandle.clear(intent), FiberMap.clear(warm)),
    };
  });
}
