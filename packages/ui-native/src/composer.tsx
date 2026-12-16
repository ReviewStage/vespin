import {
  Button,
  Divider,
  HStack,
  Image,
  Menu,
  ProgressView,
  Rectangle,
  Spacer,
  Toggle,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  Animation,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  animation,
  background,
  buttonStyle,
  fixedSize,
  foregroundStyle,
  frame,
  layoutPriority,
  type ModifierConfig,
  onGeometryChange,
  padding,
  strokeBorder,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ProductKeySurface } from "@repo/features/analytics";
import { longPasteIn } from "@repo/features/long-paste";
import { TALK_LABEL } from "@repo/features/voice-call-words";
import {
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { useWindowDimensions } from "react-native";
import {
  useAccessibilitySize,
  useReduceMotion,
  useScaledSize,
  useTextScale,
} from "./accessibility.js";
import { COMPOSER_CALL, type ComposerCall, ComposerCallPresses } from "./call.js";
import type { CaretAtWord, CaretBareContext } from "./caret-at-word.js";
import { useHighlightFill } from "./catch-up-highlight.js";
import { composerFieldInsets, pillStandsApart } from "./composer-model.js";
import { type ComposerSend, type ComposerSendLater, pressSend } from "./composer-press.js";
import { levelOfPower, WAVE_SAMPLE_MS } from "./dictation-wave-model.js";
import { useDockAbove } from "./dock-chips.js";
import { useSaySent } from "./dock-latest.js";
import { FadingScroll } from "./fading-scroll.js";
import { font } from "./font.js";
import {
  BAR_EDGE,
  BAR_FOOT_GAP,
  BAR_GLASS,
  BAR_MARGIN,
  BAR_ROW_SPACING,
  BarHead,
  GlassBar,
  useKeyboardHeight,
} from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { HostedRoomInset, HostedViews } from "./hosted-views.js";
import { dictationWave, dropPictures } from "./interactions.js";
import type { BareMentionOffer, FieldOffer } from "./offer-tree.js";
import { PillField, type PillFieldHandle } from "./pill-field.js";
import type { NativeBareHighlight } from "./pill-field-native.js";
import { type BarMenu, BarMenuButton } from "./split-view.js";
import { useColors } from "./tokens/colors.js";
import {
  BAR_RADIUS,
  CARD_SIZE,
  COMPOSER_SIZE,
  GLASS_SHADOW_ROOM,
  MARK_SIZE,
  PRESS_SIZE,
  ROUND_EDGE,
  SPACE,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { heightClass, WINDOW_SIZE_CLASS } from "./window-size-class.js";

const SEND_SIZE = MARK_SIZE.ROUND_BUTTON;

const DICTATION_SWAP = Animation.smooth({ duration: 0.3 });

function useDictationSwap(dictating: boolean): ModifierConfig[] {
  const reduced = useReduceMotion();

  return reduced ? [] : [animation(DICTATION_SWAP, dictating)];
}

const PRESS_FRAME = [
  frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
];

function roundMark(round: number) {
  return [frame({ width: round - ROUND_EDGE, height: round - ROUND_EDGE })];
}

const ROUND_MARGIN = COMPOSER_SIZE.ROUND_MARGIN;

function roundFrame(round: number) {
  const side = round + ROUND_MARGIN + ROUND_MARGIN;

  return [
    frame({ minWidth: side, minHeight: side }),
    SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
  ];
}

function roundModifiers(colors: ReturnType<typeof useColors>, round: number) {
  return [
    buttonStyle("borderedProminent"),
    SwiftModifiers.buttonBorderShape("circle"),
    tint(colors.TEXT),
    foregroundStyle(colors.GROUND),
    ...roundFrame(round),
  ];
}

function subtleRoundModifiers(colors: ReturnType<typeof useColors>, round: number) {
  return [
    buttonStyle("bordered"),
    SwiftModifiers.buttonBorderShape("circle"),
    tint(colors.TEXT),
    foregroundStyle(colors.TEXT),
    ...roundFrame(round),
  ];
}

function DisabledSend({ testId }: { readonly testId?: string | undefined }) {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);
  const sendSize = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button
      modifiers={[
        buttonStyle("plain"),
        foregroundStyle(colors.TEXT_MUTED),
        frame({ width: round, height: round }),
        SwiftModifiers.background(colors.FILL_STRONG, SwiftModifiers.shapes.circle()),
        ...roundFrame(round),
        SwiftModifiers.disabled(true),
        accessibilityLabel("Send"),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <Image {...glyphImage(GLYPH.SEND)} size={sendSize} modifiers={roundMark(round)} />
    </Button>
  );
}

const SPINNER_WORDS = { STOPPING: "Stopping", WAITING: "Waiting" } as const;

function RoundSpinner({ label }: { readonly label: string }) {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);

  return (
    <ProgressView
      modifiers={[
        frame({ width: round, height: round }),
        ...roundFrame(round),
        tint(colors.TEXT_MUTED),
        accessibilityLabel(label),
      ]}
    />
  );
}

const FIELD_LEAST_PRESSES = 3;

const FIELD_LEAST_WIDTH = PRESS_SIZE * FIELD_LEAST_PRESSES;

const ON_PRESS_LINE = frame({ minHeight: PRESS_SIZE });

const FIELD_ROW_GAP = BAR_FOOT_GAP;

const FIELD_TRAILING = SPACE.S1;

const COMPOSER_MOTION = Animation.snappy({ duration: 0.28 });

function useComposerMotion(apart: boolean): ModifierConfig[] {
  const reduceMotion = useReduceMotion();

  return reduceMotion ? [] : [animation(COMPOSER_MOTION, apart)];
}

const FIELD_LINES = { REGULAR: 6, LARGE: 3, ONE_LINE: 1 } as const;

const PAGE_FIELD_LINES = { REGULAR: 10, LARGE: 4, SHORT: 3 } as const;

function pageFieldLines(large: boolean, short: boolean): number {
  if (short) return PAGE_FIELD_LINES.SHORT;

  return large ? PAGE_FIELD_LINES.LARGE : PAGE_FIELD_LINES.REGULAR;
}

const ADD_LABEL = "Add";

export type ComposerMenu = {
  readonly actions: readonly {
    readonly label: string;
    readonly symbol: Glyph;
    readonly onPress: () => void;
  }[];
  readonly submenus?: readonly BarMenu[] | undefined;
  readonly switches?: BarMenu["choices"] | undefined;
};

export function wordsHandedBack(words: string, typed: string): string {
  return typed.trim() === "" ? words : `${words}\n${typed}`;
}

export interface ComposerPills {
  readonly field: RefObject<PillFieldHandle | null>;
  readonly onAtWord: (word: CaretAtWord | undefined) => void;
  readonly onBareWord?: ((context: CaretBareContext | undefined) => void) | undefined;
  readonly bareHighlight?: NativeBareHighlight | undefined;
  readonly bareOffer?: BareMentionOffer | undefined;
  readonly files?: ReadonlySet<string> | undefined;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  readonly thumbnails?: ReadonlyMap<string, string> | undefined;
  readonly onPicturePress?: ((name: string) => void) | undefined;
  readonly offer?: FieldOffer | undefined;
  readonly keySurface?: ProductKeySurface | undefined;
}

export const COMPOSER_LOOK = {
  PILL: "pill",
  BOX: "box",
  PAGE: "page",
} as const;

type ComposerLook = (typeof COMPOSER_LOOK)[keyof typeof COMPOSER_LOOK];

function standsAsPill(look: ComposerLook | undefined): boolean {
  return look === undefined || look === COMPOSER_LOOK.PILL;
}

type ComposerProps = {
  readonly look?: ComposerLook | undefined;
  readonly placeholder: string;
  readonly words?: string | undefined;
  readonly onWords?: ((words: string) => void) | undefined;
  readonly sendable?: boolean | undefined;
  readonly onSend?: ComposerSendLater | undefined;
  readonly sendHeld?: boolean | undefined;
  readonly sendAs?: ComposerSendAs | undefined;
  readonly sendLabel?: string | undefined;
  readonly onAdd?: (() => void) | undefined;
  readonly addMenu?: ComposerMenu | undefined;
  readonly call?: ComposerCall | undefined;
  readonly onStop?: (() => void) | undefined;
  readonly stopping?: boolean | undefined;
  readonly head?: ReactNode;
  readonly above?: ReactNode;
  readonly saving?: ComposerSaving | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly editable?: boolean | undefined;
  readonly focusAsk?: number | undefined;
  readonly sendAsk?: number | undefined;
  readonly onDropPictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
  readonly onLongPaste?: ((words: string) => boolean) | undefined;
  readonly tools?: ReactNode;
  readonly trailing?: ReactNode;
  readonly dictation?: ComposerDictation | undefined;
  readonly pills?: ComposerPills | undefined;
  readonly testIds?:
    | {
        readonly field: string;
        readonly add: string;
        readonly send?: string | undefined;
      }
    | undefined;
};

export const DICTATION_PHASE = {
  IDLE: "idle",
  RECORDING: "recording",
  TRANSCRIBING: "transcribing",
  SENDING: "sending",
} as const;

export type DictationPhase = (typeof DICTATION_PHASE)[keyof typeof DICTATION_PHASE];

export interface ComposerDictation {
  readonly phase: DictationPhase;
  readonly onStart: () => void;
  readonly onCancel: () => void;
  readonly onFinish: () => void;
  readonly onSend?: ((send: ComposerSendLater) => void) | undefined;
  readonly readPower: () => number | undefined;
}

const DICTATION_WORDS = {
  DICTATE: "Dictate",
  CANCEL: "Cancel",
  STOP: "Stop",
  SEND: "Send",
  TRANSCRIBING: "Transcribing",
  SENDING: "Sending",
} as const;

const DICTATION_TEST_ID = {
  CANCEL: "dictation-cancel",
  STOP: "dictation-stop",
  SEND: "dictation-send",
  TRANSCRIBING: "dictation-transcribing",
  SENDING: "dictation-sending",
} as const;

const ROW_SIDES = padding({ horizontal: SPACE.S1 });

const WAVE_HEIGHT = MARK_SIZE.WAVE;

const WAVE_BAR_WIDTH = MARK_SIZE.WAVE_BAR;
const WAVE_BAR_GAP = MARK_SIZE.WAVE_GAP;

const WAVE_REST = 0.08;

function DictationPress({
  glyph,
  label,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.ACTION_GLYPH);

  return (
    <Button
      onPress={onPress}
      modifiers={[
        buttonStyle("borderless"),
        accessibilityLabel(label),
        accessibilityIdentifier(`dictation-${label.toLowerCase()}`),
      ]}
    >
      <Image {...glyphImage(glyph)} size={size} color={colors.TEXT} modifiers={PRESS_FRAME} />
    </Button>
  );
}

function SubtleRoundButton({
  glyph,
  glyphSize,
  label,
  testId,
  disabled = false,
  spinning = false,
  onPress,
}: {
  readonly glyph: Glyph;
  readonly glyphSize: number;
  readonly label: string;
  readonly testId: string;
  readonly disabled?: boolean | undefined;
  readonly spinning?: boolean | undefined;
  readonly onPress: () => void;
}) {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);

  if (spinning) {
    return (
      <Button
        modifiers={[
          buttonStyle("plain"),
          frame({ width: round, height: round }),
          SwiftModifiers.background(colors.FILL_STRONG, SwiftModifiers.shapes.circle()),
          ...roundFrame(round),
          SwiftModifiers.disabled(true),
          accessibilityLabel(label),
          accessibilityIdentifier(testId),
        ]}
      >
        <ProgressView modifiers={[...roundMark(round), tint(colors.TEXT)]} />
      </Button>
    );
  }

  return (
    <Button
      onPress={onPress}
      modifiers={[
        ...subtleRoundModifiers(colors, round),
        ...(disabled ? [SwiftModifiers.disabled(true)] : []),
        accessibilityLabel(label),
        accessibilityIdentifier(testId),
      ]}
    >
      <Image {...glyphImage(glyph)} size={glyphSize} modifiers={roundMark(round)} />
    </Button>
  );
}

