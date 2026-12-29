import type { ActPortHandler } from "@repo/host/act-port";
import { WINDOW_LINE } from "@repo/host/bridge-channels";
import type { Context } from "effect";
import {
  type IpcMain,
  type IpcMainEvent,
  MessageChannelMain,
  type MessagePortMain,
  type WebContents,
} from "electron";
import { HOST_POST } from "../../host/host-contract";
import type { HostLink } from "../services/desktop-host-link";
import type { PanelManager } from "../window/panel-manager";
import { windowPushes } from "../window/window-pushes";

interface WindowLineDependencies {
  readonly ipcMain: Pick<IpcMain, "on">;
  readonly trustedSender: (event: IpcMainEvent) => boolean;
  readonly panels: Pick<PanelManager, "owns" | "fullScreen">;
  readonly host: HostLink;
  readonly platformPort: ActPortHandler<WebContents>;
  readonly services: Context.Context<never>;
  readonly connecting: () => void;
}

const lined = new Set<WebContents>();

export function reloadLinedWindows(): void {
  for (const page of lined) page.reload();
}

function closeAll(ports: readonly MessagePortMain[]): void {
  for (const port of ports) port.close();
}

export function forwardWindowLines(dependencies: WindowLineDependencies): void {
  const { ipcMain, trustedSender, panels, host, platformPort, services, connecting } = dependencies;

  ipcMain.on(WINDOW_LINE, (event) => {
    const { sender, ports } = event;

    if (event.senderFrame?.parent !== null || !trustedSender(event)) {
      closeAll(ports);

      return;
    }

    const { id } = sender;

    if (!lined.has(sender)) {
      lined.add(sender);
      sender.once("destroyed", () => {
        lined.delete(sender);
        host.tell((answers) => answers.windowGone(id));
      });
    }

    host.onceStood((post) => {
      if (sender.isDestroyed()) {
        closeAll(ports);

        return;
      }

      const panel = panels.owns(sender);
      const { port1, port2 } = new MessageChannelMain();
      platformPort.upgrade(port1, {
        context: () => ({ actor: { sender, panel }, trusted: true, "effect/context": services }),
      });
      port1.start();
      connecting();
      post(
        {
          kind: HOST_POST.LINE,
          window: {
            id,
            panel,
            fullScreen: panels.fullScreen(sender),
            held: windowPushes.holds(sender),
          },
        },
        [...ports, port2],
      );
    });
  });
}
