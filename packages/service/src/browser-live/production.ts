import type { DatabaseServices } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  handBackBrowserTab,
  noteBrowserTabPage,
  readBrowserTab,
  renewBrowserTabTakeover,
  takeOverBrowserTab,
} from "@repo/database/models/agent-browser-tabs";
import {
  handBackDesktop,
  readVisibleDesktop,
  renewDesktopTakeover,
  takeOverDesktop,
} from "@repo/database/models/agent-desktop-drivers";
import { readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { standingSessionsNamed } from "@repo/database/models/recorded-session";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { withPlacedRecordedSandbox, withRecordedSandbox } from "../agents/agent-sandbox-open.js";
import {
  AgentBrowser,
  agentBrowserOver,
  proxiedCdpDialer,
} from "../agents/browser/agent-browser.js";
import { connectRestoring } from "../agents/browser/restore-tabs.js";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { sandboxLetGo } from "../agents/coder-host/runner-sessions.js";
import { connectDesktopLive } from "../agents/desktop/desktop-live-bridge.js";
import { sandboxDesktopOver } from "../agents/desktop/sandbox-desktop.js";
import { recordedSandboxBeat, recordedSandboxBeatReleased } from "../agents/sandbox-use.js";
import { recordServerEventIn, SERVER_EVENT } from "../events/server-events.js";
import type { BrowserLiveDependencies } from "./contract.js";
import { desktopLiveDependencies } from "./desktop.js";
import type { BrowserLiveRoutes } from "./service.js";

export type BrowserLiveServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | AgentImage
  | SandboxRegistry;

export const browserLiveDependencies: Effect.Effect<BrowserLiveRoutes, never, BrowserLiveServices> =
  Effect.gen(function* () {
    const context = yield* Effect.context<BrowserLiveServices>();

    const run = <A, E>(effect: Effect.Effect<A, E, BrowserLiveServices>) =>
      Effect.provideContext(effect, context);

    const image = yield* AgentImage;
    const placing = yield* Effect.context<DatabaseServices | SandboxRegistry>();
    const browser = agentBrowserOver(proxiedCdpDialer, image, placing);
    const desktop = sandboxDesktopOver(image, placing);

    const tab: BrowserLiveDependencies = {
      readTab: (userId, place, tabId) =>
        run(Effect.flatMap(memberDb(userId), (db) => readBrowserTab(db, place, tabId))),
      sessionOf: (conversationId) =>
        run(
          Effect.map(standingSessionsNamed([conversationId]), ([session]) =>
            Option.fromUndefinedOr(session?.sessionId),
          ),
        ),
      browser: {
        connect: (sessionId, conversationId) =>
          connectRestoring(sessionId, conversationId).pipe(
            Effect.provideService(AgentBrowser, browser),
            Effect.provide(context),
          ),
      },
      takeOver: (tabId, userId, heldUntil, now) =>
        run(
          Effect.flatMap(memberDb(userId), (db) => takeOverBrowserTab(db, tabId, heldUntil, now)),
        ),
      renew: (tabId, userId, heldUntil, now) =>
        run(
          Effect.flatMap(memberDb(userId), (db) =>
            renewBrowserTabTakeover(db, tabId, heldUntil, now),
          ),
        ),
      handBack: (tabId, userId) =>
        run(Effect.flatMap(memberDb(userId), (db) => handBackBrowserTab(db, tabId))),
      letGo: () => Effect.void,
      counted: (userId, agentId, tool) =>
        run(
          recordServerEventIn(
            SERVER_EVENT.AGENT_TOOL_OPEN,
            userId,
            readVisibleAgentWorkspace(userId, agentId),
            { tool },
          ),
        ),
      holdSandbox: (sessionId, holder) =>
        run(
          Effect.asVoid(
            withPlacedRecordedSandbox(sessionId, (sandboxName) =>
              recordedSandboxBeat(sandboxName, { kind: AGENT_SANDBOX_BEAT_KIND.VIEW, holder }),
            ),
          ),
        ),
      releaseSandbox: (sessionId, holder) =>
        run(
          Effect.andThen(
            withRecordedSandbox(sessionId, (sandboxName) =>
              recordedSandboxBeatReleased(sandboxName, {
                kind: AGENT_SANDBOX_BEAT_KIND.VIEW,
                holder,
              }),
            ),
            sandboxLetGo(sessionId),
          ),
        ),
      notePage: (tabId, targetId, page) =>
        run(noteBrowserTabPage(tabId, targetId, page)).pipe(
          Effect.catch(() => Effect.logWarning("a watched tab's page was not kept")),
          Effect.asVoid,
        ),
    };

    return {
      tab,
      desktop: desktopLiveDependencies(tab, {
        readDesktop: (userId, agentId) =>
          run(Effect.flatMap(memberDb(userId), (db) => readVisibleDesktop(db, agentId))),
        connect: (sessionId) => connectDesktopLive(image, placing, desktop, sessionId),
        takeOver: (conversationId, userId, heldUntil, now) =>
          run(takeOverDesktop(conversationId, userId, heldUntil, now)),
        renew: (conversationId, userId, heldUntil, now) =>
          run(renewDesktopTakeover(conversationId, userId, heldUntil, now)),
        handBack: (conversationId, userId) => run(handBackDesktop(conversationId, userId)),
      }),
    };
  });
