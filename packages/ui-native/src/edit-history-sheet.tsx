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
  disabled,
  foregroundStyle,
  frame,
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
import { GLYPH, type Glyph } from "./glyph.js";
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

function StepPress({
  glyph,
  label,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly onPress: (() => void) | undefined;
}) {
  const colors = useColors(true);

  return (
    <SwiftUIButton
      onPress={onPress ?? (() => undefined)}
      modifiers={[buttonStyle("plain"), disabled(onPress === undefined), accessibilityLabel(label)]}
    >
      <HStack
        modifiers={[
          frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ]}
      >
        <GlyphImage
          glyph={glyph}
          color={onPress === undefined ? colors.CHIP_EDGE_STRONG : colors.TEXT}
        />
      </HStack>
    </SwiftUIButton>
  );
}

function VersionChanges({
  by,
  versions,
  at,
  onStep,
}: {
  readonly by: string;
  readonly versions: readonly EditVersion[];
  readonly at: number;
  readonly onStep: (next: number) => void;
}) {
  const colors = useColors(true);
  const version = versions[at];

  if (version === undefined) return null;

  return (
    <VStack alignment="leading" spacing={SPACE_OFF_GRID.S3_5}>
      <HStack spacing={SPACE.S1}>
        <VStack alignment="leading" spacing={SPACE.S1}>
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
              foregroundStyle(colors.TEXT),
            ]}
          >
            {CHAT_EDIT_WORDS.HISTORY}
          </Text>
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {versionHead(by, version, at === versions.length - 1)}
          </Text>
        </VStack>
        <Spacer />
        <StepPress
          glyph={GLYPH.BACK}
          label={CHAT_EDIT_WORDS.HISTORY_OLDER}
          onPress={at < versions.length - 1 ? () => onStep(at + 1) : undefined}
        />
        <StepPress
          glyph={GLYPH.DISCLOSURE}
          label={CHAT_EDIT_WORDS.HISTORY_NEWER}
          onPress={at > 0 ? () => onStep(at - 1) : undefined}
        />
      </HStack>
      <ChangedWords text={version.text} changes={editVersionChanges(versions, at)} />
    </VStack>
  );
}

function SheetBody({ look }: { readonly look: EditHistoryLook }) {
  const colors = useColors(true);
  const [at, setAt] = useState(0);
  const { by, current, read } = look;

  const versions =
    read.state === EDIT_HISTORY_READ.READ ? editHistoryVersions(current, read.versions) : [];

  if (versions.length > 0) {
    return (
      <VersionChanges
        by={by}
        versions={versions}
        at={Math.min(at, versions.length - 1)}
        onStep={setAt}
      />
    );
  }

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
      {read.state === EDIT_HISTORY_READ.READING ? (
        <ProgressView
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY }),
            tint(colors.TEXT_MUTED),
            accessibilityLabel(CHAT_EDIT_WORDS.HISTORY),
          ]}
        />
      ) : read.state === EDIT_HISTORY_READ.FAILED ? (
        <ProblemLine text={CHAT_EDIT_WORDS.HISTORY_FAILED} />
      ) : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {CHAT_EDIT_WORDS.HISTORY_NONE}
        </Text>
      )}
    </VStack>
  );
}

interface EditHistorySheetProps {
  readonly look: EditHistoryLook | undefined;
  readonly onDismiss: () => void;
}

export function EditHistorySheet(props: EditHistorySheetProps) {
  const presented = props.look !== undefined;
  const [mounted, setMounted] = useState(presented);

  if (presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return <EditHistorySheetBody {...props} />;
}

function EditHistorySheetBody({ look, onDismiss }: EditHistorySheetProps) {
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