function DictationSendButton({
  label,
  disabled,
  sending,
  onPress,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly sending: boolean;
  readonly onPress: (() => void) | undefined;
}) {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);
  const sendSize = useScaledSize(MARK_SIZE.GLYPH);

  if (sending) {
    return (
      <Button
        modifiers={[
          buttonStyle("plain"),
          frame({ width: round, height: round }),
          SwiftModifiers.background(colors.TEXT, SwiftModifiers.shapes.circle()),
          ...roundFrame(round),
          SwiftModifiers.disabled(true),
          accessibilityLabel(DICTATION_WORDS.SENDING),
          accessibilityIdentifier(DICTATION_TEST_ID.SENDING),
        ]}
      >
        <ProgressView modifiers={[...roundMark(round), tint(colors.GROUND)]} />
      </Button>
    );
  }

  if (disabled || onPress === undefined) {
    return (
      <Button
        modifiers={[
          buttonStyle("plain"),
          foregroundStyle(colors.TEXT_MUTED),
          frame({ width: round, height: round }),
          SwiftModifiers.background(colors.FILL_STRONG, SwiftModifiers.shapes.circle()),
          ...roundFrame(round),
          SwiftModifiers.disabled(true),
          accessibilityLabel(label),
          accessibilityIdentifier(DICTATION_TEST_ID.SEND),
        ]}
      >
        <Image {...glyphImage(GLYPH.SEND)} size={sendSize} modifiers={roundMark(round)} />
      </Button>
    );
  }

  return (
    <Button
      onPress={onPress}
      modifiers={[
        ...roundModifiers(colors, round),
        accessibilityLabel(label),
        accessibilityIdentifier(DICTATION_TEST_ID.SEND),
      ]}
    >
      <Image {...glyphImage(GLYPH.SEND)} size={sendSize} modifiers={roundMark(round)} />
    </Button>
  );
}

