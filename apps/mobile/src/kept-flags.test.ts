import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { Settings } from "react-native";
import { expect, it } from "vitest";
import { flagKeptOn, keepFlags } from "./kept-flags.js";

it("reads a flag as off until PostHog's answer is kept, then as that answer says", () => {
  expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(false);

  keepFlags([FEATURE_FLAG.ACCOUNT_DATABASE]);
  expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(true);
  expect(flagKeptOn(FEATURE_FLAG.INBOX_VIEWS)).toBe(false);

  keepFlags([]);
  expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(false);
});

it("reads a flag as off when what is kept is not a list of flags", () => {
  Settings.set({ enabledFeatureFlags: "account-database" });

  expect(flagKeptOn(FEATURE_FLAG.ACCOUNT_DATABASE)).toBe(false);
});
