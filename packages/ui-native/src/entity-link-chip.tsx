import {
  type Entity,
  entityKindName,
  entityOfDestination,
  entityWordHeard,
} from "@repo/features/entity-kind";
import { type LinkDestination, linkOf, pullRequestAddressOf } from "@repo/features/link-grammar";
import { heldChipName } from "@repo/features/place-chip-model";
import { StyleSheet, View } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import { useLinkHoldMenu, usePullRequestHoldPreview } from "./chip-hold.js";
import { ChipMarkView, ChipSymbol, useChipMarkOf } from "./chip-mark.js";
import { CHIP_MARK, entityFound } from "./chip-mark-model.js";
import { useChipNames } from "./chip-names.js";
import { useChipPullRequest } from "./chip-pull-requests.js";
import { ContextMenu } from "./context-menu.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { GLYPH } from "./glyph.js";
import { NativeText as Text } from "./native-text.js";
import { Press } from "./press.js";
import { pullRequestChipLook } from "./pull-request-chip-model.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TEXT_SIZE } from "./tokens/type.js";

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: GLYPH_GAP.COMPACT,
    paddingHorizontal: SPACE_OFF_GRID.S1_5,
    paddingVertical: SPACE_OFF_GRID.S0_5,
    borderRadius: RADIUS.S,
    flexShrink: 1,
    maxWidth: "100%",
  },
  label: {
    flexShrink: 1,
    fontSize: TEXT_SIZE.FOOTNOTE,
    fontWeight: "500",
  },
  held: {
    flexShrink: 1,
    maxWidth: "100%",
  },
  guest: {
    flexDirection: "row",
    alignItems: "center",
    gap: SPACE.S1,
    flexShrink: 1,
  },
});

export function PlaceLinkChip({
  place,
  workspace,
  fallback,
  onOpenLink,
}: {
  readonly place: LinkDestination;
  readonly workspace: string;
  readonly fallback?: string | undefined;
  readonly onOpenLink: (href: string) => void;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const markOf = useChipMarkOf();
  const href = linkOf(place, workspace);
  const entity: Entity = entityOfDestination(place);
  const { names: known, foundTaskId, mark: namedMark } = useChipNames(entity, workspace);
  const resolved = entityFound(entity, foundTaskId);
  const bare = fallback === undefined;
  const fallbackName = fallback ?? entityKindName(entity.kind);

  const label =
    known === undefined ? fallbackName : heldChipName(entity, fallbackName, bare, known);

  const mark = namedMark ?? markOf(resolved);
  const word = entityWordHeard(entity.kind, label);
  const heard = word === undefined ? label : `${word} ${label}`;

  return (
    <Press
      accessibilityRole="link"
      accessibilityLabel={heard}
      onPress={() => onOpenLink(href)}
      style={[styles.chip, { backgroundColor: colors.FILL_STRONG }]}
    >
      {mark === undefined ? (
        <ChipSymbol
          glyph={ENTITY_GLYPH[entity.kind]}
          size={MARK_SIZE.INLINE_GLYPH}
          color={colors.TEXT_MUTED}
        />
      ) : (
        <ChipMarkView mark={mark} size={MARK_SIZE.INLINE_GLYPH} colors={colors} />
      )}
      <Text numberOfLines={stacked ? undefined : 1} style={[styles.label, { color: colors.TEXT }]}>
        {label}
      </Text>
    </Press>
  );
}

export function PullRequestLinkChip({
  url,
  onOpenLink,
}: {
  readonly url: string;
  readonly onOpenLink: (href: string) => void;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const address = pullRequestAddressOf(url);
  const synced = useChipPullRequest(url);
  const onOpen = () => onOpenLink(url);
  const menu = useLinkHoldMenu(url, onOpen);
  const preview = usePullRequestHoldPreview({ page: url, onOpen });

  if (address === undefined) return null;

  const look = synced === undefined ? undefined : pullRequestChipLook(synced);
  const label = look?.words ?? `#${address.number}`;
  const glyph = look?.glyph ?? GLYPH.PULL_REQUEST;
  const iconColor = look === undefined ? colors.TEXT_MUTED : toneColor(colors, look.tone);
  const heard = look?.heard ?? `Pull request #${address.number}`;

  return (
    <ContextMenu
      key={url}
      groups={menu}
      title={preview === undefined ? label : undefined}
      preview={preview}
      corner={RADIUS.S}
      style={styles.held}
    >
      <Press
        accessibilityRole="link"
        accessibilityLabel={heard}
        onPress={onOpen}
        style={[styles.chip, { backgroundColor: colors.FILL_STRONG }]}
      >
        <ChipSymbol glyph={glyph} size={MARK_SIZE.INLINE_GLYPH} color={iconColor} />
        <Text
          numberOfLines={stacked ? undefined : 1}
          style={[styles.label, { color: colors.TEXT }]}
        >
          {label}
        </Text>
      </Press>
    </ContextMenu>
  );
}

export function SlackGuestChip({
  name,
  picture,
}: {
  readonly name: string;
  readonly picture?: string | undefined;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  return (
    <View style={[styles.chip, { backgroundColor: colors.FILL_STRONG }]}>
      <ChipMarkView
        mark={{ kind: CHIP_MARK.FACE, name, picture }}
        size={MARK_SIZE.INLINE_GLYPH}
        colors={colors}
      />
      <Text numberOfLines={stacked ? undefined : 1} style={[styles.label, { color: colors.TEXT }]}>
        {name}
      </Text>
    </View>
  );
}