function DictationWave({
  readPower,
  active,
}: {
  readonly readPower: () => number | undefined;
  readonly active: boolean;
}) {
  const colors = useColors();
  const reduced = useReduceMotion();
  const height = useScaledSize(WAVE_HEIGHT);
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (reduced || !active) return;

    const sample = () => setLevel(levelOfPower(readPower()));
    sample();
    const beat = setInterval(sample, WAVE_SAMPLE_MS);

    return () => clearInterval(beat);
  }, [active, readPower, reduced]);

  return (
    <Rectangle
      modifiers={[
        dictationWave({
          level,
          active,
          barWidth: WAVE_BAR_WIDTH,
          barGap: WAVE_BAR_GAP,
          restRatio: WAVE_REST,
        }),
        frame({
          minWidth: 0,
          maxWidth: Number.POSITIVE_INFINITY,
          minHeight: height,
          maxHeight: height,
        }),
        foregroundStyle(colors.TEXT_MUTED),
        padding({ horizontal: SPACE.S1 }),
        accessibilityHidden(),
      ]}
    />
  );
}

function DictationStrip({
  dictation,
  onSend,
  sendLabel,
}: {
  readonly dictation: ComposerDictation;
  readonly onSend?: (() => void) | undefined;
  readonly sendLabel?: string | undefined;
}) {
  const cancelSize = useScaledSize(MARK_SIZE.GLYPH);
  const stopSize = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const recording = dictation.phase === DICTATION_PHASE.RECORDING;
  const transcribing = dictation.phase === DICTATION_PHASE.TRANSCRIBING;
  const sending = dictation.phase === DICTATION_PHASE.SENDING;

  return (
    <HStack
      alignment="center"
      spacing={BAR_ROW_SPACING}
      modifiers={[frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY })]}
    >
      <SubtleRoundButton
        glyph={GLYPH.REMOVE}
        glyphSize={cancelSize}
        label={DICTATION_WORDS.CANCEL}
        testId={DICTATION_TEST_ID.CANCEL}
        disabled={!recording}
        onPress={dictation.onCancel}
      />
      <DictationWave readPower={dictation.readPower} active={recording} />
      <SubtleRoundButton
        glyph={GLYPH.STOP_TURN}
        glyphSize={stopSize}
        label={transcribing ? DICTATION_WORDS.TRANSCRIBING : DICTATION_WORDS.STOP}
        testId={transcribing ? DICTATION_TEST_ID.TRANSCRIBING : DICTATION_TEST_ID.STOP}
        disabled={!recording}
        spinning={transcribing}
        onPress={dictation.onFinish}
      />
      <DictationSendButton
        label={sendLabel ?? DICTATION_WORDS.SEND}
        disabled={!recording}
        sending={sending}
        onPress={onSend}
      />
    </HStack>
  );
}

