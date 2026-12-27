import { launchCannedDictationPower } from "./host/launch-arguments.js";

function loadDictationPower(): (() => number) | undefined {
  if (!launchCannedDictationPower()) return undefined;

  const {
    cannedPower,
  }: typeof import("./dev/dictation-power.js") = require("./dev/dictation-power.js");

  return cannedPower;
}

export const rigDictationPower = loadDictationPower();
