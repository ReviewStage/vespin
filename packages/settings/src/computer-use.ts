import { Option, Schema } from "effect";

export const COMPUTER_USE_LABEL = "Let agents use apps on this Mac";

export const COMPUTER_USE_DETAIL =
  "They see and control the apps you allow, in the background, while you keep working. Each app is asked about the first time.";

export const computerUseAppsJson = Schema.fromJsonString(Schema.Array(Schema.String));

const decodeAllowedApps = Schema.decodeUnknownOption(computerUseAppsJson);
const encodeAllowedApps = Schema.encodeSync(computerUseAppsJson);

export function computerUseAppsOf(stored: string | undefined): readonly string[] {
  return stored === undefined ? [] : Option.getOrElse(decodeAllowedApps(stored), () => []);
}

export function computerUseAppsStored(apps: readonly string[]): string {
  return encodeAllowedApps([...new Set(apps)]);
}

export function computerUseAppsWith(stored: string | undefined, app: string): string {
  return encodeAllowedApps([...new Set([...computerUseAppsOf(stored), app])]);
}
