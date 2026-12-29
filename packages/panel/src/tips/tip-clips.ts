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
      "command-palette.light.eb8fb4760a3e.mp4",
      "command-palette.light.641a38379958.webp",
    ),
    dark: cdnClip(
      "command-palette.dark.d7c847504d06.mp4",
      "command-palette.dark.baa659e06527.webp",
    ),
  },
  [TIP.CHIEF_OF_STAFF]: {
    light: cdnClip(
      "chief-of-staff.light.9a351ddbbcda.mp4",
      "chief-of-staff.light.6463f7ff782c.webp",
    ),
    dark: cdnClip("chief-of-staff.dark.65c19ddfaad9.mp4", "chief-of-staff.dark.28a92e6db96c.webp"),
  },
  [TIP.INBOX_KEYS]: {
    light: cdnClip("inbox-keys.light.ad7f8f5f32e5.mp4", "inbox-keys.light.8835a7a251f2.webp"),
    dark: cdnClip("inbox-keys.dark.b31419b97487.mp4", "inbox-keys.dark.3fd422c82fb5.webp"),
  },
  [TIP.MENTIONS]: {
    light: cdnClip("mentions.light.dcf0e5502648.mp4", "mentions.light.afca9029c512.webp"),
    dark: cdnClip("mentions.dark.7c980abafe1d.mp4", "mentions.dark.ca8ea150d2f3.webp"),
  },
  [TIP.WORKING_STYLE]: {
    light: cdnClip("working-style.light.b5300e946b7d.mp4", "working-style.light.3e03fc96cf32.webp"),
    dark: cdnClip("working-style.dark.43c05d884add.mp4", "working-style.dark.4b596785c5c6.webp"),
  },
  [TIP.AUTOMATIONS]: {
    light: cdnClip("automations.light.7309da0dc2e4.mp4", "automations.light.1bc899bf82c6.webp"),
    dark: cdnClip("automations.dark.11715236deb3.mp4", "automations.dark.21802a04fdea.webp"),
  },
  [TIP.SLACK_MANAGERS]: {
    light: cdnClip(
      "slack-managers.light.8e6021548f5f.mp4",
      "slack-managers.light.fa745fd1a982.webp",
    ),
    dark: cdnClip("slack-managers.dark.2185f141354c.mp4", "slack-managers.dark.45b51caad5cb.webp"),
  },
};

export function tipClip(tip: Tip, dark: boolean): SidebarCardClip | undefined {
  const clips = TIP_CLIP[tip];

  if (clips === undefined) return undefined;

  return dark ? clips.dark : clips.light;
}
