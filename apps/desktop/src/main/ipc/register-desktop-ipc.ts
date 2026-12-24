import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { ProductEventPropertiesFor } from "@repo/features/analytics";
import {
  BROWSER_LIVE_PORT_CHANNEL,
  type BrowserLivePortOutbound,
  type BrowserLivePortTicket,
} from "@repo/features/browser-live-acts";
import { deviceAgentCheckoutPath } from "@repo/features/device-agent-wire";
import {
  TERMINAL_PORT_CHANNEL,
  type TerminalPortOutbound,
  type TerminalPortTicket,
} from "@repo/features/terminal-acts";
import {
  browserLiveProcedures,
  createActPortHandler,
  macShellProcedures,
  type PlatformActProcedures,
  terminalProcedures,
} from "@repo/host/act-port";
import type { AppStateRead } from "@repo/host/app-state";
import type { ComputerUseStatus } from "@repo/host/contract";
import { droppedFileGrants } from "@repo/host/dropped-file-read";
import { LEAVE } from "@repo/host/quit";
import {
  type GuidedPermission,
  MAC_PERMISSION,
  staleGrantReset,
} from "@repo/settings/mac-permissions";
import type { WireBoundaryInput } from "@repo/wire";
import { Effect } from "effect";
import {
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  MessageChannelMain,
  nativeImage,
  powerMonitor,
  type WebContents,
  webContents,
} from "electron";
import { rendererClientAtLaunch } from "../../renderer-client";
import { type AnswerHandlers, type ReportHandlers, registerBridgeHost } from "../bridge-host";
import { appBundleId, appNotificationSettings } from "../native/app-bundle";
import { installCli } from "../native/cli-install";
import { photoAsJpeg } from "../native/mac-photo";
import { readMacResources } from "../native/mac-resources";
import { spawnMacShell } from "../native/mac-shell";
import { nativeHelperPath } from "../native/native-helper";
import type { DesktopServices } from "../services/compose-desktop";
import { endLaunchTrace } from "../services/launch-trace";
import { captureScreen } from "../window/screen-capture";
import { windowPushes } from "../window/window-pushes";
import { cliProcedures } from "./cli-acts";
import { macAppProcedures } from "./mac-app-acts";
import { macPhotoProcedures } from "./mac-photo-acts";
import { macResourcesProcedures } from "./mac-resources-acts";
import { macTerminalProcedures } from "./mac-terminal-acts";
import { whenPageGone } from "./page-gone";
import { serveRendererClients } from "./renderer-client";
import { updateProcedures } from "./update-acts";
import { windowSurfaceProcedures } from "./window-surface";

const MORE_PAGES = { taskListMore: true } as const;

const TCCUTIL = "/usr/bin/tccutil";

const DOWNLOAD_WITHIN_MS = 120_000;

const PERMISSION_STATUS_KEY = {
  [MAC_PERMISSION.FULL_DISK_ACCESS]: "fullDiskAccess",
  [MAC_PERMISSION.SCREEN_RECORDING]: "screenRecording",
  [MAC_PERMISSION.ACCESSIBILITY]: "accessibility",
} as const satisfies Record<GuidedPermission, keyof ComputerUseStatus["permissions"]>;

function portTo<Ticket, Outbound>(channel: string) {
  return (sender: WebContents, ticket: Ticket) => {
    const { port1, port2 } = new MessageChannelMain();
    sender.postMessage(channel, ticket, [port2]);
    port1.start();

    return {
      post: (message: Outbound) => port1.postMessage(message),
      onMessage: (listener: (message: WireBoundaryInput) => void) =>
        port1.on("message", (event) => listener(event.data)),
      onClose: (then: () => void) => void port1.once("close", then),
      close: () => port1.close(),
    };
  };
}

