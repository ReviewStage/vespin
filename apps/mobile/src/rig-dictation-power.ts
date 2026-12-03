import { launchCannedDictationPower } from "./host/launch-arguments.js";

const CANNED_POWER = [
  -48, -30, -18, -12, -16, -26, -44, -52, -24, -14, -10, -13, -20, -34, -50, -55, -22, -15, -11,
  -18, -30, -42, -17, -12, -21, -38, -54, -56,
] as const;

let read = 0;

function cannedPower(): number {
  const reading = CANNED_POWER[read % CANNED_POWER.length] ?? 0;
  read += 1;

  return reading;
}

export const rigDictationPower: (() => number) | undefined = launchCannedDictationPower()
  ? cannedPower
  : undefined;
