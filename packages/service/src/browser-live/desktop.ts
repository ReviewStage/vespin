import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import type { VisibleDesktop } from "@repo/database/models/agent-desktop-drivers";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { Effect, Option, type Scope } from "effect";
import type { BrowserUnreachable } from "../agents/browser/agent-browser.js";
import type { CdpSession } from "../agents/browser/browser-cdp.js";
import { DESKTOP_LIVE } from "../agents/desktop/desktop-live-bridge.js";
import type { BrowserLiveDependencies } from "./contract.js";

type Hold = (
  conversationId: string,
  userId: string,
  heldUntil: Date,
  now: Date,
) => Effect.Effect<boolean, unknown>;

interface DesktopLiveReads {
  readonly readDesktop: (
    userId: string,
    agentId: string,
  ) => Effect.Effect<Option.Option<VisibleDesktop>, unknown>;
  readonly connect: (
    sessionId: string,
  ) => Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope>;
  readonly takeOver: Hold;
  readonly renew: Hold;
  readonly handBack: (conversationId: string, userId: string) => Effect.Effect<boolean, unknown>;
}

function desktopTabOf({ agent, driver }: VisibleDesktop): ReachedBrowserTab {
  return {
    tab: {
      id: agent.conversationId,
      conversationId: agent.conversationId,
      taskId: agent.taskId ?? agent.id,
      targetId: DESKTOP_LIVE.TARGET,
      address: "",
      title: "",
      openedBy: AGENT_BROWSER_TAB_OPENER.AGENT,
      openedByUserId: null,
      driverUserId: driver?.userId ?? null,
      heldUntil: driver?.heldUntil ?? null,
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

export function desktopLiveDependencies(
  tab: BrowserLiveDependencies,
  reads: DesktopLiveReads,
): BrowserLiveDependencies {
  return {
    ...tab,
    readTab: (userId, place, _tabId) =>
      "agentId" in place
        ? Effect.map(reads.readDesktop(userId, place.agentId), Option.map(desktopTabOf))
        : Effect.succeed(Option.none()),
    browser: { connect: (sessionId) => reads.connect(sessionId) },
    takeOver: reads.takeOver,
    renew: reads.renew,
    handBack: reads.handBack,
    letGo: (cdp, sessionId) => Effect.ignore(cdp.send({ method: DESKTOP_LIVE.LET_GO, sessionId })),
    counted: () => Effect.void,
    notePage: () => Effect.void,
  };
}
