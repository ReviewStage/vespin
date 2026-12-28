import { PRODUCT_NAME } from "@repo/features/product-name";
import { type ColorCode, taskCodeProcessColoring } from "@repo/host/task-code-remote";
import type { Effect, Scope } from "effect";
import { utilityProcessSpawn } from "./utility-process-spawn";

const ENTRY = "task-code.mjs";

const SERVICE_NAME = `${PRODUCT_NAME} Code Coloring`;

export function colorCodeInUtilityProcess(
  resourceDirectory: string,
): Effect.Effect<ColorCode, never, Scope.Scope> {
  return taskCodeProcessColoring(utilityProcessSpawn(resourceDirectory, ENTRY, SERVICE_NAME));
}
