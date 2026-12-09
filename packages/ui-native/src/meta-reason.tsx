import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { NativeText } from "./native-text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";

const SEPARATOR = " · ";

function reasonInk(colors: BrandColors, reason: ThreadReason): string {
  return reason.needsReader ? colors.ATTENTION : colors.TEXT_MUTED;
}

export function MetaReason({ reason }: { readonly reason: ThreadReason }) {
  const colors = useColors();

  return (
    <NativeText style={{ color: colors.TEXT_MUTED }}>
      {SEPARATOR}
      <NativeText
        style={{
          color: reasonInk(colors, reason),
          fontWeight: reason.needsReader ? "600" : "400",
        }}
      >
        {reason.words}
      </NativeText>
    </NativeText>
  );
}
