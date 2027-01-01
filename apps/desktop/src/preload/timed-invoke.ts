import { BRIDGE_CHANNEL, type InvokeAnswer, type InvokeChannel } from "@repo/host/bridge-channels";
import type { UnparsedWireValue } from "@repo/wire";
import type { IpcRenderer } from "electron";

export function timedInvoke(ipc: Pick<IpcRenderer, "invoke" | "send">) {
  return async (
    channel: InvokeChannel,
    ...args: readonly UnparsedWireValue[]
  ): Promise<UnparsedWireValue> => {
    const began = performance.now();
    const { answer, workMs }: InvokeAnswer<UnparsedWireValue> = await ipc.invoke(channel, ...args);

    ipc.send(BRIDGE_CHANNEL.reportInvoke.channel, channel, performance.now() - began, workMs);

    return answer;
  };
}
