import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { GATEWAY_EVENT, type GatewayHost, type NodeRegistry } from "@repo/gateway";
import type { AppSettings } from "@repo/settings/wire";
import { Effect, Option, type Scope } from "effect";
import { HOST_ACTS, isLiveFollow } from "../contract/index.js";
import type { HostActTable } from "../host-acts.js";
import type { HostBootstrap, HostOperator } from "../host-operator.js";
import { type AppStateStore, bootstrapPatch } from "./app-state-store.js";
import { type GatewayWiringDependencies, wireGateway } from "./gateway-wiring.js";

export interface OperatorClient {
  readonly name: string;
  readonly host: HostOperator;
  readonly acts: HostActTable;
  settings: () => AppSettings | undefined;
  ensureSettings: () => Effect.Effect<AppSettings | undefined>;
  signedIn: () => boolean;
  readBootstrap: () => Effect.Effect<HostBootstrap | undefined>;
  haltSessionReplay: () => void;
  resumeSessionReplay: () => void;
  start: () => Effect.Effect<void>;
  stop: () => Effect.Effect<void>;
}

const FOLLOWED_SLICES: ReadonlySet<string> = new Set(
  Object.values(HOST_ACTS).flatMap((act) => (isLiveFollow(act) ? act.told : [])),
);

export interface OperatorClientDependencies {
  report: (message: string) => void;
  gateway: GatewayHost;
  acts: HostActTable;
  nodes: NodeRegistry;
  node: GatewayWiringDependencies["node"];
  state: AppStateStore;
}

export const createOperatorClient = /* @__PURE__ */ Effect.fn("client/createOperatorClient")(
  function* (
    dependencies: OperatorClientDependencies,
  ): Effect.fn.Return<OperatorClient, never, Scope.Scope> {
    const { report, state } = dependencies;

    const unsubscribers: (() => void)[] = [];

    const gateway = yield* wireGateway({
      gateway: dependencies.gateway,
      nodes: dependencies.nodes,
      report,
      state,
      node: dependencies.node,
    });

    function adoptBootstrap(boot: HostBootstrap): void {
      state.update(bootstrapPatch(state.snapshot(), boot));
    }

    unsubscribers.push(
      gateway.host.on(GATEWAY_EVENT.SETTINGS_CHANGED, (change) => {
        state.update({ settings: change.settings });
      }),
      gateway.host.on(GATEWAY_EVENT.ACCOUNT_CHANGED, (account) => {
        state.update({ account });
      }),
      gateway.host.on(GATEWAY_EVENT.ACCOUNT_ACCESS_CHANGED, (access) => {
        state.update({ access });
      }),
      gateway.host.onMachineCommandAsksChanged((asks) => {
        state.update({ machineCommands: { ...state.snapshot().machineCommands, asks } });
      }),
      gateway.host.onMachineCommandDeviceChanged((deviceId) => {
        const { asks, deviceId: was } = state.snapshot().machineCommands;

        if (deviceId === was) return;
        state.update({ machineCommands: deviceId === undefined ? { asks } : { asks, deviceId } });
      }),
      gateway.host.onOfflineRefusedChanged((offlineRefused) => {
        state.update({ network: { ...state.snapshot().network, offlineRefused } });
      }),
      gateway.host.on(GATEWAY_EVENT.LIVE_READ_CHANGED, ({ read, held }) => {
        if (FOLLOWED_SLICES.has(read)) {
          // SAFETY: a followed slice is told whole as the host holds it (`liveTold`), so `held` is that slice's own.
          state.update({ [read]: held } as Parameters<AppStateStore["update"]>[0]);
        }
      }),
      gateway.host.on(GATEWAY_EVENT.ACCOUNT_PREFERENCES_CHANGED, (held) => {
        state.update({ [LIVE_READ.ACCOUNT_PREFERENCES]: held });
      }),
      gateway.host.on(GATEWAY_EVENT.INBOX_ITEMS_CHANGED, (read) => {
        state.update({ [LIVE_READ.INBOX_ITEMS]: read });
      }),
      gateway.host.on(GATEWAY_EVENT.INBOX_OLDER_CHANGED, (read) => {
        state.update({ [LIVE_READ.INBOX_OLDER]: read });
      }),
      gateway.host.on(GATEWAY_EVENT.INBOX_FOUND_CHANGED, (found) => {
        state.update({ [LIVE_READ.INBOX_FOUND]: found });
      }),
      gateway.host.on(GATEWAY_EVENT.INBOX_STARTS_CHANGED, (inboxStarts) => {
        state.update({ inboxStarts });
      }),
      gateway.host.on(GATEWAY_EVENT.MESSAGE_SENDS_CHANGED, (messageSends) => {
        state.update({ messageSends });
      }),
      gateway.host.onInboxWordsMoved((inboxWordsMoved) => {
        state.update({ inboxWordsMoved });
      }),
      gateway.host.on(GATEWAY_EVENT.THIS_MAC_HOST_CHANGED, (held) => {
        state.update({ [LIVE_READ.THIS_MAC_HOST]: held });
      }),
      gateway.host.on(GATEWAY_EVENT.WORKSPACE_PHOTOS_CHANGED, (held) => {
        state.update({ [LIVE_READ.WORKSPACE_PHOTOS]: held });
      }),
      gateway.host.on(GATEWAY_EVENT.PORT_FORWARDS_CHANGED, (portForwarding) => {
        state.update({ portForwarding });
      }),
      gateway.host.on(GATEWAY_EVENT.MIRRORS_CHANGED, (mirrors) => {
        state.update({ mirrors });
      }),
      gateway.host.on(GATEWAY_EVENT.SESSION_REPLAY_CHANGED, (replay) => {
        state.update({ sessionReplay: { ...replay, halted: false } });
      }),
      gateway.host.onSyncAppliedChanged((syncApplied) => {
        state.update({ syncApplied });
      }),
    );

    function setSessionReplayHalted(halted: boolean): void {
      state.update({ sessionReplay: { ...state.snapshot().sessionReplay, halted } });
    }

    return {
      name: "operator",
      host: gateway.host,
      acts: dependencies.acts,
      settings: () => state.snapshot().settings,
      ensureSettings: () =>
        Effect.gen(function* () {
          const held = state.snapshot().settings;

          if (held) return held;
          const settings = yield* gateway.host.settingsSnapshot();

          if (Option.isSome(settings)) state.update({ settings: settings.value });

          return Option.getOrUndefined(settings);
        }),
      signedIn: () => state.snapshot().account.status === ACCOUNT_STATUS.SIGNED_IN,
      readBootstrap: () =>
        Effect.gen(function* () {
          const boot = yield* gateway.host.bootstrap();

          if (Option.isSome(boot)) adoptBootstrap(boot.value);

          return Option.getOrUndefined(boot);
        }),
      haltSessionReplay: () => setSessionReplayHalted(true),
      resumeSessionReplay: () => setSessionReplayHalted(false),
      start: () =>
        Effect.gen(function* () {
          const boot = yield* gateway.host.bootstrap();

          if (Option.isNone(boot))
            return yield* Effect.die(new Error("the host answered no bootstrap"));
          adoptBootstrap(boot.value);
        }),
      stop: () =>
        Effect.sync(() => {
          while (unsubscribers.length > 0) unsubscribers.pop()?.();
        }),
    };
  },
);
