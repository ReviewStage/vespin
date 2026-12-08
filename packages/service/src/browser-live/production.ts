import type { DatabaseServices } from "@repo/database/core/query";
import {
  handBackBrowserTab,
  noteBrowserTabPage,
  readBrowserTab,
  renewBrowserTabTakeover,
  takeOverBrowserTab,
} from "@repo/database/models/agent-browser-tabs";
import { readVisibleAgentWorkspace } from "@repo/database/models/agent-store";
import { standingSessionsNamed } from "@repo/database/models/recorded-session";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { Sandbox, type SandboxRegistry } from "@repo/sandbox";
import { Effect, Option } from "effect";
import type { HttpClient } from "effect/http";
import { withRecordedSandbox } from "../agents/agent-sandbox-open.js";
import {
  AgentBrowser,
  agentBrowserOver,
  proxiedCdpDialer,
} from "../agents/browser/agent-browser.js";
import { connectRestoring } from "../agents/browser/restore-tabs.js";
import { AgentImage } from "../agents/coder-host/agent-image.js";
import { sandboxLetGo } from "../agents/coder-host/runner-sessions.js";
import { recordedSandboxBeat, recordedSandboxBeatReleased } from "../agents/sandbox-use.js";
import { recordServerEventIn, SERVER_EVENT } from "../events/server-events.js";
import type { BrowserLiveDependencies } from "./relay.js";

export type BrowserLiveServices =
  | DatabaseServices
  | HttpClient.HttpClient
  | AgentImage
  | Sandbox
  | SandboxRegistry
  | SandboxRegistry;

export const browserLiveDependencies: Effect.Effect<
  BrowserLiveDependencies,
  never,
  BrowserLiveServices
> = Effect.gen(function* () {
  const context = yield* Effect.context<BrowserLiveServices>();

  const run = <A, E>(effect: Effect.Effect<A, E, BrowserLiveServices>) =>
    Effect.provideContext(effect, context);

  const sandbox = yield* Sandbox;

  const browser = agentBrowserOver(
    sandbox,
    proxiedCdpDialer,
    yield* AgentImage,
    yield* Effect.context<DatabaseServices | SandboxRegistry>(),
  );

  return {
    readTab: (userId, place, tabId) => run(readBrowserTab(userId, place, tabId)),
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
      run(takeOverBrowserTab(tabId, userId, heldUntil, now)),
    renew: (tabId, userId, heldUntil, now) =>
      run(renewBrowserTabTakeover(tabId, userId, heldUntil, now)),
    handBack: (tabId, userId) => run(handBackBrowserTab(tabId, userId)),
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
          withRecordedSandbox(sessionId, (sandboxName) =>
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
});
