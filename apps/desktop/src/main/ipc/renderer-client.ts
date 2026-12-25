import type { ProductEvent } from "@repo/features/analytics";
import type { HostAssembly } from "@repo/host/effect";
import { type PortEnd, type ServedShellClient, serveShellClient } from "@repo/host/shell-client";
import type { Context } from "effect";
import type { MessagePortMain } from "electron";
import { RENDERER_CLIENT } from "../../renderer-client";

interface ServicePortEvent {
  readonly ports: readonly MessagePortMain[];
  readonly sender: object;
  readonly senderFrame: { readonly parent: object | null } | null;
}

interface RendererClientDoors<Event extends ServicePortEvent> {
  readonly ipcMain: {
    readonly on: (channel: string, listener: (event: Event) => void) => object;
  };
  readonly onWake: (listener: () => void) => void;
  readonly trustedSender: (event: Event) => boolean;
  readonly isPanel: (sender: Event["sender"]) => boolean;
  readonly serviceBaseUrl: string;
  readonly callService: HostAssembly["callService"];
  readonly openExternal: (url: string) => Promise<void>;
  readonly count: (event: ProductEvent) => void;
  readonly services: Context.Context<never>;
}

function mainPortEnd(port: MessagePortMain): PortEnd {
  return {
    post: (message) => port.postMessage(message),
    onMessage: (listener) => port.on("message", (event) => listener(event.data)),
    onClose: (then) => port.once("close", then),
  };
}

export function serveRendererClients<Event extends ServicePortEvent>(
  doors: RendererClientDoors<Event>,
): void {
  const { ipcMain, onWake, trustedSender, isPanel, ...serving } = doors;
  const standing = new Set<ServedShellClient>();

  ipcMain.on(RENDERER_CLIENT.CHANNEL, (event) => {
    const [port] = event.ports;

    if (port === undefined) return;

    if (event.senderFrame?.parent !== null || !trustedSender(event) || !isPanel(event.sender)) {
      port.close();

      return;
    }

    const served = serveShellClient(mainPortEnd(port), serving);
    standing.add(served);
    port.once("close", () => standing.delete(served));
    port.start();
  });

  onWake(() => {
    for (const served of standing) served.woke();
  });
}
