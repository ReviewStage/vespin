import { jsonStateFile } from "@repo/device/node";
import {
  PRODUCT_EVENT,
  PRODUCT_UPDATE_ACTION,
  PRODUCT_UPDATE_FAILURE,
  type ProductUpdateFailure,
  type RecordProductEvent,
} from "@repo/features/analytics";
import {
  type IdleRestartReading,
  INSTALL_MODE,
  type InstallMode,
  UPDATE_ENDPOINT,
  UpdateService,
} from "@repo/host/update-service";
import {
  UPDATE_FAILURE,
  UPDATE_STATUS,
  type UpdateFailure,
  type UpdateSnapshot,
} from "@repo/settings/update";
import { text } from "@repo/wire";
import { Effect, type Scope } from "effect";
import { type UpdateMenuAct, updateMenuAct } from "../app-menu";
import { awayWatch } from "../native/away-watch";
import { markQuietRelaunch } from "../quiet-relaunch";
import type { DesktopConfig } from "./desktop-config";
import type { ShellStore } from "./shell-store";
import type { TimedUpdater } from "./update-metrics";

export interface UpdateServiceHost {
  start: () => void;
  check: () => Promise<UpdateSnapshot>;
  install: () => void;
  moveToApplications: () => void;
  openLatestRelease: () => void;
  openChangelog: () => void;
}

const PRODUCT_UPDATE_FAILURE_OF: Record<UpdateFailure, ProductUpdateFailure> = {
  [UPDATE_FAILURE.READ_ONLY_VOLUME]: PRODUCT_UPDATE_FAILURE.READ_ONLY_VOLUME,
  [UPDATE_FAILURE.SIGNATURE]: PRODUCT_UPDATE_FAILURE.SIGNATURE,
  [UPDATE_FAILURE.DISK_SPACE]: PRODUCT_UPDATE_FAILURE.DISK_SPACE,
  [UPDATE_FAILURE.CHECKSUM]: PRODUCT_UPDATE_FAILURE.CHECKSUM,
  [UPDATE_FAILURE.HTTP]: PRODUCT_UPDATE_FAILURE.HTTP,
  [UPDATE_FAILURE.NETWORK]: PRODUCT_UPDATE_FAILURE.NETWORK,
  [UPDATE_FAILURE.EXTRACT]: PRODUCT_UPDATE_FAILURE.EXTRACT,
  [UPDATE_FAILURE.INSTALL]: PRODUCT_UPDATE_FAILURE.INSTALL,
};

type UpdaterConfig = Pick<
  DesktopConfig,
  "appVersion" | "packaged" | "stateRoot" | "report" | "showMenuBar" | "openExternal"
> & { readonly runMode: Pick<DesktopConfig["runMode"], "sendsNetwork"> };

interface UpdateServiceHostDependencies {
  config: UpdaterConfig;
  recordProductEvent: RecordProductEvent;
  updater: TimedUpdater | undefined;
  beforeRestart: () => Promise<void>;
  askBeforeRestart: () => Promise<boolean>;
  relaunch: () => void;
  idleRestart: () => Omit<IdleRestartReading, "windowFocused" | "screenLocked" | "idleMs">;
  state: Pick<ShellStore, "update">;
  showSettings: () => void;
  moveToApplications: () => void;
}

const IDLE_INSTALL_RELAUNCH_MS = 60 * 1000;

