import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { type AppStateBridgeReads, followAppStateOver } from "@repo/host/app-state-reads";
import type { AppBridge } from "@repo/host/bridge";
import {
  shellClientActs,
  shellStateOf,
  startShellWorker,
  workerLine,
} from "@repo/host/shell-client";
import { forgetWebStores, tabStorage } from "@repo/host/web-store";
import { actPort, installActPort, installAppBridge, openPushStream } from "@repo/panel/app-bridge";
import { RENDERER_CLIENT, type RendererClient } from "../../renderer-client";

const WORKER = "renderer-client-worker.js";

const report = (message: string, cause?: unknown): void => {
  console.warn(message, ...(cause === undefined ? [] : [cause]));
};

function openWorker(): Worker {
  return new Worker(new URL(WORKER, document.baseURI), { type: "module" });
}

function servicePort(): MessagePort {
  const { port1, port2 } = new MessageChannel();
  window.postMessage(RENDERER_CLIENT.REQUEST, "*", [port2]);

  return port1;
}

async function shellFollowed(shell: AppStateBridgeReads) {
  let tell: ((state: ReturnType<typeof shellStateOf>) => void) | undefined;

  const following = followAppStateOver(
    shell,
    (state) => {
      tell?.(shellStateOf(state));

      return undefined;
    },
    report,
  );

  await following.written;

  return {
    now: () => {
      const state = following.held();

      if (state === undefined) throw new Error("The app answered no state for its window");

      return shellStateOf(state);
    },
    onChanged: (listener: typeof tell) => {
      tell = listener;
    },
  };
}

export async function openRendererClient(client: RendererClient, shell: AppBridge): Promise<void> {
  const followed = await shellFollowed(shell);

  if (followed.now().account.status === ACCOUNT_STATUS.SIGNED_OUT) {
    await forgetWebStores(tabStorage()).catch((error) =>
      report("The window's signed-out stores were not cleared", error),
    );
  }

  const shellActs = actPort();
  const acts = new MessageChannel();
  const worker = openWorker();

  const started = startShellWorker({
    line: workerLine(worker),
    storage: tabStorage(),
    serviceBaseUrl: client.serviceBaseUrl,
    shell: followed.now(),
    acts: acts.port2,
    service: servicePort(),
    report,
  });

  worker.addEventListener("error", (event) => {
    started.failed(new Error(event.message || "The window's client did not load"));
  });
  followed.onChanged(started.tellShell);
  started.tellFocus(document.hasFocus());
  window.addEventListener("focus", () => started.tellFocus(true));
  window.addEventListener("blur", () => started.tellFocus(false));

  installActPort(acts.port1, (own) => shellClientActs(shellActs, own));
  const pushes = openPushStream(actPort());
  await started.ready;
  await pushes.opened;

  installAppBridge({
    ...shell,
    ...started.bridge,
    onAppState: pushes.listeners.onAppState,
    notifyReady: () => {
      shell.notifyReady();
      started.drawn();
    },
  });
}
