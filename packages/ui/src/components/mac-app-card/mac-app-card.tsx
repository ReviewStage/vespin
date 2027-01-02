import { STATUS_TONE } from "@repo/brand/status-tone";
import type { ReactNode } from "react";
import { APP_ICON_SIZE, AppIcon } from "../app-icon/app-icon.js";
import {
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardRow,
} from "../hover-card/hover-card.js";

const WORDS = {
  IN_USE: "In use",
  MACHINE: "Machine",
  ALLOWED: "Allowed",
  ALWAYS: "Always",
  ASK_EACH_TIME: "Ask each time",
} as const;

export function MacAppCard({
  name,
  bundleId,
  iconSrc,
  inUse = false,
  machine,
  alwaysAllowed,
}: {
  name: string;
  bundleId?: string | undefined;
  iconSrc?: string | undefined;
  inUse?: boolean | undefined;
  machine?: ReactNode;
  alwaysAllowed?: boolean | undefined;
}): React.JSX.Element {
  return (
    <HoverCard data-mac-app-card="">
      <HoverCardHead
        glyph={<AppIcon src={iconSrc} size={APP_ICON_SIZE.LINE} />}
        name={name}
        sub={bundleId === undefined || bundleId === name ? undefined : bundleId}
        corner={inUse ? WORDS.IN_USE : undefined}
        cornerTone={inUse ? STATUS_TONE.WORKING : undefined}
      />
      {machine === undefined ? null : (
        <HoverCardRow look={HOVER_CARD_ROW_LOOK.DETAIL} label={WORDS.MACHINE} end={machine} />
      )}
      {alwaysAllowed === undefined ? null : (
        <HoverCardRow
          look={HOVER_CARD_ROW_LOOK.DETAIL}
          label={WORDS.ALLOWED}
          end={alwaysAllowed ? WORDS.ALWAYS : WORDS.ASK_EACH_TIME}
        />
      )}
    </HoverCard>
  );
}
