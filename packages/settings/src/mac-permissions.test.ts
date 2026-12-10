import { expect, it } from "vitest";
import { MAC_PERMISSION, staleGrantReset } from "./mac-permissions.js";

const PACKAGED_VESPIN = { packaged: true, bundleId: "dev.vespin.app" } as const;

it("resets only the pressed permission, for the packaged app's own bundle, when it reads missing", () => {
  expect(
    staleGrantReset({
      ...PACKAGED_VESPIN,
      permission: MAC_PERMISSION.SCREEN_RECORDING,
      held: false,
    }),
  ).toEqual(["reset", "ScreenCapture", "dev.vespin.app"]);
});

it.each([
  ["it reads granted", { ...PACKAGED_VESPIN, held: true }],
  ["its reading is unknown", { ...PACKAGED_VESPIN, held: undefined }],
  ["the app is a development run", { packaged: false, bundleId: "dev.vespin.app", held: false }],
  ["the bundle id could not be read", { packaged: true, bundleId: undefined, held: false }],
])("resets nothing when %s", (_why, standing) => {
  expect(
    staleGrantReset({ ...standing, permission: MAC_PERMISSION.FULL_DISK_ACCESS }),
  ).toBeUndefined();
});
