import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import {
  actPortHandlerOf,
  type browserLiveProcedures,
  type macShellProcedures,
  type PlatformActProcedures,
  type terminalProcedures,
} from "@repo/host/act-port";
import type { ComputerUseStatus } from "@repo/host/contract";
import { droppedFileGrants } from "@repo/host/dropped-file-read";
import { invokeTimed } from "@repo/host/ipc-metrics";
import { ipcTiming } from "@repo/host/ipc-timing";
import {
  type GuidedPermission,
  MAC_PERMISSION,
  staleGrantReset,
} from "@repo/settings/mac-permissions";
import { Duration, Effect } from "effect";
import { BrowserWindow, clipboard, dialog, ipcMain, nativeImage, type WebContents } from "electron";
import { type AnswerHandlers, type ReportHandlers, registerBridgeHost } from "../bridge-host";
import { appBundleId, appNotificationSettings } from "../native/app-bundle";
import { installCli } from "../native/cli-install";
import { photoAsJpeg } from "../native/mac-photo";
import { readMacResources } from "../native/mac-resources";
import { nativeHelperPath } from "../native/native-helper";
import type { DesktopServices } from "../services/compose-desktop";
import { endLaunchTrace } from "../services/launch-trace";
import { captureScreen } from "../window/screen-capture";
import { cliProcedures } from "./cli-acts";
import { macAppProcedures } from "./mac-app-acts";
import { macPhotoProcedures } from "./mac-photo-acts";
import { macResourcesProcedures } from "./mac-resources-acts";
import { macTerminalProcedures } from "./mac-terminal-acts";
import { updateProcedures } from "./update-acts";
import { forwardWindowLines } from "./window-lines";
import { windowSurfaceProcedures } from "./window-surface";

const TCCUTIL = "/usr/bin/tccutil";

const DOWNLOAD_WITHIN_MS = 120_000;

const PERMISSION_STATUS_KEY = {
  [MAC_PERMISSION.FULL_DISK_ACCESS]: "fullDiskAccess",
  [MAC_PERMISSION.SCREEN_RECORDING]: "screenRecording",
  [MAC_PERMISSION.ACCESSIBILITY]: "accessibility",
} as const satisfies Record<GuidedPermission, keyof ComputerUseStatus["permissions"]>;

type HostServedKind = keyof (ReturnType<typeof browserLiveProcedures> &
  ReturnType<typeof macShellProcedures> &
  ReturnType<typeof terminalProcedures>);

const COMMAND_PIDS_WITHIN = Duration.seconds(1);

