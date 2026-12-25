import { PRODUCT_NAME } from "@repo/features/product-name";
import { type MirrorMatcher, mirrorMatchInProcess } from "@repo/host/mirror-match-remote";
import type { Effect, Scope } from "effect";
import { utilityProcessSpawn } from "./utility-process-spawn";

const ENTRY = "mirror-match.js";

const SERVICE_NAME = `${PRODUCT_NAME} Mirror Matching`;

export function matchMirrorsInUtilityProcess(
  resourceDirectory: string,
): Effect.Effect<MirrorMatcher, never, Scope.Scope> {
  return mirrorMatchInProcess(utilityProcessSpawn(resourceDirectory, ENTRY, SERVICE_NAME));
}