export function registerDesktopIpc(services: DesktopServices): void {
  const {
    config,
    state,
    telemetry,
    native,
    updates,
    operator,
    windows,
    notices,
    colorCode,
    run,
    services: effectServices,
    computerPermissions,
  } = services;

  const { launch } = config;
  const { panels } = windows;
  const recordProductEvent = telemetry.recordProductEvent;
  const resetting = new Map<GuidedPermission, Promise<void>>();

  const staleGrantCleared = async (permission: GuidedPermission) => {
    const permissions = await computerPermissions();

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

  const platformProcedures: PlatformActProcedures<WebContents> = {
    ...browserLiveProcedures<WebContents>({
      host: operator.host,
      ports: {
        open: portTo<BrowserLivePortTicket, BrowserLivePortOutbound>(BROWSER_LIVE_PORT_CHANNEL),
        whenGone: whenPageGone,
      },
      createId: randomUUID,
      run,
    }),
    ...cliProcedures({ install: () => installCli(config.hostedServiceBaseUrl) }),
    ...macPhotoProcedures({ toJpeg: photoAsJpeg }),
    ...macResourcesProcedures({ read: readMacResources }),
    ...macShellProcedures<WebContents>({
      mirror: (agentId) => operator.host.mirrorEnsure({ agentId }),
      checkout: (agentId) => {
        const folder = deviceAgentCheckoutPath(os.homedir(), agentId);

        return fs.existsSync(folder) ? folder : undefined;
      },
      spawn: spawnMacShell,
      ports: {
        open: portTo<TerminalPortTicket, TerminalPortOutbound>(TERMINAL_PORT_CHANNEL),
        whenGone: whenPageGone,
      },
      createId: randomUUID,
      sleep: Effect.sleep,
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
      exists: (folder) => fs.existsSync(folder),
    }),
    ...terminalProcedures<WebContents>({
      host: operator.host,
      ports: {
        open: portTo<TerminalPortTicket, TerminalPortOutbound>(TERMINAL_PORT_CHANNEL),
        whenGone: whenPageGone,
      },
      createId: randomUUID,
      fork: (effect) => void run(effect),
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
    reportOnline: (_context, online) => services.tellOnline(online),
    grantDroppedFiles: (context, files) => dropped.grant(context.sender, files),
    pageTaskList: (context, ask) => windowPushes.askPage(context.sender, ask),
    wantTaskListRows: (context, ask, wanted) => windowPushes.wantRows(context.sender, ask, wanted),
    notifyReady: async (context) => {
      if (!panels.owns(context.sender)) return;
      panels.drawn(context.sender);
      endLaunchTrace();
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
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.writeFileSync(destination, image.toPNG());
      process.stdout.write(`Electron evidence: ${destination}\n`);
      config.quit();
    },
  };

  const rendererClient = rendererClientAtLaunch(config);

  if (rendererClient !== undefined) {
    serveRendererClients({
      ipcMain,
      onWake: (woke) => {
        powerMonitor.on("resume", woke);
        powerMonitor.on("unlock-screen", woke);
      },
      trustedSender: windows.trustedSender,
      isPanel: (sender) => panels.owns(sender),
      serviceBaseUrl: rendererClient.serviceBaseUrl,
      callService: services.callService,
      openExternal: config.openExternal,
      count: ({ name, properties }) =>
        // SAFETY: the event's own guard read these properties under this name.
        recordProductEvent(name, properties as ProductEventPropertiesFor<typeof name>),
      services: effectServices,
    });
  }

  registerBridgeHost({
    ipcMain,
    trustedSender: windows.trustedSender,
    senderOf: (sender) => ({ sender, panel: panels.owns(sender) }),
    actPort: createActPortHandler(
      {
        account: {
          host: operator.host,
          acts: operator.acts,
          haltSessionReplay: operator.haltSessionReplay,
          resumeSessionReplay: operator.resumeSessionReplay,
          askBeforeSignOut: () => services.askBeforeLeaving(LEAVE.SIGN_OUT),
        },
        acts: operator.acts,
        agents: { notices },
        pushes: windowPushes,
        settings: {
          host: operator.host,
          acts: operator.acts,
          reporterOf: (actor) => {
            const contents = webContents.getAllWebContents().find((open) => open === actor.sender);

            return contents === undefined ? undefined : windows.reporterOf(contents);
          },
          lastSettings: () => operator.settings(),
          applyLoginItem: windows.applyLoginItem,
        },
        tasks: {
          acts: operator.acts,
          colorCode,
          openExternal: config.openExternal,
          serviceBaseUrl: config.hostedServiceBaseUrl,
        },
        workspaces: { openExternal: config.openExternal },
      },
      platformProcedures,
    ),
    services: effectServices,
    reports,
    answers,
    snapshotFor: async (sender): Promise<AppStateRead> => {
      await run(operator.readBootstrap());
      native.refreshMicrophoneStatus();

      const document = windows.appStateFor(sender);
      const taskList = windows.taskListFor(sender);
      const shown = windowPushes.readWhole(sender, document, taskList);

      return {
        ...document,
        taskList: shown.parts,
        ...(shown.more ? MORE_PAGES : undefined),
        ...(shown.answered > 0 ? { taskListAnswered: shown.answered } : undefined),
      };
    },
  });
}
