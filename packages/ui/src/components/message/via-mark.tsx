import { WRITE_VIA_WORDS } from "@repo/features/write-via";
import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { ReplayUnmask, ReplayWords } from "../../session-replay-marks.js";
import { GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { OneLine } from "../one-line/one-line.js";

export function ViaMark({
  app,
  mark,
  masked = false,
}: {
  app: string;
  mark: ReactNode;
  masked?: boolean | undefined;
}): React.JSX.Element {
  return (
    <span className="ui-via-mark inline-flex min-w-0 items-center gap-icon-gap-compact whitespace-nowrap font-ui-regular text-caption-inline text-muted-foreground">
      <ReplayUnmask>{WRITE_VIA_WORDS.VIA}</ReplayUnmask>
      <GlyphSlot size={ICON_SIZE.SMALL}>{mark}</GlyphSlot>
      <ReplayWords masked={masked}>
        <OneLine words={app}>{app}</OneLine>
      </ReplayWords>
    </span>
  );
}
