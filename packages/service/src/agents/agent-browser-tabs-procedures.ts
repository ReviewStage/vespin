import type { DatabaseServices } from "@repo/database/core/query";
import type { BrowserTabsPlace } from "@repo/features/agent-browser-tab-wire";
import type { Sandbox, SandboxRegistry } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import { pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import {
  handBackAgentBrowserTab,
  listAgentBrowserTabs,
  openAgentBrowserTab,
  takeOverAgentBrowserTab,
} from "./agent-browser-tabs.js";
import type { AgentBrowser } from "./browser/agent-browser.js";

export interface AgentBrowserTabsProcedureSeams {
  resolveUserId: UserIdResolver;
  readonly agentBrowser: Layer.Layer<
    AgentBrowser,
    never,
    DatabaseServices | HttpClient.HttpClient | Sandbox | SandboxRegistry
  >;
}

const tabPath = /* @__PURE__ */ Effect.fnUntraced(function* (
  params: { readonly id: string; readonly tab: string },
  placeOf: (id: string) => BrowserTabsPlace,
) {
  return { place: placeOf(yield* pathUuid(params.id)), tabId: yield* pathUuid(params.tab) };
});

const taskPlace = (taskId: string): BrowserTabsPlace => ({ taskId });

const agentPlace = (agentId: string): BrowserTabsPlace => ({ agentId });

export function agentBrowserTabsProcedures(seams: AgentBrowserTabsProcedureSeams) {
  const member = hosted.agentBrowserTabs.use(accountMiddleware(seams.resolveUserId));

  return {
    agentList: member.agentList.effect(function* ({ input, context }) {
      return yield* listAgentBrowserTabs(context.userId, agentPlace(yield* pathUuid(input.id)));
    }),
    list: member.list.effect(function* ({ input, context }) {
      return yield* listAgentBrowserTabs(context.userId, taskPlace(yield* pathUuid(input.id)));
    }),
    agentOpen: member.agentOpen.effect(function* ({ input, context }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* Effect.provide(
        openAgentBrowserTab(context.userId, { agentId, address: input.body.address }),
        seams.agentBrowser,
      );
    }),
    open: member.open.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* Effect.provide(
        openAgentBrowserTab(context.userId, { ...input.body, taskId }),
        seams.agentBrowser,
      );
    }),
    agentTakeOver: member.agentTakeOver.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, agentPlace);

      return yield* takeOverAgentBrowserTab(context.userId, place, tabId);
    }),
    takeOver: member.takeOver.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, taskPlace);

      return yield* takeOverAgentBrowserTab(context.userId, place, tabId);
    }),
    agentHandBack: member.agentHandBack.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, agentPlace);

      return yield* handBackAgentBrowserTab(context.userId, place, tabId);
    }),
    handBack: member.handBack.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, taskPlace);

      return yield* handBackAgentBrowserTab(context.userId, place, tabId);
    }),
  };
}
