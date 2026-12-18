import {
  BottomSheet,
  Group,
  Host,
  HStack,
  Image,
  Spacer,
  TextField,
  useNativeState,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  background,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  resizable,
  scrollDismissesKeyboard,
  textFieldStyle,
} from "@expo/ui/swift-ui/modifiers";
import { MACHINE_ASK_DECISION, type MachineAskDecision } from "@repo/features/machine-ask-wire";
import { timeLeftText } from "@repo/features/time-format";
import { type ReactNode, useState } from "react";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { replayPrivate } from "./replay-private.js";
import type { MenuPhotoFile } from "./row-menu-model.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useTickingNow } from "./ticking-now.js";
import { useColors } from "./tokens/colors.js";
import { MARK_SIZE, RADIUS, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const MACHINE_ASK_WORDS = {
  SHELL: "Run this command?",
  app: (app: string) => `Let agents use ${app}?`,
  APP_DETAIL: "The agent sees and controls this app's windows.",
  left: (left: string) => `${left} left`,
  TIMED_OUT: "Timed out",
  ONCE: "Allow once",
  ALWAYS: "Always allow",
  DENY_ASK: "Deny…",
  DENY: "Deny",
  BACK: "Back",
  DENY_TITLE: "Deny this ask?",
  NOTE: "Tell the agent why (optional)",
} as const;

const ASK_FACE = { ASK: "ask", DENY: "deny" } as const;

type AskFace = (typeof ASK_FACE)[keyof typeof ASK_FACE];

interface MachineAskSheetApp {
  readonly name: string;
  readonly bundleId?: string | undefined;
  readonly icon?: MenuPhotoFile | undefined;
}

type MachineAskSheetSubject = { readonly command: string } | { readonly app: MachineAskSheetApp };

type MachineAskSheetProps = {
  readonly presented: boolean;
  readonly machine: string;
  readonly subject: MachineAskSheetSubject;
  readonly expiresAt: number;
  readonly onAllow: (decision: MachineAskDecision) => void;
  readonly onDeny: (note: string | undefined) => void;
  readonly onDismiss: () => void;
};

function AskHead({ machine, expiresAt }: { readonly machine: string; readonly expiresAt: number }) {
  const colors = useColors();
  const now = useTickingNow(true);

  const standing =
    now >= expiresAt
      ? MACHINE_ASK_WORDS.TIMED_OUT
      : MACHINE_ASK_WORDS.left(timeLeftText(expiresAt - now));

  return (
    <HStack spacing={SPACE_OFF_GRID.S2_5}>
      <Image
        {...glyphImage(GLYPH.MAC)}
        size={MARK_SIZE.GLYPH}
        color={colors.TEXT_MUTED}
        modifiers={[accessibilityHidden()]}
      />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
          foregroundStyle(colors.TEXT_MUTED),
          lineLimit(1),
        ]}
      >
        {machine}
      </Text>
      <Spacer />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_TITLE }),
          foregroundStyle(colors.TEXT_MUTED),
          monospacedDigit(),
        ]}
      >
        {standing}
      </Text>
    </HStack>
  );
}

function AskTitle({ words }: { readonly words: string }) {
  const colors = useColors();

  return (
    <Text
      modifiers={[
        font({ textStyle: "title2", weight: "bold" }),
        foregroundStyle(colors.TEXT),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
      ]}
    >
      {words}
    </Text>
  );
}

function AskApp({ app }: { readonly app: MachineAskSheetApp }) {
  const colors = useColors();

  return (
    <HStack spacing={SPACE_OFF_GRID.S2_5}>
      {app.icon === undefined ? (
        <Image
          {...glyphImage(GLYPH.APP)}
          size={MARK_SIZE.APP_ICON}
          color={colors.TEXT_MUTED}
          modifiers={[accessibilityHidden()]}
        />
      ) : (
        <Image
          uiImage={app.icon}
          modifiers={[
            resizable(),
            frame({ width: MARK_SIZE.APP_ICON, height: MARK_SIZE.APP_ICON }),
            accessibilityHidden(),
          ]}
        />
      )}
      <VStack alignment="leading" spacing={SPACE_OFF_GRID.S0_5}>
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(colors.TEXT)]}>
          {app.name}
        </Text>
        {app.bundleId === undefined ? null : (
          <Text
            modifiers={[
              font({ textStyle: TYPE_ROLE.ROW_LINE }),
              foregroundStyle(colors.TEXT_MUTED),
            ]}
          >
            {app.bundleId}
          </Text>
        )}
      </VStack>
      <Spacer />
    </HStack>
  );
}

function AskSubject({ subject }: { readonly subject: MachineAskSheetSubject }) {
  const colors = useColors();

  if (!("command" in subject)) {
    return (
      <>
        <AskApp app={subject.app} />
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {MACHINE_ASK_WORDS.APP_DETAIL}
        </Text>
      </>
    );
  }

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_TITLE, design: "monospaced" }),
        foregroundStyle(colors.TEXT),
        replayPrivate(),
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        padding({ all: SPACE.S3 }),
        background(
          colors.GROUPED,
          SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
        ),
      ]}
    >
      {subject.command}
    </Text>
  );
}

