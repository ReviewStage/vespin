import { CHIP_REACH, reachedChipName } from "@repo/features/chip-reach";
import {
  type Entity,
  entityKindName,
  entityOfDestination,
  entityWordHeard,
} from "@repo/features/entity-kind";
import { type LinkDestination, linkOf, pullRequestAddressOf } from "@repo/features/link-grammar";
import { heldChipName } from "@repo/features/place-chip-model";
import type { ReactNode } from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { useAccessibilitySize } from "./accessibility.js";
import {
  type ChipPreview,
  useHoldPreview,
  useLinkHoldMenu,
  usePullRequestHoldPreview,
} from "./chip-hold.js";
import { ChipMarkView, ChipSymbol } from "./chip-mark.js";
import { CHIP_MARK, entityFound } from "./chip-mark-model.js";
import { useChipMark } from "./chip-marks-held.js";
import { useChipNames } from "./chip-names.js";
import { useChipPullRequest } from "./chip-pull-requests.js";
import { closedChipMenu } from "./closed-chip-model.js";
import { ContextMenu } from "./context-menu.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import { GLYPH } from "./glyph.js";
import { useLinkStanding } from "./link-standings.js";
import { NativeText as Text } from "./native-text.js";
import { pullRequestChipLook } from "./pull-request-chip-model.js";
import { ReplayPrivate } from "./replay-private.js";
import type { LongPressGroup } from "./row-menu-model.js";
import { toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, RADIUS, SPACE_OFF_GRID } from "./tokens/space.js";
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
  masked: {
    flexShrink: 1,
  },
  held: {
    flexShrink: 1,
    maxWidth: "100%",
  },
});

function LinkChip({
  menu,
  preview,
  onPress,
  heard,
  mark,
  label,
  muted = false,
}: {
  readonly menu: readonly LongPressGroup[];
  readonly preview: ChipPreview | undefined;
  readonly onPress: (() => void) | undefined;
  readonly heard: string;
  readonly mark: ReactNode;
  readonly label: string;
  readonly muted?: boolean | undefined;
}) {
  return (
    <ContextMenu
      groups={menu}
      title={preview === undefined ? label : undefined}
      preview={preview}
      corner={RADIUS.S}
      style={styles.held}
      onPress={onPress}
    >
      <ChipBody
        mark={mark}
        label={label}
        muted={muted}
        accessible
        accessibilityRole={onPress === undefined ? "text" : "link"}
        accessibilityLabel={heard}
        onAccessibilityTap={onPress}
      />
    </ContextMenu>
  );
}

function ChipBody({
  mark,
  label,
  muted = false,
  ...heard
}: {
  readonly mark: ReactNode;
  readonly label: string;
  readonly muted?: boolean | undefined;
} & Omit<ViewProps, "style" | "children">) {
  const colors = useColors();
  const stacked = useAccessibilitySize();

  return (
    <View {...heard} style={[styles.chip, { backgroundColor: colors.FILL_STRONG }]}>
      {mark}
      <ReplayPrivate style={styles.masked}>
        <Text
          numberOfLines={stacked ? undefined : 1}
          style={[styles.label, { color: muted ? colors.TEXT_MUTED : colors.TEXT }]}
        >
          {label}
        </Text>
      </ReplayPrivate>
    </View>
  );
}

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
  const href = linkOf(place, workspace);
  const entity: Entity = entityOfDestination(place);
  const named = useChipNames(entity, workspace);
  const { names: known, foundTaskId, mark: namedMark } = named;
  const reach = named.reach ?? CHIP_REACH.OPEN;
  const closed = reach === CHIP_REACH.CLOSED;
  const heldMark = useChipMark(entityFound(entity, foundTaskId));
  const bare = fallback === undefined;
  const fallbackName = fallback ?? entityKindName(entity.kind);

  const live = known === undefined ? fallbackName : heldChipName(entity, fallbackName, bare, known);

  const label = reachedChipName(reach, live, fallbackName, entity.kind);
  const mark = reach === CHIP_REACH.OPEN ? (namedMark ?? heldMark) : undefined;
  const word = entityWordHeard(entity.kind, label);
  const heard = word === undefined ? label : `${word} ${label}`;

  const onOpen = () => onOpenLink(href);
  const onPress = closed ? undefined : onOpen;
  const menu = useLinkHoldMenu(href, onPress);
  const card = useHoldPreview(named.card?.preview(label), onOpen);

  return (
    <LinkChip
      key={href}
      menu={closed ? closedChipMenu(entity.kind) : menu}
      preview={closed ? undefined : card}
      onPress={onPress}
      heard={heard}
      label={label}
      muted={closed}
      mark={
        mark === undefined ? (
          <ChipSymbol
            glyph={closed ? GLYPH.CLOSED_CHIP : ENTITY_GLYPH[entity.kind]}
            size={MARK_SIZE.INLINE_GLYPH}
            color={colors.TEXT_MUTED}
          />
        ) : (
          <ChipMarkView mark={mark} size={MARK_SIZE.INLINE_GLYPH} colors={colors} />
        )
      }
    />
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
  const address = pullRequestAddressOf(url);
  const synced = useChipPullRequest(url);
  const standing = useLinkStanding(url);
  const onOpen = () => onOpenLink(url);
  const menu = useLinkHoldMenu(url, onOpen);
  const preview = usePullRequestHoldPreview({ page: url, standing, onOpen });

  if (address === undefined) return null;

  const facts = synced ?? standing?.pullRequest;
  const look = facts === undefined ? undefined : pullRequestChipLook(facts);
  const label = look?.words ?? `#${address.number}`;
  const glyph = look?.glyph ?? GLYPH.PULL_REQUEST;
  const iconColor = look === undefined ? colors.TEXT_MUTED : toneColor(colors, look.tone);
  const heard = look?.heard ?? `Pull request #${address.number}`;

  return (
    <LinkChip
      key={url}
      menu={menu}
      preview={preview}
      onPress={onOpen}
      heard={heard}
      label={label}
      mark={<ChipSymbol glyph={glyph} size={MARK_SIZE.INLINE_GLYPH} color={iconColor} />}
    />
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

  return (
    <ChipBody
      label={name}
      mark={
        <ChipMarkView
          mark={{ kind: CHIP_MARK.FACE, name, picture }}
          size={MARK_SIZE.INLINE_GLYPH}
          colors={colors}
        />
      }
    />
  );
}
