import "@sentry/electron/preload";
import {
  BROWSER_LIVE_PORT_CHANNEL,
  TERMINAL_PORT_CHANNEL,
} from "@repo/features/live-port-channels";
import type { UncheckedBridge } from "@repo/host/bridge";
import {
  ACT_PORT,
  actPortForwarder,
  BRIDGE_CHANNEL,
  PRELOAD_OWN_METHODS,
} from "@repo/host/bridge-channels";
import {
  DROPPED_FILES_GLOBAL,
  DROPPED_FILES_MOST,
  type DroppedFiles,
  isDroppedFileBytes,
} from "@repo/host/dropped-files";
import type { MarkTarget } from "@repo/ui/daybreak";
import type { UnparsedWireValue } from "@repo/wire";
import { contextBridge, ipcRenderer, webUtils } from "electron";
import { INTRODUCTION } from "../introduction";
import { RENDERER_CLIENT, rendererClientNamed } from "../renderer-client";

ipcRenderer.on(INTRODUCTION.PREPARE, (_event, playing: boolean) => {
  document.body.inert = playing;

  if (!playing) return;
  const logo = document.querySelector(".ui-auth-mark .ui-product-mark");

  if (!logo) {
    ipcRenderer.send(INTRODUCTION.TARGET, null);

    return;
  }

  const rect = logo.getBoundingClientRect();
  ipcRenderer.send(INTRODUCTION.TARGET, {
    x: rect.x + rect.width / 2,
    y: rect.y + rect.height / 2,
    size: rect.width,
    ink: getComputedStyle(logo).color,
  } satisfies MarkTarget);
});

const bridge: Record<string, CallableFunction> = {};

const preloadOwn: ReadonlySet<string> = new Set(PRELOAD_OWN_METHODS);

for (const [method, { kind, channel }] of Object.entries(BRIDGE_CHANNEL)) {
  if (preloadOwn.has(method)) continue;

  bridge[method] =
    kind === "invoke"
      ? (...args: UnparsedWireValue[]) => ipcRenderer.invoke(channel, ...args)
      : (...args: UnparsedWireValue[]) => ipcRenderer.send(channel, ...args);
}

function exposedBridge(): UncheckedBridge {
  // SAFETY: the loop derives every method and transport from all entries in BRIDGE_CHANNEL.
  return bridge as UncheckedBridge;
}

contextBridge.exposeInMainWorld("appBridge", exposedBridge());

function reportOnline(): void {
  ipcRenderer.send(BRIDGE_CHANNEL.reportOnline.channel, navigator.onLine);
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

  if (files.length > 0) ipcRenderer.send(BRIDGE_CHANNEL.grantDroppedFiles.channel, files);
}

window.addEventListener("drop", grantDropped, true);

const droppedFiles: DroppedFiles = {
  read: async (file) => {
    const path = pathOf(file);

    if (path === "") return undefined;
    const bytes: unknown = await ipcRenderer.invoke(BRIDGE_CHANNEL.readDroppedFile.channel, path);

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

const rendererClient = rendererClientNamed(process.argv);

if (rendererClient !== undefined) {
  contextBridge.exposeInMainWorld(RENDERER_CLIENT.GLOBAL, rendererClient);

  window.addEventListener(
    "message",
    actPortForwarder<MessagePort, MessageEventSource>(
      window,
      (port) => ipcRenderer.postMessage(RENDERER_CLIENT.CHANNEL, null, [port]),
      RENDERER_CLIENT.REQUEST,
    ),
  );
}
