import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import {
  handBackBrowserTab,
  type ReachedBrowserTab,
  readBrowserTab,
  recordMemberOpenedBrowserTab,
  takeOverBrowserTab,
} from "@repo/database/models/agent-browser-tabs";
import { readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { standingSessionsOf } from "@repo/database/models/recorded-session";
import {
  type AgentBrowserTab,
  agentBrowserTabOf,
  type BrowserTabsPlace,
} from "@repo/features/agent-browser-tab-wire";
import { isBrowserAddress } from "@repo/features/browser-acts";
import { Viewer } from "@repo/wire";
import { Data, DateTime, Effect, Option } from "effect";
import {
  recordServerEventIn,
  SERVER_AGENT_TOOL,
  SERVER_EVENT,
  type ServerAgentTool,
} from "../events/server-events.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { admitted, LIVE_SCOPE } from "../live/live-scope.js";
import { agentBrowserTabsServed, taskBrowserTabsServed } from "../live/reads/browser-tabs.js";
import { reachedAgentById } from "./agent-reach.js";
import { BROWSER_UNREACHABLE, hostsNoBrowser } from "./browser/agent-browser.js";
import { connectRestoring } from "./browser/restore-tabs.js";

export const BROWSER_TAKEOVER_HOLD_MS = 60_000;

export class BrowserUnsupported extends Data.TaggedError("BrowserUnsupported") {}

function browserTabOf({ tab, agent }: ReachedBrowserTab, now: Date): AgentBrowserTab {
  return agentBrowserTabOf(
    {
      id: tab.id,
      agentId: agent.id,
      address: tab.address,
      title: tab.title,
      openedBy: tab.openedBy,
      openedByUserId: tab.openedByUserId,
      driverUserId: tab.driverUserId,
      heldUntil: tab.heldUntil?.getTime() ?? null,
      createdAt: tab.createdAt.getTime(),
      lastActedAt: tab.lastActedAt.getTime(),
      cursorX: tab.cursorX,
      cursorY: tab.cursorY,
      cursorKind: tab.cursorKind,
      cursorViewportW: tab.cursorViewportW,
      cursorViewportH: tab.cursorViewportH,
      cursorAt: tab.cursorAt?.getTime() ?? null,
    },
    now.getTime(),
  );
}

const reachedTab = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  place: BrowserTabsPlace,
  tabId: string,
): Effect.fn.Return<ReachedBrowserTab, HostedRefusal, DatabaseServices> {
  const reached = yield* hostedStoreOrUnavailable(readBrowserTab(db, place, tabId));

  if (Option.isNone(reached)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

  return reached.value;
});

const tabAnswer = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  place: BrowserTabsPlace,
  tabId: string,
) {
  const reached = yield* reachedTab(db, place, tabId);

  return { tab: browserTabOf(reached, yield* DateTime.nowAsDate) };
});

const openedAgent = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  agentId: string,
  taskId: string | undefined,
): Effect.fn.Return<
  { readonly conversationId: string; readonly sessionId: string },
  HostedRefusal | BrowserUnsupported,
  DatabaseServices
> {
  const { agent } = yield* reachedAgentById(db, agentId);

  if (taskId !== undefined && agent.taskId !== taskId) {
    return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  }

  if (agent.archivedAt !== null) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_RETIRED);

  if (hostsNoBrowser(agent)) return yield* new BrowserUnsupported();

  const [session] = yield* hostedStoreOrUnavailable(
    standingSessionsOf(agent.userId, [agent.conversationId]),
  );

  if (session === undefined) return yield* Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY);

  return { conversationId: agent.conversationId, sessionId: session.sessionId };
});

function openedPage(sessionId: string, conversationId: string, address: string) {
  return Effect.scoped(
    Effect.flatMap(connectRestoring(sessionId, conversationId), (cdp) => cdp.openPage(address)),
  ).pipe(
    Effect.catchTags({
      BrowserUnreachable: (unreachable) =>
        unreachable.reason === BROWSER_UNREACHABLE.NOT_OPENED ||
        unreachable.reason === BROWSER_UNREACHABLE.STARTING
          ? Effect.fail(HOSTED_REFUSAL.AGENT_NOT_READY)
          : Effect.andThen(
              Effect.logWarning(`a member's Browser tab did not open: ${unreachable.reason}`),
              Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR),
            ),
      CdpFailure: (failure) =>
        Effect.andThen(
          Effect.logWarning(`a member's Browser tab did not open: ${failure.kind}`),
          Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR),
        ),
    }),
  );
}

function browserActed(db: MemberDatabase, agentId: string, tool: ServerAgentTool) {
  return recordServerEventIn(
    SERVER_EVENT.AGENT_TOOL_OPEN,
    db.userId,
    readVisibleAgentWorkspace(db.userId, agentId),
    { tool },
  );
}

export const listAgentBrowserTabs = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  place: BrowserTabsPlace,
) {
  const viewer = Viewer.cases.Member.make({ userId: db.userId });

  const [reached, read] =
    "taskId" in place
      ? [
          LIVE_SCOPE.TASK.reached(viewer, place.taskId),
          taskBrowserTabsServed.read({ userId: db.userId, input: place.taskId }),
        ]
      : [
          LIVE_SCOPE.AGENT.reached(viewer, place.agentId),
          agentBrowserTabsServed.read({ userId: db.userId, input: place.agentId }),
        ];

  yield* admitted(reached);

  return { tabs: yield* hostedStoreOrUnavailable(read) };
});

export const openAgentBrowserTab = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  open: { readonly agentId: string; readonly taskId?: string; readonly address: string },
) {
  if (!isBrowserAddress(open.address)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  const { conversationId, sessionId } = yield* openedAgent(db, open.agentId, open.taskId);
  const targetId = yield* openedPage(sessionId, conversationId, open.address);

  const tab = yield* hostedStoreOrUnavailable(
    recordMemberOpenedBrowserTab({
      conversationId,
      targetId,
      address: open.address,
      title: open.address,
      userId: db.userId,
    }),
  );

  const now = yield* DateTime.nowAsDate;
  const heldUntil = new Date(now.getTime() + BROWSER_TAKEOVER_HOLD_MS);
  yield* hostedStoreOrUnavailable(takeOverBrowserTab(db, tab.id, heldUntil, now));
  yield* browserActed(db, open.agentId, SERVER_AGENT_TOOL.BROWSER);

  return yield* tabAnswer(db, { agentId: open.agentId }, tab.id);
});

export const takeOverAgentBrowserTab = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  place: BrowserTabsPlace,
  tabId: string,
) {
  const { tab, agent } = yield* reachedTab(db, place, tabId);

  const now = yield* DateTime.nowAsDate;
  const heldUntil = new Date(now.getTime() + BROWSER_TAKEOVER_HOLD_MS);
  const taken = yield* hostedStoreOrUnavailable(takeOverBrowserTab(db, tab.id, heldUntil, now));

  if (taken) yield* browserActed(db, agent.id, SERVER_AGENT_TOOL.BROWSER_TAKEOVER);

  return yield* tabAnswer(db, place, tabId);
});

export const handBackAgentBrowserTab = /* @__PURE__ */ Effect.fnUntraced(function* (
  db: MemberDatabase,
  place: BrowserTabsPlace,
  tabId: string,
) {
  const { tab, agent } = yield* reachedTab(db, place, tabId);
  const released = yield* hostedStoreOrUnavailable(handBackBrowserTab(db, tab.id));

  if (released) yield* browserActed(db, agent.id, SERVER_AGENT_TOOL.BROWSER_HANDBACK);

  return yield* tabAnswer(db, place, tabId);
});
