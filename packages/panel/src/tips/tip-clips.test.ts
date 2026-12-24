import { describe, expect, test } from "vitest";
import { TIP_CLIP_CDN_PREFIX, tipClip } from "./tip-clips.js";
import { TIP, TIP_ORDER } from "./tip-schedule.js";

function cdnPattern(tip: string, theme: "light" | "dark", extension: "mp4" | "webp"): RegExp {
  const escaped = TIP_CLIP_CDN_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return new RegExp(`^${escaped}${tip}\\.${theme}\\.[0-9a-f]{12}\\.${extension}$`);
}

describe("tip clips", () => {
  test("serve content-hashed light and dark CDN URLs for every non-iPhone tip", () => {
    for (const tip of TIP_ORDER) {
      if (tip === TIP.IPHONE) {
        expect(tipClip(tip, false)).toBeUndefined();
        expect(tipClip(tip, true)).toBeUndefined();
        continue;
      }

      for (const dark of [false, true]) {
        const theme = dark ? "dark" : "light";
        const clip = tipClip(tip, dark);

        expect(clip).toBeDefined();

        if (clip === undefined) continue;
        expect(clip.src).toMatch(cdnPattern(tip, theme, "mp4"));
        expect(clip.poster).toMatch(cdnPattern(tip, theme, "webp"));
      }
    }
  });
});
