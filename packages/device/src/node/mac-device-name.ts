import os from "node:os";
import { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { printedInTime } from "./printed.js";

export const machineDeviceName: Effect.Effect<
  string,
  never,
  ChildProcessSpawner.ChildProcessSpawner
> = Effect.map(printedInTime("/usr/sbin/scutil", ["--get", "ComputerName"]), (chosen) => {
  if (chosen.length > 0) return chosen;
  const host = os.hostname().replace(/\.local$/u, "");

  return host.length > 0 ? host : "This Mac";
});
