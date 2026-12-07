import NetInfo from "@react-native-community/netinfo";
import { type AccountRenewalWindow, renewalHeldBy } from "@repo/credentials";
import { PRODUCT_LAUNCHED_IN } from "@repo/features/analytics";
import { Duration, Effect } from "effect";
import { randomUUID } from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { openURL } from "expo-linking";
import { openDatabaseAsync, openDatabaseSync } from "expo-sqlite";
import { AppState } from "react-native";
import { keepHostLine } from "../crash-reports.js";
import { foregroundClock, launchBeganAway } from "../launch-state.js";
import { liveActivityModule } from "../live-activity/live-activity-module.js";
import { openSheetUntilClosed, openSignInSheet, webAuthSession } from "./auth-session.js";
import type { DeviceSeams } from "./compose-mobile.js";
import { expoFileSystem, hostStateRootIn } from "./expo-file-system.js";
import { expoSqliteDriver } from "./expo-sqlite-driver.js";
import { keychainTokens } from "./keychain-tokens.js";
import { openRelaySocket } from "./relay-socket.js";
import { keepShareToken } from "./share-token-module.js";

const RENEWAL_HOLD = "account-renewal";

const REFUSED_HOLD = 0;

export function hostStateRoot(): string {
  return hostStateRootIn(Paths.document.uri);
}

function onAppActiveChanged(listener: (active: boolean) => void): () => void {
  const subscription = AppState.addEventListener("change", (state) => {
    listener(state === "active");
  });

  return () => subscription.remove();
}

function onMemoryWarning(listener: () => void): () => void {
  const subscription = AppState.addEventListener("memoryWarning", listener);

  return () => subscription.remove();
}

export function onNetworkChanged(listener: (online: boolean) => void): () => void {
  return NetInfo.addEventListener((state) => listener(state.isConnected !== false));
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

export function deviceSeams(): DeviceSeams {
  return {
    fileSystem: expoFileSystem({ File, Directory }),
    createId: () => randomUUID(),
    openExternal: async (url, landing) => {
      if (landing === undefined) {
        await openURL(url);

        return;
      }

      await openSignInSheet(url, landing);
    },
    openSheet: openSheetUntilClosed,
    openSocket: openRelaySocket,
    launchedIn: launchBeganAway() ? PRODUCT_LAUNCHED_IN.BACKGROUND : PRODUCT_LAUNCHED_IN.FRONT,
    onAppActiveChanged,
    onMemoryWarning,
    foregroundClock,
    onNetworkChanged,
    tokenVault: keychainTokens,
    authSession: webAuthSession,
    keepShareToken,
    localDatabaseDriver: expoSqliteDriver(openDatabaseSync, openDatabaseAsync),
    keepLine: keepHostLine,
    renewalWindow,
  };
}
