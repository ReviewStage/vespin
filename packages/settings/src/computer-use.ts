import type { UnparsedWireValue } from "@repo/wire";
import { Option, Predicate, Schema } from "effect";

export const COMPUTER_USE_LABEL = "Let agents use apps on this Mac";

export const COMPUTER_USE_DETAIL =
  "They see and control the apps you allow, in the background, while you keep working. Each app is asked about the first time.";

const allowedAppsJson = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeAllowedApps = Schema.decodeUnknownOption(allowedAppsJson);
const encodeAllowedApps = Schema.encodeSync(allowedAppsJson);

export function isComputerUseAppsJson(value: UnparsedWireValue): value is string {
  return Predicate.isString(value) && Option.isSome(decodeAllowedApps(value));
}

export function computerUseAppsOf(stored: string | undefined): readonly string[] {
  return stored === undefined ? [] : Option.getOrElse(decodeAllowedApps(stored), () => []);
}

export function computerUseAppsStored(apps: readonly string[]): string {
  return encodeAllowedApps([...new Set(apps)]);
}

export function computerUseAppsWith(stored: string | undefined, app: string): string {
  return encodeAllowedApps([...new Set([...computerUseAppsOf(stored), app])]);
}

export function computerUseAppsWithout(stored: string | undefined, app: string): string {
  return encodeAllowedApps(computerUseAppsOf(stored).filter((allowed) => allowed !== app));
}