export const createUpdateServiceHost = /* @__PURE__ */ Effect.fn("desktop/createUpdateServiceHost")(
  function* (
    dependencies: UpdateServiceHostDependencies,
  ): Effect.fn.Return<UpdateServiceHost, never, Scope.Scope> {
    const { config, recordProductEvent } = dependencies;

    const lastRunVersionFile = jsonStateFile<{ version: string }>({
      directory: () => config.stateRoot,
      fileName: "last-run-version.json",
      read: (record) => {
        const version = text(record.version);

        return version === undefined ? undefined : { version };
      },
      write: (state) => state,
      report: config.report,
    });

    let shownAct: UpdateMenuAct | undefined | null = null;

    const showMenu = (update: UpdateSnapshot) => {
      const act = updateMenuAct(update, config.packaged);

      if (act === shownAct) return;
      shownAct = act;
      config.showMenuBar({
        update:
          act === undefined
            ? undefined
            : {
                act,
                onCheck: () => {
                  dependencies.showSettings();
                  void host.check();
                },
                onInstall: () => host.install(),
                onOpenLatest: () => host.openLatestRelease(),
              },
      });
    };

    const updater = dependencies.updater;

    const countFailure = (update: UpdateSnapshot) => {
      if (update.status !== UPDATE_STATUS.ERROR) return;
      recordProductEvent(PRODUCT_EVENT.UPDATE_FAIL, {
        update_failure:
          update.failure === undefined
            ? PRODUCT_UPDATE_FAILURE.OTHER
            : PRODUCT_UPDATE_FAILURE_OF[update.failure],
        app_version: config.appVersion,
      });
    };

    const quitAndInstall = (mode: InstallMode) => {
      if (updater === undefined) return;
      const { engine } = updater;
      updater.installing(mode);

      if (mode === INSTALL_MODE.IDLE) {
        recordProductEvent(PRODUCT_EVENT.UPDATE_ACTION, {
          update_action: PRODUCT_UPDATE_ACTION.IDLE_INSTALL,
        });
      }

      const update = service.snapshot();

      const handedOff = dependencies.beforeRestart().finally(() => updater.handingOff());

      void handedOff.finally(() => {
        if (mode !== INSTALL_MODE.IDLE) {
          engine.quitAndInstall(mode);

          return;
        }

        if (update.status === UPDATE_STATUS.READY) {
          markQuietRelaunch(config.stateRoot, update.latestVersion, config.report);
        }

        engine.quitAndInstall(mode);
        setTimeout(() => {
          config.report("Idle update install did not restart the app; relaunching it");
          markQuietRelaunch(config.stateRoot, config.appVersion, config.report);
          void updater.stalled().finally(() => dependencies.relaunch());
        }, IDLE_INSTALL_RELAUNCH_MS);
      });
    };

    const service = yield* UpdateService.make({
      currentVersion: config.appVersion,
      onChange: (update) => {
        dependencies.state.update({ update });
        showMenu(update);
        countFailure(update);
      },
      engine: updater === undefined ? undefined : { ...updater.engine, quitAndInstall },
      idleRestart: {
        read: () => ({ ...away.read(), ...dependencies.idleRestart() }),
      },
      lastRunVersion: {
        read: () => lastRunVersionFile.read()?.version,
        write: (version) => {
          lastRunVersionFile.update(() => ({ version }));
        },
      },
      report: config.report,
    });

    yield* Effect.addFinalizer(() => Effect.sync(() => service.stop()));
    const away = yield* awayWatch(() => service.woke());

    const host: UpdateServiceHost = {
      start: () => {
        if (config.runMode.sendsNetwork) service.start();
      },
      check: () => {
        recordProductEvent(PRODUCT_EVENT.UPDATE_ACTION, {
          update_action: PRODUCT_UPDATE_ACTION.CHECK,
        });

        return service.check({ asked: true });
      },
      install: () => {
        void dependencies.askBeforeRestart().then((restart) => {
          if (!restart) return;
          recordProductEvent(PRODUCT_EVENT.UPDATE_ACTION, {
            update_action: PRODUCT_UPDATE_ACTION.INSTALL,
          });
          service.install();
        });
      },
      moveToApplications: () => dependencies.moveToApplications(),
      openLatestRelease: () => {
        recordProductEvent(PRODUCT_EVENT.UPDATE_ACTION, {
          update_action: PRODUCT_UPDATE_ACTION.RELEASE_OPEN,
        });
        void config.openExternal(UPDATE_ENDPOINT.LATEST_RELEASE_PAGE_URL);
      },
      openChangelog: () => {
        recordProductEvent(PRODUCT_EVENT.UPDATE_ACTION, {
          update_action: PRODUCT_UPDATE_ACTION.CHANGELOG_OPEN,
        });
        void config.openExternal(UPDATE_ENDPOINT.CHANGELOG_PAGE_URL);
      },
    };

    showMenu(service.snapshot());

    return host;
  },
);
