import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { Effect, Option, type Scope } from "effect";
import type { BrowserUnreachable } from "../agents/browser/agent-browser.js";
import type { CdpSession } from "../agents/browser/browser-cdp.js";
import { DESKTOP_LIVE } from "../agents/desktop/desktop-live-bridge.js";
import type { BrowserLiveDependencies } from "./relay.js";

type DesktopAgent = Pick<
  Agent,
  "id" | "userId" | "conversationId" | "taskId" | "githubAccess" | "createdAt"
>;

interface DesktopLiveReads {
  readonly readAgent: (
    userId: string,
    agentId: string,
  ) => Effect.Effect<Option.Option<DesktopAgent>, unknown>;
  readonly connect: (
    sessionId: string,
  ) => Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope>;
}

function desktopTabOf(agent: DesktopAgent): ReachedBrowserTab {
  return {
    tab: {
      id: agent.id,
      conversationId: agent.conversationId,
      taskId: agent.taskId ?? agent.id,
      targetId: DESKTOP_LIVE.TARGET,
      address: "",
      title: "",
      openedBy: AGENT_BROWSER_TAB_OPENER.AGENT,
      openedByUserId: null,
      driverUserId: null,
      heldUntil: null,
      createdAt: agent.createdAt,
      lastActedAt: agent.createdAt,
      cursorX: null,
      cursorY: null,
      cursorKind: null,
      cursorViewportW: null,
      cursorViewportH: null,
      cursorAt: null,
    },
    agent: { id: agent.id, userId: agent.userId, githubAccess: agent.githubAccess },
  };
}

const refused = (): Effect.Effect<boolean> => Effect.succeed(false);

export function desktopLiveDependencies(
  tab: BrowserLiveDependencies,
  reads: DesktopLiveReads,
): BrowserLiveDependencies {
  return {
    ...tab,
    readTab: (userId, place, _tabId) =>
      "agentId" in place
        ? Effect.map(reads.readAgent(userId, place.agentId), Option.map(desktopTabOf))
        : Effect.succeed(Option.none()),
    browser: { connect: (sessionId) => reads.connect(sessionId) },
    takeOver: refused,
    renew: refused,
    handBack: refused,
    counted: () => Effect.void,
    notePage: () => Effect.void,
  };
}
