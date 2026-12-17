import { existsSync } from "node:fs";
import path from "node:path";
import { panelStaticDirectories } from "@repo/panel/build-table";
import { afterEach, describe, expect, test } from "vitest";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { tipClip } from "./tip-clips.js";
import { TIP, TIP_ORDER } from "./tip-schedule.js";

const ASSET_BASE = "file:///Applications/Vespin.app/Contents/Resources/app.asar/dist/renderer/";

let restorePlatform: (() => void) | undefined;

afterEach(() => {
  restorePlatform?.();
  restorePlatform = undefined;
});

function shippedFileFor(url: string): string | undefined {
  if (!url.startsWith(ASSET_BASE)) return undefined;
  const relative = url.slice(ASSET_BASE.length);

  for (const directory of panelStaticDirectories()) {
    const prefix = `${directory.to}/`;

    if (relative.startsWith(prefix)) {
      return path.join(directory.from, relative.slice(prefix.length));
    }
  }

  return undefined;
}

describe("tip clips", () => {
  test("resolve every clip against the platform asset base and ship each file in the static asset directories", () => {
    restorePlatform = fakeAppPlatform({ assetBase: () => ASSET_BASE });

    for (const tip of TIP_ORDER) {
      if (tip === TIP.IPHONE) {
        expect(tipClip(tip, false)).toBeUndefined();
        expect(tipClip(tip, true)).toBeUndefined();
        continue;
      }

      for (const dark of [false, true]) {
        const clip = tipClip(tip, dark);

        expect(clip).toBeDefined();

        if (clip === undefined) continue;
        const srcFile = shippedFileFor(clip.src);
        const posterFile = shippedFileFor(clip.poster);

        expect(srcFile, clip.src).toBeDefined();
        expect(posterFile, clip.poster).toBeDefined();
        expect(srcFile !== undefined && existsSync(srcFile), srcFile).toBe(true);
        expect(posterFile !== undefined && existsSync(posterFile), posterFile).toBe(true);
      }
    }
  });
});
