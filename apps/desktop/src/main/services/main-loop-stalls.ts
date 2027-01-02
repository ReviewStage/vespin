import { LOOP_TICK_MS, LoopStalls } from "@repo/host";
import type { LoopStallsSeam } from "@repo/host/effect";
import { MainSleeps } from "@repo/host/main-stall";

let heard: LoopStalls | undefined;

export const mainTicks = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));

export const mainSleeps = new MainSleeps();

export function mainLoopTick(): void {
  heard?.heard(Date.now());
  Atomics.add(mainTicks, 0, 1);
  Atomics.notify(mainTicks, 0);
}

export function startMainLoopStalls(): void {
  if (heard !== undefined) return;
  heard = new LoopStalls(Date.now());
  setInterval(mainLoopTick, LOOP_TICK_MS).unref();
}

export const mainLoopStalls: LoopStallsSeam = {
  worstWithin: (from, to) => heard?.worstWithin(from, to, Date.now()) ?? 0,
};
