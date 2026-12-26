import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { BrowserTabsPlace } from "@repo/features/agent-browser-tab-wire";
import { hostedOperations } from "@repo/features/contract";
import type { SandboxRegistry } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import { HOSTED_REFUSAL, pathUuid, type UserIdResolver } from "../http/http-effect.js";
import { accountMiddleware, hosted } from "../orpc/base.js";
import { handle } from "../orpc/handle.js";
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
  const resource = hosted.agentBrowserTabs.use(accountMiddleware(seams.resolveUserId));

  return resource.router({
    agentList: handle(hostedOperations["agentBrowserTabs.agentList"], function* ({ input, db }) {
      return yield* listAgentBrowserTabs(db, agentPlace(yield* pathUuid(input.id)));
    }),
    list: handle(hostedOperations["agentBrowserTabs.list"], function* ({ input, db }) {
      return yield* listAgentBrowserTabs(db, taskPlace(yield* pathUuid(input.id)));
    }),
    agentOpen: handle(hostedOperations["agentBrowserTabs.agentOpen"], function* ({ input, db }) {
      const agentId = yield* pathUuid(input.params.id);

      return yield* Effect.provide(
        hostedOpen(db, { agentId, address: input.body.address }),
        seams.agentBrowser,
      );
    }),
    open: handle(hostedOperations["agentBrowserTabs.open"], function* ({ input, db }) {
      const taskId = yield* pathUuid(input.params.id);

      return yield* Effect.provide(hostedOpen(db, { ...input.body, taskId }), seams.agentBrowser);
    }),
    agentTakeOver: handle(
      hostedOperations["agentBrowserTabs.agentTakeOver"],
      function* ({ input, db }) {
        const { place, tabId } = yield* tabPath(input, agentPlace);

        return yield* takeOverAgentBrowserTab(db, place, tabId);
      },
    ),
    takeOver: handle(hostedOperations["agentBrowserTabs.takeOver"], function* ({ input, db }) {
      const { place, tabId } = yield* tabPath(input, taskPlace);

      return yield* takeOverAgentBrowserTab(db, place, tabId);
    }),
    agentHandBack: handle(
      hostedOperations["agentBrowserTabs.agentHandBack"],
      function* ({ input, db }) {
        const { place, tabId } = yield* tabPath(input, agentPlace);

        return yield* handBackAgentBrowserTab(db, place, tabId);
      },
    ),
    handBack: handle(hostedOperations["agentBrowserTabs.handBack"], function* ({ input, db }) {
      const { place, tabId } = yield* tabPath(input, taskPlace);

      return yield* handBackAgentBrowserTab(db, place, tabId);
    }),
  });
}
