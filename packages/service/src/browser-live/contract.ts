import type { ReachedBrowserTab } from "@repo/database/models/agent-browser-tabs";
import type { BrowserTabsPlace } from "@repo/features/agent-browser-tab-wire";
import type { Effect, Option, Scope } from "effect";
import type { BrowserUnreachable } from "../agents/browser/agent-browser.js";
import type { CdpSession } from "../agents/browser/browser-cdp.js";
import type { ServerAgentTool } from "../events/server-events.js";
import type { RelaySocket } from "../http/relay-socket.js";

export interface BrowserLiveViewer extends RelaySocket {
  readonly buffered: Effect.Effect<number>;
}

export interface BrowserLiveAsk {
  readonly userId: string;
  readonly place: BrowserTabsPlace;
  readonly tabId: string;
}

export interface BrowserLiveDependencies {
  readonly readTab: (
    userId: string,
    place: BrowserTabsPlace,
    tabId: string,
  ) => Effect.Effect<Option.Option<ReachedBrowserTab>, unknown>;
  readonly sessionOf: (conversationId: string) => Effect.Effect<Option.Option<string>, unknown>;
  readonly browser: {
    readonly connect: (
      sessionId: string,
      conversationId: string,
    ) => Effect.Effect<CdpSession, BrowserUnreachable, Scope.Scope>;
  };
  readonly takeOver: (
    tabId: string,
    userId: string,
    heldUntil: Date,
    now: Date,
  ) => Effect.Effect<boolean, unknown>;
  readonly renew: (
    tabId: string,
    userId: string,
    heldUntil: Date,
    now: Date,
  ) => Effect.Effect<boolean, unknown>;
  readonly handBack: (tabId: string, userId: string) => Effect.Effect<boolean, unknown>;
  readonly letGo: (cdp: CdpSession, sessionId: string) => Effect.Effect<void>;
  readonly counted: (userId: string, agentId: string, tool: ServerAgentTool) => Effect.Effect<void>;
  readonly holdSandbox: (sessionId: string, holder: string) => Effect.Effect<void>;
  readonly releaseSandbox: (sessionId: string, holder: string) => Effect.Effect<void>;
  readonly notePage: (
    tabId: string,
    targetId: string,
    page: { readonly address: string; readonly title: string },
  ) => Effect.Effect<void>;
}