function useDictationSend(
  dictation: ComposerDictation | undefined,
  onSend: ComposerSendLater | undefined,
  sendHeld: boolean | undefined,
  saving: ComposerSaving | undefined,
): (() => void) | undefined {
  const saySent = useSaySent();
  const act = saving?.onSave ?? onSend;

  if (dictation?.onSend === undefined || act === undefined || sendHeld === true) return undefined;

  return () =>
    dictation.onSend?.(async (words) => {
      const went = await act(words);

      if (went) saySent?.();

      return went;
    });
}

export interface ComposerSendAs {
  readonly label: string;
  readonly symbol: Glyph;
}

export interface ComposerSaving {
  readonly onSave: ComposerSend;
  readonly onSteer?: ComposerSend | undefined;
}

const SAVING_WORDS = { SAVE: "Save", STEER: "Steer" } as const;

function SaveButton({
  onSave,
  onSteer,
}: {
  readonly onSave: () => void;
  readonly onSteer: (() => void) | undefined;
}) {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);
  const markSize = useScaledSize(MARK_SIZE.GLYPH);
  const mark = <Image {...glyphImage(GLYPH.CHECK)} size={markSize} modifiers={roundMark(round)} />;

  if (onSteer === undefined) {
    return (
      <Button
        onPress={onSave}
        modifiers={[...roundModifiers(colors, round), accessibilityLabel(SAVING_WORDS.SAVE)]}
      >
        {mark}
      </Button>
    );
  }

  return (
    <Menu
      label={mark}
      onPrimaryAction={onSave}
      modifiers={[...roundModifiers(colors, round), accessibilityLabel(SAVING_WORDS.SAVE)]}
    >
      <Button {...actContent(SAVING_WORDS.STEER, GLYPH.STEER)} onPress={onSteer} />
    </Menu>
  );
}

