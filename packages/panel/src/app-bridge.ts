import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/message-port";
import { sendTraceHeaders } from "@repo/features/sentry-tracing";
import type { AppBridge, PushListeners } from "@repo/host/bridge";
import {
  ACT_PRESS_HEADER,
  type ActPortCallContext,
  type ActPortClient,
  PUSH_GUARD,
  PUSH_METHOD,
  type PushEvent,
  type PushName,
} from "@repo/host/contract";
import { actsTimedInto, IPC_LINK } from "@repo/host/ipc-metrics";
import { callTimedLink } from "@repo/host/ipc-timing";
import { syncTelemetry } from "./sync-telemetry.js";

let installed: AppBridge | undefined;
let installedActPort: ActPortClient | undefined;

export function installAppBridge(bridge: AppBridge): () => void {
  installed = bridge;

  return () => {
    if (installed === bridge) installed = undefined;
  };
}

export function appBridge(): AppBridge {
  if (installed === undefined) throw new Error("No app bridge is installed in this window.");

  return installed;
}

export function installActPort(
  port: MessagePort,
  through: (client: ActPortClient) => ActPortClient = (client) => client,
): () => void {
  const link = new RPCLink<ActPortCallContext>({
    port,
    ...callTimedLink(actsTimedInto(IPC_LINK.WINDOW_TO_HOST, syncTelemetry)),
    headers: ({ context }) => ({
      ...(context.trace === undefined ? undefined : sendTraceHeaders(context.trace)),
      ...(context.press === undefined ? undefined : { [ACT_PRESS_HEADER]: context.press }),
    }),
  });

  const uninstall = installActPortClient(through(createORPCClient(link)));
  port.start();

  return uninstall;
}

export function installActPortClient(client: ActPortClient): () => void {
  installedActPort = client;

  return () => {
    if (installedActPort === client) installedActPort = undefined;
  };
}

export function actPort(): ActPortClient {
  if (installedActPort === undefined) throw new Error("No act port is installed in this window.");

  return installedActPort;
}

interface PushEntry {
  readonly listener: (payload: PushEvent["payload"]) => void;
}

export interface PushStream {
  readonly listeners: PushListeners;
  readonly opened: Promise<void>;
}

function deliver(held: ReadonlyMap<PushName, Set<PushEntry>>, event: PushEvent): void {
  if (!PUSH_GUARD[event.push](event.payload)) return;

  for (const entry of [...(held.get(event.push) ?? [])]) {
    try {
      entry.listener(event.payload);
    } catch (error) {
      console.error(`A listener on ${event.push} failed.`, error);
    }
  }
}

export function openPushStream(client: ActPortClient): PushStream {
  const held = new Map<PushName, Set<PushEntry>>();

  const listen = (push: PushName, listener: PushEntry["listener"]) => {
    const entry: PushEntry = { listener };
    const entries = held.get(push) ?? new Set<PushEntry>();
    held.set(push, entries);
    entries.add(entry);

    return () => {
      entries.delete(entry);
    };
  };

  const listeners = Object.fromEntries(
    Object.entries(PUSH_METHOD).map(([method, push]) => [
      method,
      (listener: PushEntry["listener"]) => listen(push, listener),
    ]),
  );

  const opened = client.pushes().then((stream) => {
    void (async () => {
      for await (const event of stream) deliver(held, event);
    })().catch((cause: unknown) => {
      if (!(cause instanceof Error && cause.name === "AbortError")) {
        console.error("This window's push stream ended.", cause);
      }
    });
  });

  // SAFETY: one listener per method of PUSH_METHOD, each subscribing to that method's own push, whose guard reads its payload.
  return { listeners: listeners as PushListeners, opened };
}
