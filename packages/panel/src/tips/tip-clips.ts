import type { SidebarCardClip } from "@repo/ui";
import { TIP, type Tip } from "./tip-schedule.js";

export const TIP_CLIP_CDN_PREFIX =
  "https://iaomubpshw77mzxr.public.blob.vercel-storage.com/tip-clips/";

export interface ThemedTipClip {
  readonly light: SidebarCardClip;
  readonly dark: SidebarCardClip;
}

function cdnClip(srcFile: string, posterFile: string): SidebarCardClip {
  return {
    src: `${TIP_CLIP_CDN_PREFIX}${srcFile}`,
    poster: `${TIP_CLIP_CDN_PREFIX}${posterFile}`,
  };
}

export const TIP_CLIP: Readonly<Partial<Record<Tip, ThemedTipClip>>> = {
  [TIP.COMMAND_PALETTE]: {
    light: cdnClip(
      "command-palette.light.71b671296478.mp4",
      "command-palette.light.7b4ba41785fd.webp",
    ),
    dark: cdnClip(
      "command-palette.dark.7bc71963ae64.mp4",
      "command-palette.dark.7bf538e6ab31.webp",
    ),
  },
  [TIP.CHIEF_OF_STAFF]: {
    light: cdnClip(
      "chief-of-staff.light.328ecd8b7f8f.mp4",
      "chief-of-staff.light.a29705901c45.webp",
    ),
    dark: cdnClip("chief-of-staff.dark.4c97f0a5ec53.mp4", "chief-of-staff.dark.d3ebbde14784.webp"),
  },
  [TIP.INBOX_KEYS]: {
    light: cdnClip("inbox-keys.light.21993284b937.mp4", "inbox-keys.light.340896e3c80d.webp"),
    dark: cdnClip("inbox-keys.dark.9518dcea6a30.mp4", "inbox-keys.dark.8ae68f3337da.webp"),
  },
  [TIP.MENTIONS]: {
    light: cdnClip("mentions.light.e7551a1a8d12.mp4", "mentions.light.ba5ef2142502.webp"),
    dark: cdnClip("mentions.dark.408157f98314.mp4", "mentions.dark.29504df11b5a.webp"),
  },
  [TIP.WORKING_STYLE]: {
    light: cdnClip("working-style.light.b67b9fe485c4.mp4", "working-style.light.6bbccdfbc608.webp"),
    dark: cdnClip("working-style.dark.a2a19c361f4c.mp4", "working-style.dark.bbd9c011044f.webp"),
  },
  [TIP.AUTOMATIONS]: {
    light: cdnClip("automations.light.340fd5a55fed.mp4", "automations.light.91b4beffe000.webp"),
    dark: cdnClip("automations.dark.6898ffac2021.mp4", "automations.dark.a59f7ae95a12.webp"),
  },
  [TIP.SLACK_MANAGERS]: {
    light: cdnClip(
      "slack-managers.light.e837cd953f0d.mp4",
      "slack-managers.light.9a3ece109ad4.webp",
    ),
    dark: cdnClip("slack-managers.dark.f83dcd6c2307.mp4", "slack-managers.dark.61ecbd9596fa.webp"),
  },
};

export function tipClip(tip: Tip, dark: boolean): SidebarCardClip | undefined {
  const clips = TIP_CLIP[tip];

  if (clips === undefined) return undefined;

  return dark ? clips.dark : clips.light;
}