export function registerDesktopIpc(services: DesktopServices): void {
  const {
    config,
    state,
    telemetry,
    native,
    updates,
    windows,
    host,
    services: effectServices,
  } = services;

  const { launch } = config;
  const { panels } = windows;
  const recordProductEvent = telemetry.recordProductEvent;
  const resetting = new Map<GuidedPermission, Promise<void>>();

  const staleGrantCleared = async (permission: GuidedPermission) => {
    const permissions = await host.answers().computerPermissions();

    const reset = staleGrantReset({
      permission,
      held: permissions?.[PERMISSION_STATUS_KEY[permission]],
      packaged: config.packaged,
      bundleId: appBundleId(),
    });

    if (reset === undefined) return;
    await promisify(execFile)(TCCUTIL, reset).catch((error: Error) =>
      config.report(`tccutil could not reset ${permission} before asking for it: ${error.message}`),
    );
  };

  const platformProcedures: Omit<PlatformActProcedures<WebContents>, HostServedKind> = {
    ...cliProcedures({ install: () => installCli(config.hostedServiceBaseUrl) }),
    ...macPhotoProcedures({ toJpeg: photoAsJpeg }),
    ...macResourcesProcedures({
      read: readMacResources(
        Effect.tryPromise(() => host.answers().commandPids()).pipe(
          Effect.timeout(COMMAND_PIDS_WITHIN),
          Effect.orElseSucceed(() => []),
        ),
      ),
    }),
    ...macAppProcedures({
      showApp: async (bundleId) => {
        await promisify(execFile)("/usr/bin/open", ["-b", bundleId]);
      },
    }),
    ...macTerminalProcedures({
      home: os.homedir(),
      openInTerminal: (folder) =>
        execFile("/usr/bin/open", ["-a", "Terminal", folder], () => undefined),
    }),
    ...updateProcedures({ updates }),
    ...windowSurfaceProcedures({
      panels,
      requestMicrophone: () => native.requestMicrophone(),
      watchMicrophoneUntilActive: (onGranted) => native.watchMicrophoneUntilActive(onGranted),
      microphoneRoute: () => state.snapshot().audio.microphoneRoute,
      microphoneRouteWatcher: () => native.microphoneRouteWatcher(),
      recordProductEvent,
      openExternal: config.openExternal,
      openLoginItems: async () => {
        await promisify(execFile)(nativeHelperPath("open-login-items"));
      },
      copyText: (words) => clipboard.writeText(words),
      copyRich: ({ html, text, png }) => {
        const image =
          png === undefined ? undefined : nativeImage.createFromBuffer(Buffer.from(png, "base64"));

        clipboard.write(
          image === undefined || image.isEmpty() ? { html, text } : { html, text, image },
        );
      },
      copyImage: (png) => {
        const image = nativeImage.createFromBuffer(Buffer.from(png, "base64"));

        if (image.isEmpty()) return false;
        clipboard.writeImage(image);

        return true;
      },
      tellUnsavedWork: services.unsavedWork.tell,
      tellMenuOffers: services.menuOffers.tell,
      tellHandoff: services.handoff.tell,
      tellVoiceCall: windows.tellVoiceCall,
      pressVoiceCall: windows.pressVoiceCall,
      pickShare: windows.pickShare,
      permissionGuide: windows.permissionGuide,
      notificationPrompt: windows.notificationPrompt,
      notificationSettingsUrl: appNotificationSettings,
      resetStaleGrant: (permission) => {
        const running = resetting.get(permission);

        if (running !== undefined) return running;
        const started = staleGrantCleared(permission).finally(() => resetting.delete(permission));
        resetting.set(permission, started);

        return started;
      },
      saveFile: async (sender, name, text) => {
        const window = BrowserWindow.fromWebContents(sender);
        const options = { defaultPath: name };

        const chosen = await (window === null
          ? dialog.showSaveDialog(options)
          : dialog.showSaveDialog(window, options));

        if (chosen.canceled) return false;
        await fs.promises.writeFile(chosen.filePath, text, "utf8");

        return true;
      },
      captureScreen,
      deliverFeedback: (submission) => telemetry.deliverFeedback(submission),
    }),
  };

  const dropped = droppedFileGrants<WebContents>({
    now: Date.now,
    download: (file) =>
      promisify(execFile)(nativeHelperPath("mac-download-file"), [file], {
        timeout: DOWNLOAD_WITHIN_MS,
      }).then(
        () => true,
        () => false,
      ),
  });

  const answers: AnswerHandlers = {
    readDroppedFile: (context, file) => dropped.read(context.sender, file),
  };

  const reports: ReportHandlers = {
    reportInvoke: (_context, channel, roundTripMs, workMs) =>
      Effect.runSyncWith(effectServices)(invokeTimed(channel, ipcTiming(roundTripMs, workMs))),
    reportOnline: (_context, online) => services.tellOnline(online),
    grantDroppedFiles: (context, files) => dropped.grant(context.sender, files),
    notifyReady: async (context) => {
      if (!panels.owns(context.sender)) return;
      panels.drawn(context.sender);
      endLaunchTrace();
      host.tell((answers) => answers.drawn());
      windows.panelReady();

      if (!launch.captureOutput) return;
      const window = BrowserWindow.fromWebContents(context.sender);

      if (!window || window.isDestroyed()) return;
      await new Promise((resolve) => setTimeout(resolve, 350));

      const image = await window.webContents.capturePage(undefined, {
        stayHidden: true,
        stayAwake: true,
      });

      const destination = path.resolve(launch.captureOutput);
      await fs.promises.mkdir(path.dirname(destination), { recursive: true });
      await fs.promises.writeFile(destination, image.toPNG());
      process.stdout.write(`Electron evidence: ${destination}\n`);
      config.quit();
    },
  };

  forwardWindowLines({
    ipcMain,
    trustedSender: windows.trustedSender,
    panels,
    host,
    platformPort: actPortHandlerOf<WebContents>(platformProcedures),
    services: effectServices,
    connecting: () => native.refreshMicrophoneStatus(),
  });

  registerBridgeHost({
    ipcMain,
    trustedSender: windows.trustedSender,
    reports,
    answers,
  });
}
