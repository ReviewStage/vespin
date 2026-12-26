import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { BrowserTabsPlace } from "@repo/features/agent-browser-tab-wire";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import { HOSTED_REFUSAL, pathUuid, type UserIdResolver } from "../http/http-effect.js";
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
    DatabaseServices | HttpClient.HttpClient | SandboxRegistry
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

const hostedOpen = (db: MemberDatabase, open: Parameters<typeof openAgentBrowserTab>[1]) =>
  openAgentBrowserTab(db, open).pipe(
    Effect.catchTag("BrowserUnsupported", () => Effect.fail(HOSTED_REFUSAL.UPSTREAM_ERROR)),
  );

export function agentBrowserTabsProcedures(seams: AgentBrowserTabsProcedureSeams) {
  const member = hosted.agentBrowserTabs.use(accountMiddleware(seams.resolveUserId));

  return {
    agentList: member.agentList.effect(function* ({ input, context }) {
      return yield* listAgentBrowserTabs(context.db, agentPlace(yield* pathUuid(input.id)));
    }),
    list: member.list.effect(function* ({ input, context }) {
      return yield* listAgentBrowserTabs(context.db, taskPlace(yield* pathUuid(input.id)));
    }),
    agentOpen: member.agentOpen.effect(function* ({ input, context }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* Effect.provide(
        hostedOpen(context.db, { agentId, address: input.body.address }),
        seams.agentBrowser,
      );
    }),
    open: member.open.effect(function* ({ input, context }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* Effect.provide(
        hostedOpen(context.db, { ...input.body, taskId }),
        seams.agentBrowser,
      );
    }),
    agentTakeOver: member.agentTakeOver.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, agentPlace);

      return yield* takeOverAgentBrowserTab(context.db, place, tabId);
    }),
    takeOver: member.takeOver.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, taskPlace);

      return yield* takeOverAgentBrowserTab(context.db, place, tabId);
    }),
    agentHandBack: member.agentHandBack.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, agentPlace);

      return yield* handBackAgentBrowserTab(context.db, place, tabId);
    }),
    handBack: member.handBack.effect(function* ({ input, context }) {
      const { place, tabId } = yield* tabPath(input, taskPlace);

      return yield* handBackAgentBrowserTab(context.db, place, tabId);
    }),
  };
}
