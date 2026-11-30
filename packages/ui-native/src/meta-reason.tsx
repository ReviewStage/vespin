// meta-reason.tsx -- why something stands where it does, said after the words it follows, as the panel's `MetaReason` says it: a muted separator, then the reason, in copper where it needs the reader and the muted ink otherwise.

import { font, foregroundStyle } from "@expo/ui/swift-ui/modifiers";
import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { StyleSheet } from "react-native";
import { NativeText } from "./native-text.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { ROLE_SIZE, TYPE_ROLE } from "./tokens/type.js";

/** What stands between the words and the reason. */
const SEPARATOR = " · ";

/** The ink a reason stands in: copper where it needs the reader, as the Inbox count is drawn, the muted ink otherwise. */
function reasonInk(colors: BrandColors, reason: ThreadReason): string {
  return reason.needsReader ? colors.ATTENTION : colors.TEXT_MUTED;
}

/**
 * A reason after a SwiftUI line's words, such as an Inbox card's place: the
 * separator muted, then the reason in its ink, semibold where it needs the
 * reader, at a time's size.
 */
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

/** A reason after a React Native line's words, such as a Manager thread's summary or the rule over its replies, drawn as `MetaReasonText` draws it. */
export function MetaReason({ reason }: { readonly reason: ThreadReason }) {
  const colors = useColors();

  return (
    <NativeText style={[styles.reason, { color: colors.TEXT_MUTED }]}>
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

const styles = StyleSheet.create({
  reason: { fontSize: ROLE_SIZE.TIME },
});
