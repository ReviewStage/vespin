import type { SidebarCardClip } from "@repo/ui";
import { TIP, type Tip } from "./tip-schedule.js";

export interface ThemedTipClip {
  readonly light: SidebarCardClip;
  readonly dark: SidebarCardClip;
}

export const TIP_CLIPS: Readonly<Partial<Record<Tip, ThemedTipClip>>> = {
  [TIP.COMMAND_PALETTE]: {
    light: {
      src: new URL("./clips/command-palette.light.mp4", import.meta.url).href,
      poster: new URL("./clips/command-palette.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/command-palette.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/command-palette.dark.webp", import.meta.url).href,
    },
  },
  [TIP.CHIEF_OF_STAFF]: {
    light: {
      src: new URL("./clips/chief-of-staff.light.mp4", import.meta.url).href,
      poster: new URL("./clips/chief-of-staff.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/chief-of-staff.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/chief-of-staff.dark.webp", import.meta.url).href,
    },
  },
  [TIP.INBOX_KEYS]: {
    light: {
      src: new URL("./clips/inbox-keys.light.mp4", import.meta.url).href,
      poster: new URL("./clips/inbox-keys.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/inbox-keys.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/inbox-keys.dark.webp", import.meta.url).href,
    },
  },
  [TIP.MENTIONS]: {
    light: {
      src: new URL("./clips/mentions.light.mp4", import.meta.url).href,
      poster: new URL("./clips/mentions.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/mentions.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/mentions.dark.webp", import.meta.url).href,
    },
  },
  [TIP.WORKING_STYLE]: {
    light: {
      src: new URL("./clips/working-style.light.mp4", import.meta.url).href,
      poster: new URL("./clips/working-style.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/working-style.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/working-style.dark.webp", import.meta.url).href,
    },
  },
  [TIP.AUTOMATIONS]: {
    light: {
      src: new URL("./clips/automations.light.mp4", import.meta.url).href,
      poster: new URL("./clips/automations.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/automations.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/automations.dark.webp", import.meta.url).href,
    },
  },
  [TIP.SLACK_MANAGERS]: {
    light: {
      src: new URL("./clips/slack-managers.light.mp4", import.meta.url).href,
      poster: new URL("./clips/slack-managers.light.webp", import.meta.url).href,
    },
    dark: {
      src: new URL("./clips/slack-managers.dark.mp4", import.meta.url).href,
      poster: new URL("./clips/slack-managers.dark.webp", import.meta.url).href,
    },
  },
};
