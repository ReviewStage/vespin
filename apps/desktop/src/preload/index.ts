import { BROWSER_LIVE_PORT_CHANNEL } from "@repo/features/browser-live-acts";
import { eventWithoutAccessTokens, withoutAccessTokens } from "@repo/features/sentry-breadcrumbs";
import { TERMINAL_PORT_CHANNEL } from "@repo/features/terminal-acts";
import {
  ACT_PORT,
  actPortForwarder,
  BRIDGE,
  bridgeEntries,
  PRELOAD_OWN_METHODS,
  type PreloadBridge,
} from "@repo/host/bridge";
import {
  DROPPED_FILE,
  DROPPED_FILES_GLOBAL,
  DROPPED_FILES_MOST,
  type DroppedFiles,
  isDroppedFileBytes,
  isDroppedFileLook,
} from "@repo/host/dropped-files";
import type { UnparsedWireValue } from "@repo/wire";
import * as Sentry from "@sentry/electron/renderer";
import { contextBridge, ipcRenderer, webUtils } from "electron";

Sentry.init({ beforeBreadcrumb: withoutAccessTokens, beforeSend: eventWithoutAccessTokens });

const bridge: Record<string, CallableFunction> = {};

const preloadOwn: ReadonlySet<string> = new Set(PRELOAD_OWN_METHODS);

for (const [method, definition] of bridgeEntries()) {
  if (preloadOwn.has(method)) continue;

  if (definition.kind === "invoke") {
    bridge[method] = async (...args: UnparsedWireValue[]) => {
      // SAFETY: Electron returns a structured-clone value, which the manifest result guard parses below.
      const value = (await ipcRenderer.invoke(definition.channel, ...args)) as UnparsedWireValue;

      if (definition.result?.(value) === false) throw new Error("Invalid bridge response");

      return value;
    };

    continue;
  }

  bridge[method] = (...args: UnparsedWireValue[]) => {
    ipcRenderer.send(definition.channel, ...args);

    return undefined;
  };
}

function exposedBridge(): PreloadBridge {
  // SAFETY: the loop derives every method and transport from all entries in BRIDGE.
  return bridge as PreloadBridge;
}

contextBridge.exposeInMainWorld("appBridge", exposedBridge());

function reportOnline(): void {
  ipcRenderer.send(BRIDGE.reportOnline.channel, navigator.onLine);
}

reportOnline();

window.addEventListener("online", reportOnline);

window.addEventListener("offline", reportOnline);

function pathOf(file: File): string {
  try {
    return webUtils.getPathForFile(file);
  } catch {
    return "";
  }
}

function grantDropped(event: DragEvent): void {
  if (!event.isTrusted || event.dataTransfer === null) return;

  const files = Array.from(event.dataTransfer.files, pathOf)
    .filter((file) => file !== "")
    .slice(0, DROPPED_FILES_MOST);

  if (files.length > 0) ipcRenderer.send(BRIDGE.grantDroppedFiles.channel, files);
}

window.addEventListener("drop", grantDropped, true);

const ELSEWHERE = { kind: DROPPED_FILE.ELSEWHERE } as const;

const droppedFiles: DroppedFiles = {
  look: async (file) => {
    const path = pathOf(file);

    if (path === "") return ELSEWHERE;
    const look: unknown = await ipcRenderer.invoke(BRIDGE.lookDroppedFile.channel, path);

    return isDroppedFileLook(look) ? look : ELSEWHERE;
  },
  read: async (file) => {
    const path = pathOf(file);

    if (path === "") return undefined;
    const bytes: unknown = await ipcRenderer.invoke(BRIDGE.readDroppedFile.channel, path);

    return isDroppedFileBytes(bytes) ? bytes : undefined;
  },
};

contextBridge.exposeInMainWorld(DROPPED_FILES_GLOBAL, droppedFiles);

for (const channel of [TERMINAL_PORT_CHANNEL, BROWSER_LIVE_PORT_CHANNEL]) {
  ipcRenderer.on(channel, (event, ticket: UnparsedWireValue) => {
    window.postMessage({ channel, ticket }, "*", [...event.ports]);
  });
}

window.addEventListener(
  "message",
  actPortForwarder<MessagePort, MessageEventSource>(window, (port) => {
    ipcRenderer.postMessage(ACT_PORT.CHANNEL, null, [port]);
  }),
);
