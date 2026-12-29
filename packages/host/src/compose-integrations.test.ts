import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpServersAnswer,
} from "@repo/features/custom-mcp-wire";
import { INTEGRATION_CALL_FAILURE } from "@repo/features/integration-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { MCP_CLIENTS_CALL_FAILURE } from "@repo/features/mcp-client-view";
import { entityPool } from "@repo/sync";
import type { WireValue } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { Effect } from "effect";
import { composeIntegrations, type IntegrationsDependencies } from "./compose-integrations.js";
import { heldInMemory, settled } from "./testing/agents-subject.js";
import { recordingEmit } from "./testing/recording-emit.js";
import { tellingsOf } from "./testing/told-live.js";
import { windowFocus } from "./window-focus.js";

const ACME = "workspace-acme";

type Server = CustomMcpServersAnswer["servers"][number];

const DOCS: Server = {
  name: "docs-search",
  url: "https://mcp.example.com/mcp",
  auth: CUSTOM_MCP_AUTH.NONE,
  status: CUSTOM_MCP_STATUS.CONNECTED,
  tools: 12,
  createdAt: 1_800_000_000_000,
};

const WIKI: Server = { ...DOCS, name: "team-wiki", auth: CUSTOM_MCP_AUTH.OAUTH };

const WIKI_UNSIGNED: Server = { ...WIKI, status: CUSTOM_MCP_STATUS.SIGN_IN, tools: 0 };

const composed = (options: {
  readonly held: ReturnType<typeof heldInMemory>;
  readonly accountId?: string;
  readonly opens?: boolean;
}) =>
  Effect.gen(function* () {
    const events: { kind: string; payload: WireValue }[] = [];
    const servers: readonly Server[] = [DOCS];
    const service = { servers, reads: 0, answers: true };
    const focus = yield* windowFocus;

    const unanswered = () =>
      Effect.succeed({ failure: INTEGRATION_CALL_FAILURE.UNANSWERED } as const);

    const client: IntegrationsDependencies["client"] = {
      liveRead: () => Effect.never,
      settle: () => Effect.void,
      github: unanswered,
      connect: unanswered,
      cancel: unanswered,
      disconnect: unanswered,
      tools: unanswered,
      rename: unanswered,
    };

    const integrations = yield* composeIntegrations({
      kernel: {
        runMode: { sendsNetwork: true },
        emit: recordingEmit((kind, payload) => events.push({ kind, payload })),
      },
      account: { capabilitiesActive: () => true },
      accountId: () => options.accountId ?? "user-dana",
      client,
      mcpClients: {
        list: () => Effect.succeed({ failure: MCP_CLIENTS_CALL_FAILURE.UNANSWERED }),
        revoke: () => Effect.succeed({ failure: MCP_CLIENTS_CALL_FAILURE.UNANSWERED }),
      },
      customMcp: {
        list: () =>
          Effect.suspend(() => {
            service.reads += 1;

            return service.answers ? Effect.succeed({ servers: service.servers }) : Effect.never;
          }),
        add: () =>
          Effect.succeed({
            added: true,
            servers: [DOCS, WIKI_UNSIGNED],
            signInUrl: "https://mcp.example.com/authorize",
          }),
        update: () => Effect.succeed({ updated: true, servers: [DOCS, WIKI] }),
        remove: () => Effect.succeed({ servers: [WIKI] }),
        signIn: () =>
          Effect.succeed({ started: true, signInUrl: "https://mcp.example.com/authorize" }),
      },
      openExternal: () => Effect.succeed(options.opens ?? true),
      focus,
      pool: yield* entityPool(),
      held: options.held,
    }).pipe(Effect.provide(noNetwork));

    return {
      acts: integrations.acts,
      open: integrations.open,
      reset: integrations.reset,
      focus,
      service,
      shown: () => tellingsOf(events, LIVE_READ.CUSTOM_MCP_SERVERS).at(-1),
    };
  });

const rowsOf = (...servers: readonly Server[]) => ({ [ACME]: { rows: { servers } } });

it.effect(
  "the custom servers read is asked again on focus and after a sign-in starts, and each write's answer stands in it with no read of its own",
  () =>
    Effect.gen(function* () {
      const { acts, focus, service, shown } = yield* composed({
        held: heldInMemory(),
        opens: false,
      });

      yield* acts.CUSTOM_MCP_SERVERS_FOLLOW.hold({ workspaceId: ACME });
      yield* settled;
      assert.deepEqual(shown(), rowsOf(DOCS));

      yield* acts.CUSTOM_MCP_SERVERS_ADD({
        name: WIKI.name,
        url: WIKI.url,
        auth: CUSTOM_MCP_AUTH.OAUTH,
        workspaceId: ACME,
      });
      yield* settled;
      assert.deepEqual(shown(), rowsOf(DOCS, WIKI_UNSIGNED));
      yield* acts.CUSTOM_MCP_SERVERS_REMOVE({ name: DOCS.name, workspaceId: ACME });
      yield* settled;
      assert.deepEqual(shown(), rowsOf(WIKI));
      assert.equal(service.reads, 1);

      service.servers = [WIKI_UNSIGNED];
      yield* acts.CUSTOM_MCP_SERVERS_SIGN_IN({ name: WIKI.name, workspaceId: ACME });
      yield* settled;
      assert.deepEqual(shown(), rowsOf(WIKI_UNSIGNED));

      service.servers = [WIKI];
      yield* focus.raise;
      yield* settled;
      assert.deepEqual(shown(), rowsOf(WIKI));
      assert.equal(service.reads, 3);
    }),
);

it.effect(
  "the custom servers an account last read stand before the service answers a new launch, and no other account is shown them",
  () =>
    Effect.gen(function* () {
      const held = heldInMemory();

      yield* Effect.scoped(
        Effect.gen(function* () {
          const first = yield* composed({ held });
          yield* first.acts.CUSTOM_MCP_SERVERS_FOLLOW.hold({ workspaceId: ACME });
          yield* settled;
        }),
      );

      const shownTo = (accountId: string) =>
        Effect.gen(function* () {
          const launch = yield* composed({ held, accountId });
          launch.service.answers = false;
          yield* launch.acts.CUSTOM_MCP_SERVERS_FOLLOW.hold({ workspaceId: ACME });
          yield* settled;

          return JSON.stringify(launch.shown() ?? null).includes(DOCS.name);
        });

      assert.equal(yield* shownTo("user-dana"), true);
      assert.equal(yield* shownTo("user-omar"), false);
    }),
);
