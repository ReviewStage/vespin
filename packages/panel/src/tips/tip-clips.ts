import type { SidebarCardClip } from "@repo/ui";
import { assetUrl } from "../app-platform.js";
import { TIP, type Tip } from "./tip-schedule.js";

const TIP_CLIP_STEM: Readonly<Partial<Record<Tip, string>>> = {
  [TIP.COMMAND_PALETTE]: "command-palette",
  [TIP.CHIEF_OF_STAFF]: "chief-of-staff",
  [TIP.INBOX_KEYS]: "inbox-keys",
  [TIP.MENTIONS]: "mentions",
  [TIP.WORKING_STYLE]: "working-style",
  [TIP.AUTOMATIONS]: "automations",
  [TIP.SLACK_MANAGERS]: "slack-managers",
};

export function tipClip(tip: Tip, dark: boolean): SidebarCardClip | undefined {
  const stem = TIP_CLIP_STEM[tip];

  if (stem === undefined) return undefined;
  const theme = dark ? "dark" : "light";

  return {
    src: assetUrl(`tip-clips/${stem}.${theme}.mp4`),
    poster: assetUrl(`tip-clips/${stem}.${theme}.webp`),
  };
}
