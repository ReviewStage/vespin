import { WRITE_VIA_WORDS } from "@repo/features/write-via";
import { GlyphSlot, OneLine } from "@repo/ui";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";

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
    <span className="ui-via-mark inline-flex min-w-0 items-center gap-icon-gap-compact whitespace-nowrap font-ui-regular text-caption-inline text-muted-foreground [--ui-glyph-size:var(--ui-type-caption-size)]">
      {WRITE_VIA_WORDS.VIA}
      <GlyphSlot>{mark}</GlyphSlot>
      <ReplayWords masked={masked}>
        <OneLine words={app}>{app}</OneLine>
      </ReplayWords>
    </span>
  );
}
