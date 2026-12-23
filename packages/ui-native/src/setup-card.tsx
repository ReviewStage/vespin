import { HStack, Image, ViewThatFits, VStack } from "@expo/ui/swift-ui";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  fixedSize,
  foregroundStyle,
  frame,
  onGeometryChange,
  textSelection,
} from "@expo/ui/swift-ui/modifiers";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import { SETUP_CARD_WORDS } from "@repo/features/setup-card-model";
import { type ReactNode, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { GlyphPress } from "./ask-card.js";
import { AskNote } from "./ask-note.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { Card } from "./card.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import type { IntegrationMarkAsset } from "./integration-marks.js";
import { replayPrivate } from "./interactions.js";
import { MANAGER_FACE_SEAT, ManagerFace } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { ConnectionBody, type ConnectionLine, ConnectionMark } from "./settings-form.js";
import { FoldedAskCard } from "./settled-ask.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const SETUP_CARD_ID = "setup-card";

const SETUP_PRESS = {
  SETTINGS: { label: SETUP_CARD_WORDS.SETTINGS, testId: "setup-settings" },
  DISMISS: { label: SETUP_CARD_WORDS.NOT_NOW, testId: "setup-dismiss" },
} as const;

export type SetupCardMark =
  | { readonly asset: IntegrationMarkAsset; readonly glyph?: undefined; readonly face?: undefined }
  | { readonly glyph: Glyph; readonly asset?: undefined; readonly face?: undefined }
  | { readonly face: ManagerFaceValue; readonly asset?: undefined; readonly glyph?: undefined };

export interface SetupCardAct {
  readonly label: string;
  readonly quiet?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly onPress: () => void;
}

function SetupLead({ mark }: { readonly mark: SetupCardMark }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.CONNECTION);

  if (mark.asset !== undefined) return <ConnectionMark mark={mark.asset} />;

  if (mark.face !== undefined) {
    return <ManagerFace face={mark.face} size={size} seat={MANAGER_FACE_SEAT.WORDS} />;
  }

  return (
    <Image
      {...glyphImage(mark.glyph)}
      size={size}
      color={colors.TEXT_MUTED}
      modifiers={[accessibilityHidden()]}
    />
  );
}

function SetupActButton({ act }: { readonly act: SetupCardAct }) {
  return (
    <Button
      label={act.label}
      look={act.quiet === true ? BUTTON_LOOK.PLAIN : BUTTON_LOOK.BORDERED}
      size={BUTTON_SIZE.SMALL}
      disabled={act.disabled}
      onPress={act.onPress}
    />
  );
}

function SetupActs({
  act,
  edit,
}: {
  readonly act: SetupCardAct;
  readonly edit: SetupCardAct | undefined;
}) {
  return (
    <HStack spacing={SPACE.S1} modifiers={[fixedSize()]}>
      <SetupActButton act={act} />
      {edit === undefined ? null : <SetupActButton act={edit} />}
    </HStack>
  );
}

function SetupPresses({
  act,
  edit,
  onSettings,
  onDismiss,
}: {
  readonly act: SetupCardAct | undefined;
  readonly edit: SetupCardAct | undefined;
  readonly onSettings: (() => void) | undefined;
  readonly onDismiss: (() => void) | undefined;
}) {
  if (act === undefined && onSettings === undefined && onDismiss === undefined) return null;

  return (
    <HStack spacing={SPACE.S1} modifiers={[fixedSize()]}>
      {act === undefined ? null : <SetupActs act={act} edit={edit} />}
      {onSettings === undefined ? null : (
        <GlyphPress glyph={GLYPH.SETTINGS} {...SETUP_PRESS.SETTINGS} onPress={onSettings} />
      )}
      {onDismiss === undefined ? null : (
        <GlyphPress glyph={GLYPH.CLOSE} {...SETUP_PRESS.DISMISS} onPress={onDismiss} />
      )}
    </HStack>
  );
}

export interface SetupCardFile {
  readonly name: string;
  readonly text: string;
}

function SetupFile({ file }: { readonly file: SetupCardFile }) {
  const colors = useColors();
  const tallest = LAYOUT_SIZE.SETUP_FILE;
  const [height, setHeight] = useState<number>(tallest);

  return (
    <FoldedAskCard label={file.name}>
      <Scroll bar={SCROLL_BAR.APART} modifiers={[frame({ height: Math.min(height, tallest) })]}>
        <Text
          modifiers={[
            replayPrivate(),
            font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
            foregroundStyle(colors.TEXT_BODY),
            textSelection(true),
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            onGeometryChange((drawn) => setHeight(drawn.height)),
          ]}
        >
          {file.text}
        </Text>
      </Scroll>
    </FoldedAskCard>
  );
}

export function SetupCard({
  mark,
  title,
  lines,
  file,
  settled,
  act,
  edit,
  onSettings,
  onDismiss,
  note,
}: {
  readonly mark: SetupCardMark;
  readonly title: string;
  readonly lines: readonly ConnectionLine[];
  readonly file?: SetupCardFile | undefined;
  readonly settled: boolean;
  readonly act?: SetupCardAct | undefined;
  readonly edit?: SetupCardAct | undefined;
  readonly onSettings?: (() => void) | undefined;
  readonly onDismiss?: (() => void) | undefined;
  readonly note?: string | undefined;
}) {
  const body = (end: ReactNode) => (
    <ConnectionBody
      lead={<SetupLead mark={mark} />}
      name={title}
      lines={lines}
      end={end}
      muted={settled}
      wrapsName
    />
  );

  const inRow = body(
    <SetupPresses act={act} edit={edit} onSettings={onSettings} onDismiss={onDismiss} />,
  );

  return (
    <Card modifiers={[accessibilityIdentifier(SETUP_CARD_ID)]}>
      {act === undefined ? (
        inRow
      ) : (
        <ViewThatFits axes="horizontal">
          {inRow}
          <VStack alignment="leading" spacing={SPACE.S2}>
            {body(
              <SetupPresses
                act={undefined}
                edit={undefined}
                onSettings={onSettings}
                onDismiss={onDismiss}
              />,
            )}
            <SetupActs act={act} edit={edit} />
          </VStack>
        </ViewThatFits>
      )}
      {file === undefined ? null : <SetupFile file={file} />}
      {note === undefined ? null : <AskNote words={note} />}
    </Card>
  );
}