function SendButton({
  empty,
  typed,
  held,
  onSend,
  sendAs,
  sendLabel,
  onStop,
  stopping,
  onTalk,
  testId,
}: {
  readonly empty: boolean;
  readonly typed: boolean;
  readonly held: boolean;
  readonly onSend: (() => void) | undefined;
  readonly sendAs: ComposerSendAs | undefined;
  readonly sendLabel: string | undefined;
  readonly onStop: (() => void) | undefined;
  readonly stopping: boolean;
  readonly onTalk: (() => void) | undefined;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);
  const stopSize = useScaledSize(MARK_SIZE.INLINE_GLYPH);
  const sendSize = useScaledSize(MARK_SIZE.GLYPH);

  if (empty && onStop !== undefined && stopping)
    return <RoundSpinner label={SPINNER_WORDS.STOPPING} />;

  if (empty && onStop !== undefined) {
    return (
      <Button
        onPress={onStop}
        modifiers={[...roundModifiers(colors, round), accessibilityLabel("Stop")]}
      >
        <Image {...glyphImage(GLYPH.STOP_TURN)} size={stopSize} modifiers={roundMark(round)} />
      </Button>
    );
  }

  if (empty && onTalk !== undefined) {
    return (
      <Button
        onPress={onTalk}
        modifiers={[...roundModifiers(colors, round), accessibilityLabel(TALK_LABEL.TALK)]}
      >
        <Image {...glyphImage(GLYPH.TALK)} size={sendSize} modifiers={roundMark(round)} />
      </Button>
    );
  }

  if (empty || held) return <DisabledSend testId={testId} />;

  if (onSend === undefined) return <RoundSpinner label={SPINNER_WORDS.WAITING} />;

  const act = typed ? undefined : sendAs;

  return (
    <Button
      onPress={onSend}
      modifiers={[
        ...roundModifiers(colors, round),
        accessibilityLabel(act?.label ?? sendLabel ?? "Send"),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <Image
        {...glyphImage(act?.symbol ?? GLYPH.SEND)}
        size={sendSize}
        modifiers={roundMark(round)}
      />
    </Button>
  );
}

function AddMenuItems({ menu }: { readonly menu: ComposerMenu }) {
  const submenus = menu.submenus ?? [];
  const switches = menu.switches ?? [];

  return (
    <>
      {menu.actions.map((action) => (
        <Button
          key={action.label}
          {...actContent(action.label, action.symbol)}
          onPress={action.onPress}
        />
      ))}
      {menu.actions.length === 0 || (submenus.length === 0 && switches.length === 0) ? null : (
        <Divider />
      )}
      {submenus.map((submenu) => (
        <BarMenuButton key={submenu.label} menu={submenu} />
      ))}
      {switches.map((each) => (
        <Toggle
          key={each.label}
          label={each.label}
          isOn={each.on}
          onIsOnChange={() => each.onPress()}
        />
      ))}
    </>
  );
}

function AddMenu({ menu, testId }: { readonly menu: ComposerMenu; readonly testId: string }) {
  const colors = useColors();
  const addSize = useScaledSize(MARK_SIZE.ACTION_GLYPH);

  return (
    <Menu
      label={
        <Image
          {...glyphImage(GLYPH.ADD)}
          size={addSize}
          color={colors.TEXT}
          modifiers={PRESS_FRAME}
        />
      }
      modifiers={[accessibilityLabel(ADD_LABEL), accessibilityIdentifier(testId)]}
    >
      <AddMenuItems menu={menu} />
    </Menu>
  );
}

const ADD_TEST_ID = "composer-add";

function AddPress({
  menu,
  onAdd,
  testId = ADD_TEST_ID,
}: {
  readonly menu?: ComposerMenu | undefined;
  readonly onAdd?: (() => void) | undefined;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const addSize = useScaledSize(MARK_SIZE.ACTION_GLYPH);

  if (menu !== undefined) return <AddMenu menu={menu} testId={testId} />;

  if (onAdd === undefined) return null;

  return (
    <Button
      onPress={onAdd}
      modifiers={[
        buttonStyle("borderless"),
        accessibilityLabel(ADD_LABEL),
        accessibilityIdentifier(testId),
      ]}
    >
      <Image
        {...glyphImage(GLYPH.ADD)}
        size={addSize}
        color={colors.TEXT}
        modifiers={PRESS_FRAME}
      />
    </Button>
  );
}

interface ComposerParts {
  readonly apart: boolean;
  readonly field: ReactElement;
  readonly call: ReactElement | null;
  readonly send: ReactElement;
}

function useComposerParts(props: ComposerProps, oneLine = false): ComposerParts {
  const {
    placeholder,
    words: held,
    onWords,
    sendable = false,
    onSend,
    sendAs,
    call,
    onStop,
    stopping = false,
    onLongPaste,
    testIds,
  } = props;

  const { focusAsk, pills } = props;
  const ownDoor = useRef<PillFieldHandle>(null);
  const door = pills?.field ?? ownDoor;
  const [typed, setTyped] = useState(held ?? "");
  const words = held ?? typed;
  const shown = useRef(words);
  useEffect(() => {
    if (held !== undefined) shown.current = held;
  }, [held]);

  const dictating = props.dictation !== undefined && props.dictation.phase !== DICTATION_PHASE.IDLE;
  const focusedAsk = useRef(0);
  useEffect(() => {
    if (focusAsk === undefined || focusAsk === 0 || focusAsk === focusedAsk.current) return;

    if (door.current === null) return;
    focusedAsk.current = focusAsk;
    door.current.focus();
  }, [focusAsk, door, dictating]);

  const type = (next: string) => {
    const pasted = onLongPaste === undefined ? undefined : longPasteIn(shown.current, next);
    const taken = pasted !== undefined && onLongPaste?.(pasted.words) === true;
    const typedNow = taken ? pasted.kept : next;
    shown.current = typedNow;
    setTyped(typedNow);
    onWords?.(typedNow);
  };

  const empty = words.trim() === "" && !sendable;
  const [focused, setFocused] = useState(props.autoFocus === true);
  const large = useAccessibilitySize();
  const short = heightClass(useWindowDimensions().height) === WINDOW_SIZE_CLASS.COMPACT;
  const page = props.look === COMPOSER_LOOK.PAGE;

  const lines = oneLine
    ? FIELD_LINES.ONE_LINE
    : page
      ? pageFieldLines(large, short)
      : large
        ? FIELD_LINES.LARGE
        : FIELD_LINES.REGULAR;

  const takeFor = (act: ComposerSendLater) => {
    const field = door.current;

    if (field === null) return;

    const taking = {
      take: () =>
        field.take().then((taken) => ({
          words: taken.words,
          giveBack: () => {
            shown.current = taken.words;
            taken.giveBack();
          },
        })),
    };

    void pressSend(taking, words, act);
  };

  const saySent = useSaySent();

  const send =
    onSend === undefined
      ? undefined
      : () =>
          takeFor(async (words) => {
            const went = await onSend(words);

            if (went) saySent?.();

            return went;
          });

  const asked = useRef(send);
  useEffect(() => {
    asked.current = send;
  });
  const { sendAsk } = props;
  const heardAsk = useRef(sendAsk);
  useEffect(() => {
    if (sendAsk === heardAsk.current) return;
    heardAsk.current = sendAsk;
    asked.current?.();
  }, [sendAsk]);
  const { onSave, onSteer } = props.saving ?? {};

  const pill = standsAsPill(props.look);
  const apart = pillStandsApart({ pill, oneLine, focused, words });
  const leads = pill && !apart && (props.addMenu !== undefined || props.onAdd !== undefined);

  const focusChanged = (now: boolean) => {
    setFocused(now);
    pills?.onFocusChange?.(now);
  };

  const inline = pill && !apart;

  const room = padding(composerFieldInsets({ page, pill, apart, leads }));

  const span = frame(
    inline || page
      ? {
          minWidth: pill ? FIELD_LEAST_WIDTH : 0,
          minHeight: PRESS_SIZE,
          maxWidth: Number.POSITIVE_INFINITY,
          alignment: inline ? "leading" : "topLeading",
        }
      : {
          minWidth: pill ? FIELD_LEAST_WIDTH : 0,
          maxWidth: Number.POSITIVE_INFINITY,
          alignment: "topLeading",
        },
  );

  const field = (
    <VStack alignment="leading" modifiers={[room, span]}>
      <HostedViews matchContents={{ vertical: true }}>
        <PillField
          ref={door}
          value={words}
          onChange={type}
          files={pills?.files}
          thumbnails={pills?.thumbnails}
          onPicturePress={pills?.onPicturePress}
          onPastePictures={props.onDropPictures}
          placeholder={placeholder}
          maxLines={lines}
          onAtWord={pills?.onAtWord}
          onBareWord={pills?.onBareWord}
          bareHighlight={pills?.bareHighlight}
          bareOffer={pills?.bareOffer}
          onFocusChange={focusChanged}
          offer={pills?.offer}
          keySurface={pills?.keySurface}
          autoFocus={props.autoFocus === true}
          editable={props.editable !== false}
          testID={testIds?.field ?? "composer-field"}
        />
      </HostedViews>
    </VStack>
  );

  return {
    apart,
    field,
    call:
      call?.kind === COMPOSER_CALL.ON_CALL ? <ComposerCallPresses presses={call.presses} /> : null,
    send:
      onSave === undefined ? (
        <SendButton
          empty={empty}
          typed={words.trim() !== ""}
          held={props.sendHeld === true}
          onSend={send}
          sendAs={sendAs}
          sendLabel={props.sendLabel}
          onStop={onStop}
          stopping={stopping}
          onTalk={call?.kind === COMPOSER_CALL.TALK ? call.onTalk : undefined}
          testId={testIds?.send}
        />
      ) : (
        <SaveButton
          onSave={() => takeFor(onSave)}
          onSteer={onSteer === undefined ? undefined : () => takeFor(onSteer)}
        />
      ),
  };
}

const TOOL_SPACING = SPACE.S2;

function CapsuleScroll({
  children,
  onWhole,
  shadowRoom = 0,
}: {
  readonly children: ReactNode;
  readonly onWhole: (width: number) => void;
  readonly shadowRoom?: number | undefined;
}) {
  return (
    <FadingScroll>
      <HStack
        spacing={TOOL_SPACING}
        modifiers={[
          onGeometryChange(({ width }) => onWhole(width)),
          padding({ trailing: SPACE.S2, vertical: shadowRoom }),
        ]}
      >
        {children}
      </HStack>
    </FadingScroll>
  );
}

type RowWidths = {
  readonly row: number;
  readonly add: number;
  readonly end: number;
  readonly capsules: number;
  readonly picked: number;
  readonly presses: number;
};

const UNMEASURED: RowWidths = { row: 0, add: 0, end: 0, capsules: 0, picked: 0, presses: 0 };

function capsulesOwnLine(widths: RowWidths): boolean {
  const room = widths.row - widths.add - widths.end - TOOL_SPACING - TOOL_SPACING;

  return widths.row > 0 && widths.capsules > room;
}

function endFits(widths: RowWidths): boolean {
  const gap = widths.picked > 0 && widths.presses > 0 ? TOOL_SPACING : 0;

  return widths.row === 0 || widths.picked + gap + widths.presses <= widths.row;
}

function pickedWhole(widths: RowWidths): boolean {
  return widths.row === 0 || widths.picked <= widths.row;
}

function ComposerRow({
  props,
  parts,
}: {
  readonly props: ComposerProps;
  readonly parts: ComposerParts;
}) {
  const { addMenu, onAdd, tools, trailing, testIds, dictation } = props;
  const [widths, setWidths] = useState<RowWidths>(UNMEASURED);
  const scale = useTextScale();

  const measured = (key: keyof RowWidths) => (width: number) =>
    setWidths((was) => (was[key] === width ? was : { ...was, [key]: width }));

  const measuredEnd = (width: number) =>
    setWidths((was) => (width <= was.end ? was : { ...was, end: width }));

  useEffect(() => {
    setWidths((was) => (was.picked === 0 && was.end === 0 ? was : { ...was, picked: 0, end: 0 }));
  }, [scale]);

  const start = (
    <HStack spacing={TOOL_SPACING}>
      <HStack modifiers={[onGeometryChange(({ width }) => measured("add")(width))]}>
        <AddPress menu={addMenu} onAdd={onAdd} testId={testIds?.add} />
      </HStack>
      <CapsuleScroll onWhole={measured("capsules")}>{tools}</CapsuleScroll>
    </HStack>
  );

  const picked =
    trailing === undefined ? null : (
      <HStack
        modifiers={
          pickedWhole(widths)
            ? [fixedSize(), onGeometryChange(({ width }) => measured("picked")(width))]
            : []
        }
      >
        {trailing}
      </HStack>
    );

  const presses = (
    <HStack
      spacing={TOOL_SPACING}
      modifiers={[fixedSize(), onGeometryChange(({ width }) => measured("presses")(width))]}
    >
      {dictation === undefined ? null : (
        <DictationPress
          glyph={GLYPH.DICTATE}
          label={DICTATION_WORDS.DICTATE}
          onPress={dictation.onStart}
        />
      )}
      {parts.call}
      {parts.send}
    </HStack>
  );

  const end = (
    <HStack
      spacing={TOOL_SPACING}
      modifiers={[layoutPriority(1), onGeometryChange(({ width }) => measuredEnd(width))]}
    >
      {picked}
      {presses}
    </HStack>
  );

  const ends = endFits(widths) ? (
    <HStack spacing={TOOL_SPACING}>
      <Spacer />
      {end}
    </HStack>
  ) : (
    <>
      {picked === null ? null : (
        <HStack spacing={TOOL_SPACING}>
          <Spacer />
          {picked}
        </HStack>
      )}
      <HStack spacing={TOOL_SPACING}>
        <Spacer />
        {presses}
      </HStack>
    </>
  );

  return (
    <VStack
      alignment="leading"
      spacing={TOOL_SPACING}
      modifiers={[
        frame({ minWidth: 0, maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
        onGeometryChange(({ width }) => measured("row")(width)),
        ROW_SIDES,
      ]}
    >
      {capsulesOwnLine(widths) || !endFits(widths) ? (
        <>
          {start}
          {ends}
        </>
      ) : (
        <HStack spacing={TOOL_SPACING}>
          {start}
          {end}
        </HStack>
      )}
    </VStack>
  );
}

function PillEnd({
  props,
  parts,
  pickedApart,
}: {
  readonly props: ComposerProps;
  readonly parts: ComposerParts;
  readonly pickedApart: boolean;
}) {
  const { trailing, dictation } = props;
  const calling = parts.call !== null;

  return (
    <>
      {trailing === undefined || calling || pickedApart ? null : (
        <HStack modifiers={[layoutPriority(1), ON_PRESS_LINE]}>{trailing}</HStack>
      )}
      {dictation === undefined || calling ? null : (
        <DictationPress
          glyph={GLYPH.DICTATE}
          label={DICTATION_WORDS.DICTATE}
          onPress={dictation.onStart}
        />
      )}
      {parts.call}
      {parts.send}
    </>
  );
}

function useOneLine(props: ComposerProps): boolean {
  const { height } = useWindowDimensions();
  const box = props.look === COMPOSER_LOOK.BOX;
  const keyboard = useKeyboardHeight(box) > 0;

  return box && keyboard && heightClass(height) === WINDOW_SIZE_CLASS.COMPACT;
}

function FieldLine({
  props,
  parts,
  oneLine = false,
}: {
  readonly props: ComposerProps;
  readonly parts: ComposerParts;
  readonly oneLine?: boolean | undefined;
}) {
  const pill = standsAsPill(props.look);
  const large = useAccessibilitySize() && !oneLine;
  const calling = parts.call !== null;
  const dictating = props.dictation !== undefined && props.dictation.phase !== DICTATION_PHASE.IDLE;
  const pickedApart = pill && large && props.trailing !== undefined && !calling && !dictating;
  const motion = useComposerMotion(parts.apart);

  const add = pill ? (
    <AddPress menu={props.addMenu} onAdd={props.onAdd} testId={props.testIds?.add} />
  ) : null;

  const end = pill ? <PillEnd props={props} parts={parts} pickedApart={pickedApart} /> : null;

  return (
    <VStack alignment="trailing" spacing={BAR_ROW_SPACING} modifiers={motion}>
      <HStack alignment="bottom" spacing={BAR_ROW_SPACING}>
        {parts.apart ? null : add}
        {parts.field}
        {parts.apart ? null : end}
      </HStack>
      {parts.apart ? (
        <HStack spacing={BAR_ROW_SPACING}>
          {add}
          <Spacer />
          {end}
        </HStack>
      ) : null}
      {pickedApart ? (
        <HStack modifiers={[ON_PRESS_LINE, padding({ trailing: FIELD_TRAILING })]}>
          {props.trailing}
        </HStack>
      ) : null}
    </VStack>
  );
}

export function Composer(props: ComposerProps) {
  const { onDropPictures } = props;
  const oneLine = useOneLine(props);
  const standing = oneLine ? { ...props, look: COMPOSER_LOOK.PILL } : props;
  const parts = useComposerParts(standing, oneLine);
  const motion = useComposerMotion(parts.apart);
  const above = useDockAbove(props.above);
  const box = props.look === COMPOSER_LOOK.BOX;
  const dictating = props.dictation !== undefined && props.dictation.phase !== DICTATION_PHASE.IDLE;

  const sendDictation = useDictationSend(
    props.dictation,
    props.onSend,
    props.sendHeld,
    props.saving,
  );

  const swap = useDictationSwap(dictating);
  const row = oneLine || dictating ? null : <ComposerRow props={props} parts={parts} />;

  return (
    <GlassBar
      head={props.head}
      heads={props.pills !== undefined}
      foot={box && !dictating ? row : undefined}
      above={above}
      modifiers={onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]}
      motion={[...swap, ...motion]}
    >
      {dictating ? (
        <DictationStrip
          dictation={props.dictation}
          onSend={sendDictation}
          sendLabel={props.sendLabel}
        />
      ) : (
        <FieldLine props={standing} parts={parts} oneLine={oneLine} />
      )}
    </GlassBar>
  );
}

export function ComposerFoot(props: ComposerProps) {
  const above = useDockAbove(props.above);

  return <GlassComposer props={props} above={above} margin />;
}

export function ComposerInCard(props: ComposerProps) {
  return <GlassComposer props={props} above={props.above} margin={false} />;
}

function GlassComposer({
  props,
  above,
  margin,
}: {
  readonly props: ComposerProps;
  readonly above: ReactNode | undefined;
  readonly margin: boolean;
}) {
  const { onDropPictures } = props;
  const colors = useColors();
  const reduceMotion = useReduceMotion();
  const parts = useComposerParts(props);
  const motion = useComposerMotion(parts.apart);
  const box = props.look === COMPOSER_LOOK.BOX;
  const dictating = props.dictation !== undefined && props.dictation.phase !== DICTATION_PHASE.IDLE;
  const highlight = useHighlightFill(!margin && (props.words ?? "").trim() !== "");

  const sendDictation = useDictationSend(
    props.dictation,
    props.onSend,
    props.sendHeld,
    props.saving,
  );

  const swap = useDictationSwap(dictating);

  const glass = [
    padding({ all: BAR_EDGE }),
    ...BAR_GLASS,
    ...motion,
    ...(highlight.fill === undefined
      ? []
      : [
          background(
            highlight.fill,
            SwiftModifiers.shapes.roundedRectangle({ cornerRadius: BAR_RADIUS }),
          ),
          strokeBorder({
            content: colors.DECK_ACCENT,
            // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- @expo/ui names this parameter `shape`.
            shape: "roundedRectangle",
            cornerRadius: BAR_RADIUS,
            style: { lineWidth: CARD_SIZE.EDGE },
          }),
        ]),
    ...(reduceMotion ? [] : [animation(Animation.default, highlight.level)]),
    ...(margin ? [padding({ horizontal: BAR_MARGIN, bottom: SPACE.S2 })] : []),
    ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
    ...swap,
  ];

  return (
    <VStack spacing={SPACE.S2}>
      {above ?? null}
      <VStack alignment="leading" spacing={SPACE.S2} modifiers={glass}>
        {props.head === undefined ? null : (
          <HostedRoomInset inset={BAR_EDGE * 2}>
            <BarHead inPlace={margin}>{props.head}</BarHead>
          </HostedRoomInset>
        )}
        {dictating ? (
          <DictationStrip
            dictation={props.dictation}
            onSend={sendDictation}
            sendLabel={props.sendLabel}
          />
        ) : (
          <VStack alignment="leading" spacing={FIELD_ROW_GAP}>
            <FieldLine props={props} parts={parts} />
            {box ? <ComposerRow props={props} parts={parts} /> : null}
          </VStack>
        )}
      </VStack>
    </VStack>
  );
}

type PageFieldProps = Pick<
  ComposerProps,
  "placeholder" | "onLongPaste" | "autoFocus" | "onSend" | "sendAsk" | "onDropPictures"
> & {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pills: ComposerPills;
  readonly testId: string;
};

export function ComposerPageField(props: PageFieldProps) {
  const { testId, ...rest } = props;

  return useComposerParts({
    ...rest,
    look: COMPOSER_LOOK.PAGE,
    testIds: { field: testId, add: ADD_TEST_ID },
  }).field;
}

function glassRound(colors: ReturnType<typeof useColors>): readonly ModifierConfig[] {
  return [buttonStyle("glass"), SwiftModifiers.buttonBorderShape("circle"), tint(colors.TEXT)];
}

function DockedGlyph({ glyph }: { readonly glyph: Glyph }) {
  return <Image {...glyphImage(glyph)} modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE })]} />;
}

