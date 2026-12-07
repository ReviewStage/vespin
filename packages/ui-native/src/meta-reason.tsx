import { font, foregroundStyle } from "@expo/ui/swift-ui/modifiers";
import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { NativeText } from "./native-text.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { TYPE_ROLE } from "./tokens/type.js";

const SEPARATOR = " · ";

function reasonInk(colors: BrandColors, reason: ThreadReason): string {
  return reason.needsReader ? colors.ATTENTION : colors.TEXT_MUTED;
}

export function MetaReasonText({ reason }: { readonly reason: ThreadReason }) {
  const colors = useColors();

  return (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
      {SEPARATOR}
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.TIME, weight: reason.needsReader ? "semibold" : "regular" }),
          foregroundStyle(reasonInk(colors, reason)),
        ]}
      >
        {reason.words}
      </Text>
    </Text>
  );
}

export function MetaReasonWords({ reason }: { readonly reason: ThreadReason }) {
  const colors = useColors();

  return (
    <NativeText
      style={{
        color: reasonInk(colors, reason),
        fontWeight: reason.needsReader ? "600" : "400",
      }}
    >
      {reason.words}
    </NativeText>
  );
}

export function MetaReason({ reason }: { readonly reason: ThreadReason }) {
  const colors = useColors();

  return (
    <NativeText style={{ color: colors.TEXT_MUTED }}>
      {SEPARATOR}
      <MetaReasonWords reason={reason} />
    </NativeText>
  );
}
