import "@sentry/electron/preload";
import type { MainBridge } from "@repo/host/bridge";
import {
  BRIDGE_CHANNEL,
  PRELOAD_OWN_METHODS,
  WINDOW_LINE,
  windowPortsForwarder,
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
import type { PortOpening } from "../window-line";
import { timedInvoke } from "./timed-invoke";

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

window.addEventListener(
  "message",
  windowPortsForwarder<MessagePort, MessageEventSource>(window, (ports) => {
    const { port1: opened, port2: openings } = new MessageChannel();
    opened.addEventListener("message", ({ data }: MessageEvent<PortOpening<UnparsedWireValue>>) => {
      const { port1, port2 } = new MessageChannel();
      const { open, channel, ticket } = data;
      window.postMessage({ channel, ticket }, "*", [port1]);
      opened.postMessage(open, [port2]);
    });
    opened.start();
    ipcRenderer.postMessage(WINDOW_LINE, null, [...ports, openings]);
  }),
);

const invoked = timedInvoke(ipcRenderer);

const bridge: Record<string, CallableFunction> = {};

const preloadOwn: ReadonlySet<string> = new Set(PRELOAD_OWN_METHODS);

for (const [method, { kind, channel }] of Object.entries(BRIDGE_CHANNEL)) {
  if (preloadOwn.has(method) || channel === WINDOW_LINE) continue;

  bridge[method] =
    kind === "invoke"
      ? (...args: UnparsedWireValue[]) => invoked(channel, ...args)
      : (...args: UnparsedWireValue[]) => ipcRenderer.send(channel, ...args);
}

function exposedBridge(): MainBridge {
  // SAFETY: the loop derives every method main answers from all entries in BRIDGE_CHANNEL.
  return bridge as MainBridge;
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
    const bytes: unknown = await invoked(BRIDGE_CHANNEL.readDroppedFile.channel, path);

    return isDroppedFileBytes(bytes) ? bytes : undefined;
  },
};

contextBridge.exposeInMainWorld(DROPPED_FILES_GLOBAL, droppedFiles);