function DockedPress({
  glyph,
  label,
  onPress,
  testId,
}: {
  readonly glyph: Glyph;
  readonly label: string;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();

  return (
    <Button
      onPress={onPress}
      modifiers={[
        ...glassRound(colors),
        accessibilityLabel(label),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <DockedGlyph glyph={glyph} />
    </Button>
  );
}

function DockedAdd({
  menu,
  onAdd,
  testId,
}: {
  readonly menu: ComposerMenu | undefined;
  readonly onAdd: (() => void) | undefined;
  readonly testId: string;
}) {
  const colors = useColors();

  if (menu === undefined) {
    return onAdd === undefined ? null : (
      <DockedPress glyph={GLYPH.ADD} label={ADD_LABEL} onPress={onAdd} testId={testId} />
    );
  }

  return (
    <Menu
      label={<DockedGlyph glyph={GLYPH.ADD} />}
      modifiers={[
        ...glassRound(colors),
        accessibilityLabel(ADD_LABEL),
        accessibilityIdentifier(testId),
      ]}
    >
      <AddMenuItems menu={menu} />
    </Menu>
  );
}

function unmeasured(): void {}

export function DockedTools({
  addMenu,
  onAdd,
  tools,
  dictation,
  onSend,
  onTalk,
  addTestId,
}: Pick<ComposerProps, "addMenu" | "onAdd" | "tools" | "dictation" | "onSend"> & {
  readonly onTalk?: (() => void) | undefined;
  readonly addTestId: string;
}) {
  const sendDictation = useDictationSend(dictation, onSend, undefined, undefined);
  const dictating = dictation !== undefined && dictation.phase !== DICTATION_PHASE.IDLE;
  const swap = useDictationSwap(dictating);

  return (
    <VStack alignment="leading" modifiers={swap}>
      {dictating ? (
        <VStack
          alignment="leading"
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            padding({ all: BAR_EDGE }),
            ...BAR_GLASS,
            padding({ horizontal: BAR_MARGIN }),
          ]}
        >
          <DictationStrip dictation={dictation} onSend={sendDictation} />
        </VStack>
      ) : (
        <HStack
          spacing={TOOL_SPACING}
          modifiers={[padding({ horizontal: BAR_MARGIN, vertical: GLASS_SHADOW_ROOM })]}
        >
          <DockedAdd menu={addMenu} onAdd={onAdd} testId={addTestId} />
          <CapsuleScroll onWhole={unmeasured} shadowRoom={GLASS_SHADOW_ROOM}>
            {tools}
          </CapsuleScroll>
          {dictation === undefined ? null : (
            <DockedPress
              glyph={GLYPH.DICTATE}
              label={DICTATION_WORDS.DICTATE}
              onPress={dictation.onStart}
            />
          )}
          {onTalk === undefined ? null : (
            <DockedPress glyph={GLYPH.TALK} label={TALK_LABEL.TALK} onPress={onTalk} />
          )}
        </HStack>
      )}
    </VStack>
  );
}
