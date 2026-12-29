import type { Bridge, BridgeArgumentsFor, BridgeResultFor } from "@repo/host/bridge";
import type { WindowLineMethod } from "@repo/host/bridge-channels";

export type WindowLineAnswers = {
  readonly [Method in WindowLineMethod]: (
    args: BridgeArgumentsFor<Method>,
  ) => Bridge[Method]["kind"] extends "invoke" ? Promise<BridgeResultFor<Method>> : void;
};

export interface PortOpening<Ticket = unknown> {
  readonly open: number;
  readonly channel: string;
  readonly ticket: Ticket;
}
