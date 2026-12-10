import {
  BottomSheet,
  Group,
  Host,
  HStack,
  ProgressView,
  Spacer,
  Button as SwiftUIButton,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityLabel,
  buttonStyle,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  strikethrough,
  textSelection,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { WordChange } from "@repo/features/description-diff";
import {
  CHAT_EDIT_WORDS,
  EDIT_HISTORY_READ,
  type EditHistoryRead,
  type EditVersion,
  editHistoryVersions,
  editVersionChanges,
} from "@repo/features/manager-chat-view";
import { callHeading } from "@repo/features/time-format";
import { useState } from "react";
import { font } from "./font.js";
import { GLYPH } from "./glyph.js";
import { GlyphImage } from "./glyph-label.js";
import { ProblemLine } from "./problem-line.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { type BrandColors, useColors } from "./tokens/colors.js";
import { PRESS_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

interface EditHistoryLook {
  readonly by: string;
  readonly current: EditVersion;
  readonly read: EditHistoryRead;
}

function versionHead(by: string, version: EditVersion, original: boolean): string {
  const when = `${by}, ${callHeading(version.writtenAt, Date.now())}`;

  return original ? `${CHAT_EDIT_WORDS.HISTORY_ORIGINAL} · ${when}` : when;
}

function VersionRow({
  by,
  version,
  original,
  onPick,
}: {
  readonly by: string;
  readonly version: EditVersion;
  readonly original: boolean;
  readonly onPick: () => void;
}) {
  const colors = useColors(true);
  const head = versionHead(by, version, original);

  return (
    <SwiftUIButton
      onPress={onPick}
      modifiers={[buttonStyle("plain"), accessibilityLabel(`${head}. ${version.text}`)]}
    >
      <HStack
        spacing={SPACE.S2}
        modifiers={[
          frame({ minHeight: PRESS_SIZE, maxWidth: Number.POSITIVE_INFINITY }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <VStack alignment="leading" spacing={SPACE.S1}>
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {head}
          </Text>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_TITLE }),
              foregroundStyle(colors.TEXT),
              lineLimit(1),
            ]}
          >
            {version.text}
          </Text>
        </VStack>
        <Spacer />
        <GlyphImage glyph={GLYPH.DISCLOSURE} textStyle="footnote" color={colors.TEXT_MUTED} />
      </HStack>
    </SwiftUIButton>
  );
}

function changeInk(change: WordChange, colors: BrandColors): string {
  if (change.added) return colors.COMPLETE;

  return change.removed ? colors.TEXT_MUTED : colors.TEXT;
}

function ChangedWords({
  text,
  changes,
}: {
  readonly text: string;
  readonly changes: readonly WordChange[] | undefined;
}) {
  const colors = useColors(true);
  const body = [font({ textStyle: TYPE_ROLE.ROW_TITLE }), textSelection(true)];

  if (changes === undefined)
    return <Text modifiers={[...body, foregroundStyle(colors.TEXT)]}>{text}</Text>;

  return (
    <Text modifiers={body}>
      {changes.map((change, at) => (
        <Text
          key={at}
          modifiers={[
            foregroundStyle(changeInk(change, colors)),
            ...(change.removed ? [strikethrough({ isActive: true, pattern: "solid" })] : []),
          ]}
        >
          {change.words}
        </Text>
      ))}
    </Text>
  );
}

function VersionChanges({
  by,
  versions,
  at,
  onBack,
}: {
  readonly by: string;
  readonly versions: readonly EditVersion[];
  readonly at: number;
  readonly onBack: () => void;
}) {
  const colors = useColors(true);
  const version = versions[at];

  if (version === undefined) return null;

  return (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S3_5}>
      <SwiftUIButton
        onPress={onBack}
        modifiers={[buttonStyle("plain"), accessibilityLabel(CHAT_EDIT_WORDS.HISTORY)]}
      >
        <HStack
          spacing={SPACE.S1}
          modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
        >
          <GlyphImage glyph={GLYPH.BACK} color={colors.TEXT_MUTED} />
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
              foregroundStyle(colors.TEXT),
            ]}
          >
            {CHAT_EDIT_WORDS.HISTORY}
          </Text>
        </HStack>
      </SwiftUIButton>
      <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
        {versionHead(by, version, at === versions.length - 1)}
      </Text>
      <ChangedWords text={version.text} changes={editVersionChanges(versions, at)} />
    </VStack>
  );
}

function Versions({
  look,
  onPick,
}: {
  readonly look: EditHistoryLook;
  readonly onPick: (at: number) => void;
}) {
  const colors = useColors(true);
  const { by, current, read } = look;

  if (read.state === EDIT_HISTORY_READ.READING)
    return (
      <ProgressView
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          tint(colors.TEXT_MUTED),
          accessibilityLabel(CHAT_EDIT_WORDS.HISTORY),
        ]}
      />
    );

  if (read.state === EDIT_HISTORY_READ.FAILED)
    return <ProblemLine text={CHAT_EDIT_WORDS.HISTORY_FAILED} />;

  const versions = editHistoryVersions(current, read.versions);

  if (versions.length === 0)
    return (
      <Text
        modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
      >
        {CHAT_EDIT_WORDS.HISTORY_NONE}
      </Text>
    );

  return (
    <VStack alignment="leading" spacing={0}>
      {versions.map((version, at) => (
        <VersionRow
          key={at}
          by={by}
          version={version}
          original={at === versions.length - 1}
          onPick={() => onPick(at)}
        />
      ))}
    </VStack>
  );
}

function SheetBody({ look }: { readonly look: EditHistoryLook }) {
  const colors = useColors(true);
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const { read } = look;

  if (picked !== undefined && read.state === EDIT_HISTORY_READ.READ)
    return (
      <VersionChanges
        by={look.by}
        versions={editHistoryVersions(look.current, read.versions)}
        at={picked}
        onBack={() => setPicked(undefined)}
      />
    );

  return (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S3_5}>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
        ]}
      >
        {CHAT_EDIT_WORDS.HISTORY}
      </Text>
      <Versions look={look} onPick={setPicked} />
    </VStack>
  );
}

export function EditHistorySheet({
  look,
  onDismiss,
}: {
  readonly look: EditHistoryLook | undefined;
  readonly onDismiss: () => void;
}) {
  const colors = useColors(true);
  const [shown, setShown] = useState(look);

  if (look !== undefined && look !== shown) setShown(look);

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={look !== undefined}
        onIsPresentedChange={(presented) => {
          if (!presented) onDismiss();
        }}
      >
        <Group
          modifiers={[
            presentationDetents(["medium", "large"]),
            presentationDragIndicator("visible"),
            presentationBackground(colors.RAISED),
          ]}
        >
          <Scroll bar={SCROLL_BAR.APART}>
            <VStack
              alignment="leading"
              modifiers={[
                padding({
                  horizontal: SPACE.S5,
                  top: SPACE_OFF_GRID.S7_5,
                  bottom: SPACE_OFF_GRID.S2_5,
                }),
                frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "topLeading" }),
              ]}
            >
              {shown === undefined ? null : (
                <SheetBody key={shown.current.writtenAt} look={shown} />
              )}
            </VStack>
          </Scroll>
        </Group>
      </BottomSheet>
    </Host>
  );
}
