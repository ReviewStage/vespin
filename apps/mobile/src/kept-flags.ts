import { Option, Schema } from "effect";
import { Settings } from "react-native";

const KEPT_FLAGS_KEY = "enabledFeatureFlags";

const decodeKeptFlags = Schema.decodeUnknownOption(Schema.Array(Schema.String));

export function keepFlags(enabled: readonly string[]): void {
  Settings.set({ [KEPT_FLAGS_KEY]: enabled });
}

export function flagKeptOn(flag: string): boolean {
  return Option.exists(decodeKeptFlags(Settings.get(KEPT_FLAGS_KEY)), (kept) =>
    kept.includes(flag),
  );
}