function SheetFace({ says, acts }: { readonly says: ReactNode; readonly acts: ReactNode }) {
  return (
    <VStack spacing={SPACE.S4}>
      <Scroll bar={SCROLL_BAR.APART} modifiers={[scrollDismissesKeyboard("interactively")]}>
        <VStack
          alignment="leading"
          spacing={SPACE.S4}
          modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" })]}
        >
          {says}
        </VStack>
      </Scroll>
      <VStack spacing={SPACE_OFF_GRID.S2_5}>{acts}</VStack>
    </VStack>
  );
}

function AskFaceView({
  machine,
  subject,
  expiresAt,
  onAllow,
  onDenyAsk,
}: Pick<MachineAskSheetProps, "machine" | "subject" | "expiresAt" | "onAllow"> & {
  readonly onDenyAsk: () => void;
}) {
  return (
    <SheetFace
      says={
        <>
          <AskHead machine={machine} expiresAt={expiresAt} />
          <AskTitle
            words={
              "command" in subject
                ? MACHINE_ASK_WORDS.SHELL
                : MACHINE_ASK_WORDS.app(subject.app.name)
            }
          />
          <AskSubject subject={subject} />
        </>
      }
      acts={
        <>
          <Button
            label={MACHINE_ASK_WORDS.ONCE}
            size={BUTTON_SIZE.LARGE}
            wide
            onPress={() => onAllow(MACHINE_ASK_DECISION.ALLOW_ONCE)}
          />
          <Button
            label={MACHINE_ASK_WORDS.ALWAYS}
            look={BUTTON_LOOK.BORDERED}
            size={BUTTON_SIZE.LARGE}
            wide
            onPress={() => onAllow(MACHINE_ASK_DECISION.ALLOW_ALWAYS)}
          />
          <Button
            label={MACHINE_ASK_WORDS.DENY_ASK}
            look={BUTTON_LOOK.PLAIN}
            size={BUTTON_SIZE.LARGE}
            destructive
            wide
            onPress={onDenyAsk}
          />
        </>
      }
    />
  );
}

function DenyFaceView({
  onDeny,
  onBack,
}: {
  readonly onDeny: (note: string | undefined) => void;
  readonly onBack: () => void;
}) {
  const colors = useColors();
  const note = useNativeState("");
  const [words, setWords] = useState("");

  return (
    <SheetFace
      says={
        <>
          <AskTitle words={MACHINE_ASK_WORDS.DENY_TITLE} />
          <TextField
            text={note}
            placeholder={MACHINE_ASK_WORDS.NOTE}
            onTextChange={setWords}
            modifiers={[
              replayPrivate(),
              textFieldStyle("plain"),
              font({ textStyle: TYPE_ROLE.ROW_TITLE }),
              foregroundStyle(colors.TEXT),
              padding({ all: SPACE.S3 }),
              background(
                colors.GROUPED,
                SwiftModifiers.shapes.roundedRectangle({ cornerRadius: RADIUS.L }),
              ),
            ]}
          />
        </>
      }
      acts={
        <>
          <Button
            label={MACHINE_ASK_WORDS.DENY}
            size={BUTTON_SIZE.LARGE}
            destructive
            wide
            onPress={() => onDeny(words.trim() === "" ? undefined : words.trim())}
          />
          <Button
            label={MACHINE_ASK_WORDS.BACK}
            look={BUTTON_LOOK.PLAIN}
            size={BUTTON_SIZE.LARGE}
            wide
            onPress={onBack}
          />
        </>
      }
    />
  );
}

export function MachineAskSheet({
  presented,
  machine,
  subject,
  expiresAt,
  onAllow,
  onDeny,
  onDismiss,
}: MachineAskSheetProps) {
  const colors = useColors();
  const [face, setFace] = useState<AskFace>(ASK_FACE.ASK);

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={presented}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
        onDismiss={() => setFace(ASK_FACE.ASK)}
      >
        <Group
          modifiers={[
            presentationDetents(["medium", "large"]),
            presentationDragIndicator("visible"),
            presentationBackground(colors.RAISED),
          ]}
        >
          <VStack
            modifiers={[
              padding({
                horizontal: SPACE.S5,
                top: SPACE_OFF_GRID.S7_5,
                bottom: SPACE_OFF_GRID.S2_5,
              }),
            ]}
          >
            {face === ASK_FACE.DENY ? (
              <DenyFaceView onDeny={onDeny} onBack={() => setFace(ASK_FACE.ASK)} />
            ) : (
              <AskFaceView
                machine={machine}
                subject={subject}
                expiresAt={expiresAt}
                onAllow={onAllow}
                onDenyAsk={() => setFace(ASK_FACE.DENY)}
              />
            )}
          </VStack>
        </Group>
      </BottomSheet>
    </Host>
  );
}
