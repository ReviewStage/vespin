import {
  BRIDGE,
  type Bridge,
  type BridgeArgumentsFor,
  type BridgeResultFor,
} from "@repo/host/bridge";
import type { BridgeMethod, InvokeAnswer, WindowLineMethod } from "@repo/host/bridge-channels";
import { Record } from "effect";
import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";

interface BridgeContext {
  sender: WebContents;
}

type BridgeHandler<Method extends BridgeMethod> = (
  context: BridgeContext,
  ...args: BridgeArgumentsFor<Method>
) => BridgeResultFor<Method> | Promise<BridgeResultFor<Method>>;

type MainMethod = Exclude<BridgeMethod, WindowLineMethod>;

type AnswerMethod = {
  [Method in MainMethod]: Bridge[Method]["kind"] extends "invoke" ? Method : never;
}[MainMethod];

type ReportMethod = Exclude<MainMethod, AnswerMethod>;

export type ReportHandlers = { readonly [Method in ReportMethod]: BridgeHandler<Method> };

export type AnswerHandlers = { readonly [Method in AnswerMethod]: BridgeHandler<Method> };

export interface BridgeHostDependencies {
  ipcMain: Pick<IpcMain, "handle" | "on">;
  trustedSender: (event: IpcMainEvent | IpcMainInvokeEvent) => boolean;
  reports: ReportHandlers;
  answers: AnswerHandlers;
}

type ErasedHandler = (context: BridgeContext, ...args: never[]) => void;

type ErasedAnswer = (
  context: BridgeContext,
  ...args: never[]
) => BridgeResultFor<AnswerMethod> | Promise<BridgeResultFor<AnswerMethod>>;

export function registerBridgeHost(dependencies: BridgeHostDependencies): void {
  const { ipcMain, trustedSender, reports, answers } = dependencies;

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
    ipcMain.handle(definition.channel, async (event, ...rawArgs) => {
      if (!trustedSender(event) || !definition.args(rawArgs)) {
        throw new Error("Invalid bridge request");
      }

      const began = performance.now();
      // SAFETY: the guard above admitted these arguments for this method.
      const answer = await handler({ sender: event.sender }, ...(rawArgs as never[]));

      return { answer, workMs: performance.now() - began } satisfies InvokeAnswer<typeof answer>;
    });
  }
}
