import type { ActPortHandler, ActSender } from "@repo/host/act-port";
import type { AppStateRead } from "@repo/host/app-state";
import {
  BRIDGE,
  type Bridge,
  type BridgeArgumentsFor,
  type BridgeResultFor,
} from "@repo/host/bridge";
import { ACT_PORT, type BridgeMethod } from "@repo/host/bridge-channels";
import { type Context, Record } from "effect";
import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";

interface BridgeContext {
  sender: WebContents;
}

type BridgeHandler<Method extends BridgeMethod> = (
  context: BridgeContext,
  ...args: BridgeArgumentsFor<Method>
) => BridgeResultFor<Method> | Promise<BridgeResultFor<Method>>;

type InvokeMethod = {
  [Method in BridgeMethod]: Bridge[Method]["kind"] extends "invoke" ? Method : never;
}[BridgeMethod];

type ReportMethod = Exclude<BridgeMethod, InvokeMethod>;

type AnswerMethod = Exclude<InvokeMethod, "requestAppState">;

export type ReportHandlers = { readonly [Method in ReportMethod]: BridgeHandler<Method> };

export type AnswerHandlers = { readonly [Method in AnswerMethod]: BridgeHandler<Method> };

export interface BridgeHostDependencies {
  ipcMain: Pick<IpcMain, "handle" | "on">;
  trustedSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  senderOf: (sender: WebContents) => ActSender<WebContents>;
  actPort: ActPortHandler<WebContents>;
  services: Context.Context<never>;
  reports: ReportHandlers;
  answers: AnswerHandlers;
  snapshotFor: (sender: WebContents) => Promise<AppStateRead>;
}

type ErasedHandler = (context: BridgeContext, ...args: never[]) => void;

type ErasedAnswer = (
  context: BridgeContext,
  ...args: never[]
) => BridgeResultFor<AnswerMethod> | Promise<BridgeResultFor<AnswerMethod>>;

export function registerBridgeHost(dependencies: BridgeHostDependencies): void {
  const { ipcMain, trustedSender, senderOf, actPort, services, reports, answers, snapshotFor } =
    dependencies;

  ipcMain.on(ACT_PORT.CHANNEL, (event) => {
    const [port] = event.ports;

    if (port === undefined || event.senderFrame?.parent !== null) return;
    actPort.upgrade(port, {
      context: () => ({
        actor: senderOf(event.sender),
        trusted: trustedSender(event),
        "effect/context": services,
      }),
    });
    port.start();
  });

  ipcMain.handle(BRIDGE.requestAppState.channel, async (event) => {
    if (!trustedSender(event)) throw new Error("Invalid bridge request");

    return snapshotFor(event.sender);
  });

  for (const method of Record.keys(reports)) {
    const definition = BRIDGE[method];
    // SAFETY: definition.args validates the erased IPC arguments before this typed handler runs.
    const handler = reports[method] as ErasedHandler;
    ipcMain.on(definition.channel, (event, ...rawArgs) => {
      if (!trustedSender(event) || !definition.args(rawArgs)) return;
      // SAFETY: the guard above admitted these arguments for this method.
      void handler({ sender: event.sender }, ...(rawArgs as never[]));
    });
  }

  for (const method of Record.keys(answers)) {
    const definition = BRIDGE[method];
    // SAFETY: definition.args validates the erased IPC arguments before this typed handler runs.
    const handler = answers[method] as ErasedAnswer;
    ipcMain.handle(definition.channel, (event, ...rawArgs) => {
      if (!trustedSender(event) || !definition.args(rawArgs)) {
        throw new Error("Invalid bridge request");
      }

      // SAFETY: the guard above admitted these arguments for this method.
      return handler({ sender: event.sender }, ...(rawArgs as never[]));
    });
  }
}
