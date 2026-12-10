import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { Effect, Option, Ref, type Scope } from "effect";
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

interface DesktopDriver {
  readonly userId: string;
  readonly heldUntil: Date;
}

type Drivers = ReadonlyMap<string, DesktopDriver>;

function desktopTabOf(agent: DesktopAgent, driver: DesktopDriver | undefined): ReachedBrowserTab {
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

function standingOnly(drivers: Drivers, now: Date): Map<string, DesktopDriver> {
  return new Map([...drivers].filter(([, driver]) => driver.heldUntil > now));
}

function later(one: Date, other: Date): Date {
  return one > other ? one : other;
}

export function desktopLiveDependencies(
  tab: BrowserLiveDependencies,
  reads: DesktopLiveReads,
): Effect.Effect<BrowserLiveDependencies> {
  return Effect.map(Ref.make<Drivers>(new Map()), (drivers) => ({
    ...tab,
    readTab: (userId, place, _tabId) =>
      "agentId" in place
        ? Effect.flatMap(reads.readAgent(userId, place.agentId), (found) =>
            Effect.map(Ref.get(drivers), (held) =>
              Option.map(found, (agent) => desktopTabOf(agent, held.get(agent.id))),
            ),
          )
        : Effect.succeed(Option.none()),
    browser: { connect: (sessionId) => reads.connect(sessionId) },
    takeOver: (agentId, userId, heldUntil, now) =>
      Ref.modify(drivers, (held) => {
        const standing = standingOnly(held, now);
        const driver = standing.get(agentId);

        if (driver !== undefined && driver.userId !== userId) return [false, held];
        const until = driver === undefined ? heldUntil : later(driver.heldUntil, heldUntil);

        return [true, standing.set(agentId, { userId, heldUntil: until })];
      }),
    renew: (agentId, userId, heldUntil, now) =>
      Ref.modify(drivers, (held) => {
        const driver = held.get(agentId);

        if (driver === undefined || driver.userId !== userId || driver.heldUntil <= now) {
          return [false, held];
        }

        return [
          true,
          new Map(held).set(agentId, { userId, heldUntil: later(driver.heldUntil, heldUntil) }),
        ];
      }),
    handBack: (agentId, userId) =>
      Ref.modify(drivers, (held) => {
        if (held.get(agentId)?.userId !== userId) return [false, held];
        const left = new Map(held);
        left.delete(agentId);

        return [true, left];
      }),
    counted: () => Effect.void,
    notePage: () => Effect.void,
  }));
}
