import NetInfo from "@react-native-community/netinfo";
import { type AccountRenewalWindow, renewalHeldBy } from "@repo/credentials";
import { PRODUCT_LAUNCHED_IN } from "@repo/features/analytics";
import { readerZone } from "@repo/features/date-mention";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { Duration, Effect } from "effect";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { openURL } from "expo-linking";
import { setBadgeCountAsync } from "expo-notifications";
import { openDatabaseAsync, openDatabaseSync } from "expo-sqlite";
import { AppState } from "react-native";
import {
  keepHostLine,
  keepMemoryWarning,
  keepNetworkCrumb,
  keepRelayStep,
  sqliteTold,
  tagNetwork,
  tagPower,
} from "../crash-reports.js";
import { crashReportsModule } from "../crash-reports-module.js";
import {
  protectedDataAvailable,
  protectionOf,
  protectUntilFirstUnlock,
} from "../file-protection-module.js";
import { APP_BUILD, INSTALLED_BUILD_NUMBER, OTA_UPDATE_ID } from "../installed-build.js";
import { keptOpenBegunOn } from "../kept-open.js";
import { sinceLaunch } from "../launch-phases.js";
import { foregroundClock, launchActiveAt, launchBeganAway } from "../launch-state.js";
import { liveActivityModule } from "../live-activity/live-activity-module.js";
import { LIVE_STEP, noteLiveStep } from "../live-steps.js";
import { noteNetwork, onNetworkContextChanged } from "../network-context.js";
import { networkTransitions } from "../network-transitions.js";
import { onPowerContextChanged } from "../power-context.js";
import { sessionContext } from "../session-context.js";
import { captureAppEvent, flagOnAtLaunch, showNetwork, showPower } from "../session-replay.js";
import { onAppActiveChanged } from "./app-active.js";
import { keepAuthEvent } from "./auth-crumbs.js";
import { openSheetUntilClosed, openSignInSheet, webAuthSession } from "./auth-session.js";
import type { DeviceSeams } from "./compose-mobile.js";
import { deviceZone } from "./device-zone.js";
import { expoFileSystem, fileUri, hostStateRootIn } from "./expo-file-system.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { keptFilesProtected } from "./file-protection.js";
import { keychainTokens } from "./keychain-tokens.js";
import { launchOffline } from "./launch-arguments.js";
import { memoryWarningsOver } from "./memory-warning.js";
import { RELAY_STEP, type RelayStep, relaySocketTelling } from "./relay-socket.js";
import { keepShareToken } from "./share-token-module.js";
import { timedOpen, timedOpenAsync } from "./sqlite-timing.js";

const RENEWAL_HOLD = "account-renewal";

const KEPT_PARKING_HOLD = "kept-store-parking";

const REFUSED_HOLD = 0;

export function hostStateRoot(): string {
  return hostStateRootIn(Paths.document.uri);
}

const onMemoryWarning = memoryWarningsOver(AppState, {
  keep: keepMemoryWarning,
  capture: captureAppEvent,
  context: () => ({ ...sessionContext(OTA_UPDATE_ID, sinceLaunch()), ...APP_BUILD }),
});

function onAwayChanged(changed: (away: boolean) => Promise<void>): () => void {
  let wasAway = AppState.currentState === "background";

  const moved = (away: boolean) => {
    const hold = away ? liveActivityModule.beginBackgroundTask(KEPT_PARKING_HOLD) : REFUSED_HOLD;

    changed(away).finally(() => {
      if (hold !== REFUSED_HOLD) liveActivityModule.endBackgroundTask(hold);
    });
  };

  const subscription = AppState.addEventListener("change", (state) => {
    const away = state === "background";

    if (away === wasAway) return;
    wasAway = away;
    moved(away);
  });

  if (wasAway && launchActiveAt() !== undefined) moved(true);

  return () => subscription.remove();
}

export function onNetworkChanged(listener: (online: boolean) => void): () => void {
  const offline = launchOffline();

  return NetInfo.addEventListener((state) => listener(!offline && state.isConnected !== false));
}

const transitions = networkTransitions({
  keep: keepNetworkCrumb,
  capture: captureAppEvent,
  build: APP_BUILD,
});

export function followNetworkContext(): () => void {
  const stopTransitions = transitions.follow(onAppActiveChanged);

  const stopContext = onNetworkContextChanged(
    (listener) => NetInfo.addEventListener(listener),
    (context) => {
      noteNetwork(context);
      tagNetwork(context);
      showNetwork(context);
      transitions.moved(context);
    },
  );

  return () => {
    stopContext();
    stopTransitions();
  };
}

export function followPowerContext(): () => void {
  return onPowerContextChanged(crashReportsModule, (context) => {
    tagPower(context);
    showPower(context);
  });
}

function relayStepTold(told: RelayStep): void {
  keepRelayStep(told);

  if (!told.live || told.step !== RELAY_STEP.CONNECTED) return;
  noteLiveStep(LIVE_STEP.CONNECTED);
  transitions.reconnected();
}

const renewalWindow: AccountRenewalWindow = {
  open: () => AppState.currentState !== "background",
  whileFinishing: renewalHeldBy({
    begin: () => {
      const identifier = liveActivityModule.beginBackgroundTask(RENEWAL_HOLD);

      return identifier === REFUSED_HOLD ? undefined : identifier;
    },
    end: (identifier) => liveActivityModule.endBackgroundTask(identifier),
    timeLeft: Effect.orElseSucceed(
      Effect.map(
        Effect.tryPromise(() => liveActivityModule.backgroundTimeRemaining()),
        Duration.seconds,
      ),
      () => Duration.infinity,
    ),
  }),
};

function setBadgeCount(count: number): void {
  setBadgeCountAsync(count).catch((cause: unknown) =>
    console.error("The app icon's badge was not set.", cause),
  );
}

export function deviceSeams(): DeviceSeams {
  const launchedIn = launchBeganAway() ? PRODUCT_LAUNCHED_IN.BACKGROUND : PRODUCT_LAUNCHED_IN.FRONT;

  return {
    appBuild: INSTALLED_BUILD_NUMBER,
    fileSystem: expoFileSystem({ File, Directory }),
    captureEvent: captureAppEvent,
    createId: () => randomUUID(),
    deviceZone: () => deviceZone() ?? readerZone(),
    openExternal: async (url, landing) => {
      if (landing === undefined) {
        await openURL(url);

        return;
      }

      await openSignInSheet(url, landing);
    },
    openSheet: openSheetUntilClosed,
    openSocket: relaySocketTelling(relayStepTold),
    launchedIn,
    onAppActiveChanged,
    onMemoryWarning,
    foregroundClock,
    onNetworkChanged,
    tokenVault: keychainTokens,
    authSession: webAuthSession,
    keepShareToken,
    setBadgeCount,
    localDatabaseDriver: keptFilesProtected(
      expoSqliteDriver(
        timedOpen(openDatabaseSync, sqliteTold),
        timedOpenAsync(openDatabaseAsync, sqliteTold),
        onAwayChanged,
        () => Promise.resolve(flagOnAtLaunch(FEATURE_FLAG.ACCOUNT_DATABASE)),
        (path) => new File(fileUri(path)).size,
      ),
      protectUntilFirstUnlock,
      keptOpenBegunOn({ launchedIn, protectedDataAvailable, protectionOf }),
      requestIdleCallback,
    ),
    keepLine: keepHostLine,
    renewalWindow,
    watchAuth: keepAuthEvent,
  };
}
