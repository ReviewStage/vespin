// composer.tsx -- the glass at a conversation's or a start's foot: a conversation's pill, the +, the field, and Dictate, Send, Stop, or Talk on one line, or a box, its field over its row, in a React Native bar or a SwiftUI column's foot; and a start page's field on the page with its capsules docked on the keyboard.

import {
  Button,
  Capsule,
  Divider,
  HStack,
  Image,
  Menu,
  ProgressView,
  Spacer,
  Toggle,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  clipped,
  fixedSize,
  foregroundStyle,
  frame,
  layoutPriority,
  type ModifierConfig,
  onGeometryChange,
  padding,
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
import type { CaretAtWord } from "./caret-at-word.js";
import { type ComposerSend, pressSend } from "./composer-press.js";
import { levelOfPower, pushedWave, QUIET_WAVE, type Wave } from "./dictation-wave-model.js";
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
import { HostedViews } from "./hosted-views.js";
import { dropPictures } from "./interactions.js";
import type { FieldOffer } from "./offer-tree.js";
import { PillField, type PillFieldHandle } from "./pill-field.js";
import { type BarMenu, BarMenuButton } from "./split-view.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import {
  GLASS_SHADOW_ROOM,
  MARK_SIZE,
  PRESS_SIZE,
  ROUND_EDGE,
  ROW_INSET,
  SPACE,
} from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { heightClass, WINDOW_SIZE_CLASS } from "./window-size-class.js";

/** The send button's round, in points. */
const SEND_SIZE = 32;

/**
 * A press's frame in the composer's row: Apple's least target, its mark
 * centered in it. The bar's edge is thin (`BAR_EDGE`) by as much as the frame
 * stands past its mark, so the bar draws as it did with its marks alone.
 * Note that a plain mark's button wears it on its label, never on the button,
 * so the whole frame takes the press: a borderless button or a menu answers
 * only where its label is hit. The round button wears it on itself, for its
 * place in the row alone, since its press is its circle's, as the system's is.
 */
const PRESS_FRAME = [
  frame({ minWidth: PRESS_SIZE, minHeight: PRESS_SIZE }),
  SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
];

/** The mark inside the round button, centered in the circle's own size less its edge, so the system's circle draws at Send's size around it. */
function roundMark(round: number) {
  return [frame({ width: round - ROUND_EDGE, height: round - ROUND_EDGE })];
}

/** How far the press frame stands past the round on each side at the default text size, which it keeps as the reader's text grows the round. */
const ROUND_MARGIN = (PRESS_SIZE - SEND_SIZE) / 2;

/**
 * The round button's press frame: Apple's least target at the default text
 * size, and past it the round with the same margin around it. Note that a
 * frame of the least target alone let a round grown by the reader's text
 * fill it, so at AX3 Send met the glass's edge while the + kept its room.
 */
function roundFrame(round: number) {
  const side = round + ROUND_MARGIN * 2;

  return [
    frame({ minWidth: side, minHeight: side }),
    SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
  ];
}

/** The round button's look: the system's prominent circle in the ink, its mark in the ground, inside its press frame. */
function roundModifiers(colors: ReturnType<typeof useColors>, round: number) {
  return [
    buttonStyle("borderedProminent"),
    SwiftModifiers.buttonBorderShape("circle"),
    tint(colors.TEXT),
    foregroundStyle(colors.GROUND),
    ...roundFrame(round),
  ];
}

/** How far a disabled Send fades, the desktop's own disabled fade (`--ui-disabled-opacity`). */
const DISABLED_OPACITY = 0.5;

/**
 * Send with nothing it can send: the same round, in its place, faded as the
 * desktop's send fades while its box is empty, so nothing beside it moves as
 * the first word is typed. It stands under the system's disabled state, so
 * it takes no press and VoiceOver hears it dimmed. Note that its circle is
 * drawn as the ink rather than left to the prominent style, since that
 * style's disabled fill vanished on the composer's light glass, leaving a
 * faint arrow alone (Nov 29, 2026).
 */
function DisabledSend() {
  const colors = useColors();
  const round = useScaledSize(SEND_SIZE);
  const sendSize = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <Button
      modifiers={[
        buttonStyle("plain"),
        foregroundStyle(colors.GROUND),
        frame({ width: round, height: round }),
        SwiftModifiers.background(colors.TEXT, SwiftModifiers.shapes.circle()),
        ...roundFrame(round),
        SwiftModifiers.opacity(DISABLED_OPACITY),
        SwiftModifiers.disabled(true),
        accessibilityLabel("Send"),
      ]}
    >
      <Image {...glyphImage(GLYPH.SEND)} size={sendSize} modifiers={roundMark(round)} />
    </Button>
  );
}

/** What VoiceOver hears the round's spinner as: a Stop out, or words waiting on their holder. */
const SPINNER_WORDS = { STOPPING: "Stopping", WAITING: "Waiting" } as const;

/** The system's spinner in the round's place, at the round's size inside its press frame, while what the round stands for is under way. */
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

/** How far a box's field stands its words from the bar's edge above, its own room inside the thin edge. */
const FIELD_INSET = SPACE.TIGHT * 2 - BAR_EDGE;

/** How far the pill's field stands its words from the line's top and foot: a list row's, so one line stands a press tall, centered on the presses beside it, and a field grown past one line keeps its last line on their center. */
const PILL_FIELD_INSET = ROW_INSET.VERTICAL;

/** The least width the pill's field keeps beside its presses, three presses' worth, so a placeholder's first words and a typed line stay readable; what is picked, such as the model chip, is cut before the field goes under it. */
const FIELD_LEAST_WIDTH = PRESS_SIZE * 3;

/** A piece on the pill's line standing a press tall, so its words or capsule sit on the presses' center rather than the line's foot. */
const ON_PRESS_LINE = frame({ minHeight: PRESS_SIZE });

/** How far the field stands in from the bar's leading edge where no + leads it. */
const FIELD_LEADING = SPACE.ROW + 4 - BAR_EDGE;

/** How far a field standing over its row stands from the row, as the bar's own (`BAR_FOOT_GAP`), its words otherwise held apart from the row by the row's press frames alone. */
const FIELD_ROW_GAP = BAR_FOOT_GAP;

/** How far the field's words stand from Send's frame, which stands its round in by less than the row's spacing did. */
const FIELD_TRAILING = SPACE.TIGHT;

/** The most lines the field grows to before it scrolls its words; fewer at an accessibility size, where six of its lines with the keyboard up left the transcript over it no room, and one on a box's one line (`useOneLine`), where a line more stood its row behind the keyboard. */
const FIELD_LINES = { REGULAR: 6, LARGE: 3, ONE_LINE: 1 } as const;

/** The most lines a start page's field grows to before it scrolls its words: as many as a phone's sheet holds between its bar and the capsules docked on the keyboard, fewer at an accessibility size, and three in a window short of height, such as an iPhone on its side, where about eighty points stand between the bar and the capsules over the keyboard, so its last line stays in sight over them. */
const PAGE_FIELD_LINES = { REGULAR: 10, LARGE: 4, SHORT: 3 } as const;

/** The most lines a start page's field grows to, the fewer where the window is short of height or the text is large. */
function pageFieldLines(large: boolean, short: boolean): number {
  if (short) return PAGE_FIELD_LINES.SHORT;

  return large ? PAGE_FIELD_LINES.LARGE : PAGE_FIELD_LINES.REGULAR;
}

/** What the + is named by, whether it opens one act or a menu. */
export const ADD_LABEL = "Add";

/**
 * What the + offers where it opens a menu rather than one act, in the
 * menu's order from the +: its acts, such as Photos, then the menus within
 * it, such as an agent's Machine and MCP servers, then its switches, such as
 * an Inbox reply's Send as new.
 */
export type ComposerMenu = {
  readonly actions: readonly {
    readonly label: string;
    readonly symbol: Glyph;
    readonly onPress: () => void;
  }[];
  readonly submenus?: readonly BarMenu[] | undefined;
  readonly switches?: BarMenu["choices"] | undefined;
};

/** Words a send took and later handed back, refused, laid in ahead of anything typed since, on a line of their own, as the field lays back words a send did not take. */
export function wordsHandedBack(words: string, typed: string): string {
  return typed.trim() === "" ? words : `${words}\n${typed}`;
}

/**
 * A field whose words hold pills (`PillField`) in place of the system's
 * plain one: its door, through which its holder puts a picked mention's pill
 * where the `@` word stands, the `@` word its caret stands in as it moves,
 * and the files whose markers it draws as pills.
 */
export interface ComposerPills {
  readonly field: RefObject<PillFieldHandle | null>;
  readonly onAtWord: (word: CaretAtWord | undefined) => void;
  readonly files?: ReadonlySet<string> | undefined;
  /** Told as the field takes and lets go of the keyboard, so what an `@` offers can be read before one is typed. */
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  /** The file each held picture's pill draws its thumbnail from, by the picture's name (`PillField`'s `thumbnails`). */
  readonly thumbnails?: ReadonlyMap<string, string> | undefined;
  /** Opens a held picture full screen, by its name, as a press on its pill asks. */
  readonly onPicturePress?: ((name: string) => void) | undefined;
  /** What an `@` offers, drawn by the field's own native list, opened on the keystroke with no round trip (`FieldOffer`); none where the composer offers it otherwise. */
  readonly offer?: FieldOffer | undefined;
  /** Which composer this is, told with each key's lag (`PillField`'s `keySurface`); none where the composer names none. */
  readonly keySurface?: ProductKeySurface | undefined;
}

/**
 * How a composer stands: a conversation's one glass pill, as Messages stands
 * its field, the +, the field, what is picked for the message such as the
 * model, and its presses on one line (the developer's round 4, Nov 27,
 * 2026); a box, its field over a row of the + and the capsules saying where
 * the work runs, as the desktop composer stands, such as the share page's;
 * or a start page's, its field standing on the page itself with no glass, as
 * Mail's compose stands its body, its capsules docked on the keyboard apart
 * from it (`ComposerPageField`, `DockedTools`; round 4's New task, Nov 30,
 * 2026). Each is one composer: the field is the same field
 * (`useComposerParts`), so its pills, its growth and its keyboard are the
 * same.
 */
export const COMPOSER_LOOK = {
  PILL: "pill",
  BOX: "box",
  PAGE: "page",
} as const;

type ComposerLook = (typeof COMPOSER_LOOK)[keyof typeof COMPOSER_LOOK];

/** Whether a composer stands as the pill, the look it takes where none is given. */
function standsAsPill(look: ComposerLook | undefined): boolean {
  return look === undefined || look === COMPOSER_LOOK.PILL;
}

type ComposerProps = {
  /** How the composer stands; a conversation's pill where none is given. */
  readonly look?: ComposerLook | undefined;
  /** What the field says before anything is typed: "Reply", "Add a note". */
  readonly placeholder: string;
  /** The words in the field, where its holder keeps them, such as a thread's draft that outlives its screen; the field keeps its own where none are given. */
  readonly words?: string | undefined;
  /** Called with the words as they are typed. */
  readonly onWords?: ((words: string) => void) | undefined;
  /** Whether Send stands lit with no words typed, as it does once an ask's answer is picked. */
  readonly sendable?: boolean | undefined;
  /** Called with the words Send took out of the field; where none is given, the system's spinner stands in Send's place under words, as while a start is out, and Send disabled while the field is empty. */
  readonly onSend?: ComposerSend | undefined;
  /** Whether Send stands disabled under words, as Messages holds Send until a recipient is named, such as the share page's before a place is ticked; `onSend` is not asked while it is. */
  readonly sendHeld?: boolean | undefined;
  /** What Send stands for while the field is empty and `sendable`, where that is an act of its own rather than a message, such as a notice's Got it: its glyph on the same round and its name; Send's own once a word is typed. */
  readonly sendAs?: ComposerSendAs | undefined;
  /** Opens what the + adds, such as a picture; the + is not drawn where neither this nor `addMenu` is given. */
  readonly onAdd?: (() => void) | undefined;
  /** What the + opens as a menu in place of `onAdd`'s one act, such as an agent's Photos, Machine, and MCP servers. */
  readonly addMenu?: ComposerMenu | undefined;
  /** What the composer offers of a voice call into its agent: Talk in Send's place while the field holds nothing to send and no Stop stands, or the call's presses before Send while the call stands; none where it calls no one. */
  readonly call?: ComposerCall | undefined;
  /** Stops the turn under way, drawn as Stop in Send's place while the field is empty, as the panel's box offers it while its agent works. */
  readonly onStop?: (() => void) | undefined;
  /** Whether a Stop is out, which stands as the system's spinner in Stop's place until the agent stops. */
  readonly stopping?: boolean | undefined;
  /** What stands over the field inside the same glass: the pictures attached, and what a send that did not go said. */
  readonly head?: ReactNode;
  /** SwiftUI standing over the composer in a glass of its own, as the panel stands an agent's queue over its box: the messages queued behind the turn. Where none is given, the row standing there holds the dock's Jump to latest alone while its content offers it (`DockChips`). */
  readonly above?: ReactNode;
  /** A queued message's words being edited in the field: Send stands as Save, and, where it may steer, held it offers Steer, as the panel's held Send steers an edit. */
  readonly saving?: ComposerSaving | undefined;
  /** Whether the field takes the keyboard as it stands, as a new comment's field does once opened for its words. */
  readonly autoFocus?: boolean | undefined;
  /** Asks the field to take the keyboard, its caret after its words, each time the count moves, as Edit does once it lays a message's words in; none where nothing asks. */
  readonly focusAsk?: number | undefined;
  /** Asks the field to send its words through `onSend` each time the count moves, as a press of Send does, for a press standing apart from the field, such as a start page's Start in its sheet's bar; none where nothing asks. */
  readonly sendAsk?: number | undefined;
  /** Called with the file addresses of pictures dropped on the composer from Photos, Files, or another app, on an iPad; it takes no drop where none is given. */
  readonly onDropPictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
  /** Takes words pasted long enough to come as a file (`@repo/features/long-paste`), answering whether it did, so the field takes them back out of its words; they paste as words where none is given. */
  readonly onLongPaste?: ((words: string) => boolean) | undefined;
  /** A box's capsules saying where and how the work runs, such as a start's repository, leading the row under the field after the +, as the desktop composer's foot stands them; a pill holds none. */
  readonly tools?: ReactNode;
  /** What is picked for the message, such as an agent's model chip, before the presses: after the pill's field, or at the end of a box's row, as the desktop composer stands its model picker; none on a thread's, a Manager's, or a comment's reply. */
  readonly trailing?: ReactNode;
  /** Dictate, just before Send, and the strip that stands in the presses' place while a dictation records, as the desktop composer's (`dictation-strip.tsx`); none where the composer takes none. */
  readonly dictation?: ComposerDictation | undefined;
  /** Draws the words with their mentions as pills (`ComposerPills`), as the desktop's box draws its chips, and hands the field's door, the `@` word, and the files to its holder; the same field, with none of those, where none is given. */
  readonly pills?: ComposerPills | undefined;
  /** The names a flow finds the field and the + by, where its holder names its own. */
  readonly testIds?: { readonly field: string; readonly add: string } | undefined;
};

/** Where a dictation stands: none under way, its voice recording, or its clip being heard as words. */
export const DICTATION_PHASE = {
  IDLE: "idle",
  RECORDING: "recording",
  TRANSCRIBING: "transcribing",
} as const;

export type DictationPhase = (typeof DICTATION_PHASE)[keyof typeof DICTATION_PHASE];

/** A composer's dictation, as the desktop's box offers it: where it stands, when its recording began, and its three presses. */
export interface ComposerDictation {
  readonly phase: DictationPhase;
  /** When the recording began, which the strip's clock counts from; none while nothing records. */
  readonly startedAt: number | undefined;
  /** Opens the microphone and starts recording. */
  readonly onStart: () => void;
  /** Drops the recording unsent, as the desktop strip's ✕ does. */
  readonly onCancel: () => void;
  /** Sends the recording to be heard as words, as the strip's ✓ does. */
  readonly onFinish: () => void;
  /** The microphone's average power just now, in decibels below full scale as iOS's recorder meters it, which the strip's wave reads on its own beat while the recording runs, as the desktop's wave reads its analyzer; none metered reads as silence. */
  readonly readPower: () => number | undefined;
}

/** The desktop's words for a dictation's presses and its wait (`dictation-strip.tsx`). */
const DICTATION_WORDS = {
  DICTATE: "Dictate",
  CANCEL: "Cancel",
  FINISH: "Done",
  TRANSCRIBING: "Transcribing",
} as const;

/** How far the row under the field stands in from the glass on each side, so Send's round at its end keeps the room the + keeps at its start, rather than meeting the glass's edge once the reader's text grows it past its press frame. */
const ROW_SIDES = padding({ horizontal: SPACE.TIGHT });

/** The wave's height at the default text size, in points, as tall as the desktop's. */
const WAVE_HEIGHT = 20;

/** A bar's width and the room between bars, in points, as the desktop's stand. */
const WAVE_BAR_WIDTH = 2;
const WAVE_BAR_GAP = 2;

/** The least a bar stands at, as a share of the wave's height, so silence is a dot rather than nothing. */
const WAVE_REST = 0.08;

/** How often the wave reads the microphone and adds a bar: ten bars a second, half the desktop's pace, so the wave renders on the JavaScript thread ten times a second rather than twenty. */
const WAVE_BEAT_MS = 100;

/** How far ahead a recording's clock may count, which no dictation reaches: a day. */
const CLOCK_REACH_MS = 86_400_000;

/**
 * The strip's clock: how long the recording has run, as the system's own
 * timer text counts it on ("0:07"), so it ticks with no render of ours; it
 * stands at 0:00 until the recording has started.
 */
function DictationClock({ startedAt }: { readonly startedAt: number | undefined }) {
  const colors = useColors();
  const [opened] = useState(() => Date.now());
  const lower = new Date(startedAt ?? opened);

  return (
    <Text
      timerInterval={{ lower, upper: new Date(lower.getTime() + CLOCK_REACH_MS) }}
      countsDown={false}
      {...(startedAt === undefined ? { pauseTime: lower } : {})}
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE }),
        SwiftModifiers.monospacedDigit(),
        foregroundStyle(colors.TEXT_MUTED),
      ]}
    />
  );
}

/** One of the dictation's presses: its glyph alone at a press's size, in the muted ink, heard by its words. */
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
  const size = useScaledSize(MARK_SIZE.LEAD + 2);

  return (
    <Button
      onPress={onPress}
      modifiers={[
        buttonStyle("borderless"),
        accessibilityLabel(label),
        accessibilityIdentifier(`dictation-${label.toLowerCase()}`),
      ]}
    >
      <Image {...glyphImage(glyph)} size={size} color={colors.TEXT_MUTED} modifiers={PRESS_FRAME} />
    </Button>
  );
}

/**
 * The voice as it is heard, as the desktop's strip draws it: one bar per
 * beat, as loud as the microphone was, scrolling in at the trailing end and
 * clipped at the leading one, each bar centered on the line so silence is a
 * row of dots. Note that the bars are SwiftUI's own capsules, because neither
 * SwiftUI nor `@expo/ui` nor Expo offers a level meter to stand in their
 * place, and each bar is named by its beat, so a beat adds one bar and lets
 * one go rather than redrawing every bar. Where the reader reduces motion
 * the bars rest, as the desktop holds its own still, while the clock counts.
 */
function DictationWave({ readPower }: { readonly readPower: () => number | undefined }) {
  const colors = useColors();
  const reduced = useReduceMotion();
  const height = useScaledSize(WAVE_HEIGHT);
  const [wave, setWave] = useState<Wave>(QUIET_WAVE);

  useEffect(() => {
    if (reduced) return;

    const beat = setInterval(
      () => setWave((held) => pushedWave(held, levelOfPower(readPower()))),
      WAVE_BEAT_MS,
    );

    return () => clearInterval(beat);
  }, [readPower, reduced]);

  return (
    <HStack
      spacing={WAVE_BAR_GAP}
      modifiers={[
        frame({
          minWidth: 0,
          maxWidth: Infinity,
          minHeight: height,
          maxHeight: height,
          alignment: "trailing",
        }),
        clipped(),
        accessibilityHidden(),
      ]}
    >
      {wave.levels.map((level, index) => (
        <Capsule
          key={wave.first + index}
          modifiers={[
            frame({
              width: WAVE_BAR_WIDTH,
              height: Math.max(WAVE_BAR_WIDTH, Math.max(WAVE_REST, level) * height),
            }),
            foregroundStyle(colors.TEXT_MUTED),
          ]}
        />
      ))}
    </HStack>
  );
}

/**
 * The row under the field while a dictation stands, as the desktop's strip
 * stands at its box's foot: ✕, which drops the recording, how long it has
 * run, the voice as it is heard, and ✓, which sends it to be heard; and,
 * once sent, that it is being heard, under the system's spinner, until the
 * words land in the field.
 */
function DictationStrip({ dictation }: { readonly dictation: ComposerDictation }) {
  const colors = useColors();

  if (dictation.phase === DICTATION_PHASE.TRANSCRIBING) {
    return (
      <HStack spacing={TOOL_SPACING} modifiers={[ROW_SIDES]}>
        <ProgressView modifiers={[...PRESS_FRAME, tint(colors.TEXT_MUTED)]} />
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {DICTATION_WORDS.TRANSCRIBING}
        </Text>
        <Spacer />
      </HStack>
    );
  }

  return (
    <HStack spacing={TOOL_SPACING} modifiers={[ROW_SIDES]}>
      <DictationPress
        glyph={GLYPH.REMOVE}
        label={DICTATION_WORDS.CANCEL}
        onPress={dictation.onCancel}
      />
      <DictationClock startedAt={dictation.startedAt} />
      <DictationWave readPower={dictation.readPower} />
      <DictationPress
        glyph={GLYPH.CHECK}
        label={DICTATION_WORDS.FINISH}
        onPress={dictation.onFinish}
      />
    </HStack>
  );
}

/**
 * The pill's presses while a dictation stands, after its field, in Dictate's
 * and Send's place: ✕, how long it has run, the voice as it is heard, and ✓;
 * then, once sent, that it is being heard, the system's spinner where Send
 * stands, until the words land in the field.
 */
function PillDictation({ dictation }: { readonly dictation: ComposerDictation }) {
  const colors = useColors();

  if (dictation.phase === DICTATION_PHASE.TRANSCRIBING) {
    return (
      <>
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_LINE }),
            foregroundStyle(colors.TEXT_MUTED),
            ON_PRESS_LINE,
          ]}
        >
          {DICTATION_WORDS.TRANSCRIBING}
        </Text>
        <ProgressView modifiers={[...PRESS_FRAME, tint(colors.TEXT_MUTED)]} />
      </>
    );
  }

  return (
    <>
      <DictationPress
        glyph={GLYPH.REMOVE}
        label={DICTATION_WORDS.CANCEL}
        onPress={dictation.onCancel}
      />
      <HStack modifiers={[ON_PRESS_LINE]}>
        <DictationClock startedAt={dictation.startedAt} />
      </HStack>
      <HStack modifiers={[ON_PRESS_LINE]}>
        <DictationWave readPower={dictation.readPower} />
      </HStack>
      <DictationPress
        glyph={GLYPH.CHECK}
        label={DICTATION_WORDS.FINISH}
        onPress={dictation.onFinish}
      />
    </>
  );
}

/** An act Send stands for while the field is empty, as the panel's empty Send reads Got it on a notice. */
export interface ComposerSendAs {
  readonly label: string;
  readonly symbol: Glyph;
}

/** What Send does while the field holds a queued message's words being edited. */
export interface ComposerSaving {
  /** Writes the words back into the message's place in the queue. */
  readonly onSave: ComposerSend;
  /** Sends them now as that message, steering the turn; none where it may not. */
  readonly onSteer?: ComposerSend | undefined;
}

/** The panel's words for an edit's two ways. */
const SAVING_WORDS = { SAVE: "Save", STEER: "Steer" } as const;

/**
 * Send while the field holds a queued message's words: the same round
 * button, its mark a check, which saves them back in the message's place;
 * where it may steer, the system's menu with a primary act, so a tap saves
 * and a hold offers Steer, as the panel's held Send steers an edit.
 */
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

/**
 * The round button at the field's end, the system's own prominent circle as
 * Messages draws Send: Send in the ink once there is something to send, or,
 * while nothing is typed, Stop while a turn runs, and the system's spinner
 * once it is pressed, and else Talk where the composer calls its agent, the
 * waveform on the same circle, as ChatGPT's composer offers voice, so the
 * first word turns it into Send; and Send disabled while the field is empty
 * and none of those stands, or while its words have nowhere to go yet, as
 * the desktop's send stands unpressable in its place (`DisabledSend`).
 * Words its holder cannot send yet, as a start's while what it starts in is
 * still being read or while a start is out, stand the system's spinner in
 * Send's place, as the desktop's start box shows one while a start is out.
 * Where the empty field's Send stands for an act of its own (`sendAs`), such
 * as a notice's Got it, the round wears that act's glyph and name until a
 * word is typed.
 */
function SendButton({
  empty,
  typed,
  held,
  onSend,
  sendAs,
  onStop,
  stopping,
  onTalk,
}: {
  readonly empty: boolean;
  /** Whether the field holds words, which make the round Send whatever it stood for while empty. */
  readonly typed: boolean;
  /** Whether Send stands dimmed and takes no press, its message having nowhere to go yet. */
  readonly held: boolean;
  readonly onSend: (() => void) | undefined;
  readonly sendAs: ComposerSendAs | undefined;
  readonly onStop: (() => void) | undefined;
  readonly stopping: boolean;
  readonly onTalk: (() => void) | undefined;
}) {
  const colors = useColors();
  // Note that the circle and its marks grow with the reader's text size, as Messages' Send does, so the field's words never outgrow the button beside them.
  const round = useScaledSize(SEND_SIZE);
  const stopSize = useScaledSize(MARK_SIZE.GLYPH - 2);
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

  // Note that an empty field with nothing for Send to stand for, and words whose holder has nowhere to send them yet, stand Send disabled in its place (Dean, Nov 29, 2026, as the desktop's), so the row never shifts as the first word is typed.
  if (empty || held) return <DisabledSend />;

  if (onSend === undefined) return <RoundSpinner label={SPINNER_WORDS.WAITING} />;

  const act = typed ? undefined : sendAs;

  return (
    <Button
      onPress={onSend}
      modifiers={[...roundModifiers(colors, round), accessibilityLabel(act?.label ?? "Send")]}
    >
      <Image
        {...glyphImage(act?.symbol ?? GLYPH.SEND)}
        size={sendSize}
        modifiers={roundMark(round)}
      />
    </Button>
  );
}

/** What the + menu holds, wherever its button stands: its acts, a rule, then its choices within and its switches. */
export function AddMenuItems({ menu }: { readonly menu: ComposerMenu }) {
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

/** The + as a menu, as SwiftUI draws one from a press. */
function AddMenu({ menu, testId }: { readonly menu: ComposerMenu; readonly testId: string }) {
  const colors = useColors();
  const addSize = useScaledSize(MARK_SIZE.LEAD + 2);

  return (
    <Menu
      label={
        <Image
          {...glyphImage(GLYPH.ADD)}
          size={addSize}
          color={colors.TEXT_MUTED}
          modifiers={PRESS_FRAME}
        />
      }
      modifiers={[accessibilityLabel(ADD_LABEL), accessibilityIdentifier(testId)]}
    >
      <AddMenuItems menu={menu} />
    </Menu>
  );
}

/** The name a flow finds a composer's + by, where its holder names none. */
const ADD_TEST_ID = "composer-add";

/**
 * The + that leads a bar of glass: a menu of what it adds where it offers
 * more than one thing, else its one act, such as a picture; nothing where it
 * is given neither.
 */
export function AddPress({
  menu,
  onAdd,
  testId = ADD_TEST_ID,
}: {
  readonly menu?: ComposerMenu | undefined;
  readonly onAdd?: (() => void) | undefined;
  /** The name a flow finds the + by. */
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const addSize = useScaledSize(MARK_SIZE.LEAD + 2);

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
        color={colors.TEXT_MUTED}
        modifiers={PRESS_FRAME}
      />
    </Button>
  );
}

/** The composer's pieces: the field, a call's presses, and Send or Stop, laid out on the pill's line (`PillEnd`) or in the row under a box's field (`ComposerRow`). */
interface ComposerParts {
  readonly field: ReactElement;
  readonly call: ReactElement | null;
  readonly send: ReactElement;
}

/** The composer's pieces, the field holding its words and Send sending them. */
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
  // Note that a composer whose holder names no field of pills holds a door of its own, since Send takes its words through one.
  const ownDoor = useRef<PillFieldHandle>(null);
  const door = pills?.field ?? ownDoor;
  const [typed, setTyped] = useState(held ?? "");
  const words = held ?? typed;
  // The words as last typed or handed, which a paste is read against.
  const shown = useRef(words);
  useEffect(() => {
    if (held !== undefined) shown.current = held;
  }, [held]);

  // Note that the field takes the keyboard once its holder's words have landed in it.
  useEffect(() => {
    if (focusAsk === undefined || focusAsk === 0) return;
    door.current?.focus();
  }, [focusAsk, door]);

  // Note that a long paste its holder took as a file is taken back out of the words at once, since the field hears no paste of its own, only its words as they change.
  const type = (next: string) => {
    const pasted = onLongPaste === undefined ? undefined : longPasteIn(shown.current, next);
    const taken = pasted !== undefined && onLongPaste?.(pasted.words) === true;
    const typedNow = taken ? pasted.kept : next;
    shown.current = typedNow;
    setTyped(typedNow);
    onWords?.(typedNow);
  };

  const empty = words.trim() === "" && !sendable;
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

  // Note that a press sends what the field holds, once (`pressSend`), read against the words this render drew Send over; words given back are what the field last held, never a paste, so they are read against themselves and stand as words whatever their length.
  const takeFor = (act: ComposerSend) => {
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

  // Note that a send the composer's holder took says so to the dock the composer stands in, so its content, such as a thread, brings the reader to its newest row, where the reply lands; one it refused, as an answer that does not read, moves nothing.
  const saySent = useSaySent();

  const send =
    onSend === undefined
      ? undefined
      : () =>
          takeFor((words) => {
            const went = onSend(words);

            if (went) saySent?.();

            return went;
          });

  // Note that a send asked from apart from the field goes through the same take as Send's, so words it hands back refused are read as the field's own rather than as a paste (`shown`); the press is kept as this render drew it, and run once each time the count moves.
  const asked = useRef(send);
  useEffect(() => {
    asked.current = send;
  });
  // Note that the count it stood at as the field first drew is taken as heard, so a field drawn anew never sends again for a press already answered.
  const { sendAsk } = props;
  const heardAsk = useRef(sendAsk);
  useEffect(() => {
    if (sendAsk === heardAsk.current) return;
    heardAsk.current = sendAsk;
    asked.current?.();
  }, [sendAsk]);
  const { onSave, onSteer } = props.saving ?? {};

  // Note that a box's field keeps no room under its last line, which with the bar's double step and the row's press frames stood about thirty points of air between the words and the row under it; it keeps a press's height, the least target, so a press anywhere on it still takes the keyboard. The pill's field stands as a list row's words, its line centered on the presses beside it, the + leading it with no room of its own between.
  const pill = standsAsPill(props.look);
  const leads = pill && (props.addMenu !== undefined || props.onAdd !== undefined);

  // Note that a page's field keeps no room of its own, since the page sets its words in from its edges as it sets in what stands over them.
  const room = page
    ? padding({ all: 0 })
    : padding({
        top: pill ? PILL_FIELD_INSET : FIELD_INSET,
        bottom: pill ? PILL_FIELD_INSET : 0,
        trailing: FIELD_TRAILING,
        leading: leads ? 0 : FIELD_LEADING,
      });

  // Note that the field with its room stands at least as tall as its buttons' frames, so one line sits level with them in a row laid along its foot, and a longer field grows up from there. It takes every point of width its container leaves it, so its text view is sized at that one width as its words change, rather than asking its ideal width too.
  const span = frame({
    minWidth: pill ? FIELD_LEAST_WIDTH : 0,
    minHeight: PRESS_SIZE,
    maxWidth: Number.POSITIVE_INFINITY,
    alignment: "leading",
  });

  // Note that the field is UIKit's text view, which stands in the glass through a host of its own, its width the glass's and its height its words'.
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
          placeholder={placeholder}
          maxLines={lines}
          onAtWord={pills?.onAtWord}
          onFocusChange={pills?.onFocusChange}
          offer={pills?.offer}
          keySurface={pills?.keySurface}
          autoFocus={props.autoFocus === true}
          testID={testIds?.field ?? "composer-field"}
        />
      </HostedViews>
    </VStack>
  );

  return {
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
          onStop={onStop}
          stopping={stopping}
          onTalk={call?.kind === COMPOSER_CALL.TALK ? call.onTalk : undefined}
        />
      ) : (
        <SaveButton
          onSave={() => takeFor(onSave)}
          onSteer={onSteer === undefined ? undefined : () => takeFor(onSteer)}
        />
      ),
  };
}

/** How far apart the capsules stand in the row under the field. */
const TOOL_SPACING = SPACE.TIGHT * 2;

/**
 * The capsules saying where a message runs, scrolling sideways where they
 * outrun the row, and fading out softly at an end while more of them lies
 * past it (`FadingScroll`).
 */
function CapsuleScroll({
  children,
  onWhole,
  shadowRoom = 0,
}: {
  readonly children: ReactNode;
  readonly onWhole: (width: number) => void;
  /** How far the capsules stand clear of the scroll above and below, so a glass capsule's shadow is never cut; none for a row inside a glass of its own, whose capsules cast none. */
  readonly shadowRoom?: number | undefined;
}) {
  return (
    <FadingScroll>
      {/* Note that the capsules inside a sideways scroll stand at their whole width, so it is measured here before the padding the fade keeps clear. */}
      <HStack
        spacing={TOOL_SPACING}
        modifiers={[
          onGeometryChange(({ width }) => onWhole(width)),
          padding({ trailing: SPACE.ROW, vertical: shadowRoom }),
        ]}
      >
        {children}
      </HStack>
    </FadingScroll>
  );
}

/** The widths the row under the field is laid out by, in points: its own, the + at its start, what stands at its end, the capsules' whole, and, each at its whole width, what is picked (the model chip) and the presses after it. */
type RowWidths = {
  readonly row: number;
  readonly add: number;
  readonly end: number;
  readonly capsules: number;
  readonly picked: number;
  readonly presses: number;
};

/** A row not yet measured. */
const UNMEASURED: RowWidths = { row: 0, add: 0, end: 0, capsules: 0, picked: 0, presses: 0 };

/** Whether the capsules stand on a line of their own: where they would not stand whole between the + and what stands at the row's end; a row not yet measured keeps one line. */
function capsulesOwnLine(widths: RowWidths): boolean {
  const room = widths.row - widths.add - widths.end - TOOL_SPACING * 2;

  return widths.row > 0 && widths.capsules > room;
}

/** Whether what is picked and the presses fit the row whole on one line, each at its whole width; a row not yet measured keeps one line. */
function endFits(widths: RowWidths): boolean {
  const gap = widths.picked > 0 && widths.presses > 0 ? TOOL_SPACING : 0;

  return widths.row === 0 || widths.picked + gap + widths.presses <= widths.row;
}

/** Whether what is picked holds its whole width: where it fits the row even on a line of its own; a chip not yet measured holds it, so it is measured whole. */
function pickedWhole(widths: RowWidths): boolean {
  return widths.row === 0 || widths.picked <= widths.row;
}

/**
 * The row under the field, as the desktop composer's foot stands it: the +
 * at its start and the capsules saying where the message runs after it,
 * then at its end what is picked for it, such as the model, whole, a call's
 * presses, and Send or Stop, inside the composer's own glass, so the
 * keyboard that lifts the composer never covers them. Where the capsules
 * would not stand whole between them, as on a phone or the folded Duo,
 * where the model and the presses left them a few letters, the + and the
 * capsules take a line of their own over the rest, as a page's chips stand
 * one to a line where a row has no room for them, and there scroll
 * sideways where they still outrun it, fading where they run on
 * (`CapsuleScroll`).
 */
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

  // Note that each width is set only as it changes, and none of them moves with the layout chosen, so choosing one line or two never turns the choice again.
  const measured = (key: keyof RowWidths) => (width: number) =>
    setWidths((was) => (was[key] === width ? was : { ...was, [key]: width }));

  // Note that the end keeps the widest it has stood, so the capsules don't jump back up beside it as Talk gives way to Send under the first word typed.
  const measuredEnd = (width: number) =>
    setWidths((was) => (width <= was.end ? was : { ...was, end: width }));

  // Note that a change of the reader's text size measures the end again, since a chip too wide for even a line of its own is cut and so no longer measured whole, and the end's widest kept would hold the old size's.
  useEffect(() => {
    setWidths((was) => (was.picked === 0 && was.end === 0 ? was : { ...was, picked: 0, end: 0 }));
  }, [scale]);

  // Note that a dictation under way stands its strip in the row's place, as the desktop's strip stands in its box's foot.
  if (dictation !== undefined && dictation.phase !== DICTATION_PHASE.IDLE) {
    return <DictationStrip dictation={dictation} />;
  }

  const start = (
    <HStack spacing={TOOL_SPACING}>
      <HStack modifiers={[onGeometryChange(({ width }) => measured("add")(width))]}>
        <AddPress menu={addMenu} onAdd={onAdd} testId={testIds?.add} />
      </HStack>
      {/* Note that the capsules' scroll stands even with no capsules in it, since it is what takes the row's middle and stands Dictate and Send at the row's end, as on a comment's reply. */}
      <CapsuleScroll onWhole={measured("capsules")}>{tools}</CapsuleScroll>
    </HStack>
  );

  // Note that what is picked and the presses are each measured at their whole width (`fixedSize`) whichever layout stands, so the layout never feeds what chooses it; a model of a longer or shorter name is measured as it is drawn.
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

  // Note that what is picked for the message, such as the model, is offered the row first and holds its whole words, so the capsules before it give way rather than cut its name short, as Apple's own rows never cut a control's word where they have room; a priority alone still left the agent page's chip "Op…" beside the capsules' scroll.
  const end = (
    <HStack
      spacing={TOOL_SPACING}
      modifiers={[layoutPriority(1), onGeometryChange(({ width }) => measuredEnd(width))]}
    >
      {picked}
      {presses}
    </HStack>
  );

  // Note that an end wider than the row, as at an accessibility size on a phone, stands what is picked on a line of its own over the presses, as iOS stacks a row's parts at those sizes, so the model's name stays whole and Send stays inside the glass; past even that line's width the name is cut.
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
        // Note that the row is measured as the room the glass gives it, never its own content's width, since an end holding its whole width past that room had grown the row, and the glass with it, to fit, so the end always seemed to fit (`endFits`).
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

/**
 * The pill's end, after its field, on the field's last line, as Messages'
 * field stands its presses: what is picked for the message (an agent's model
 * chip), Dictate, and the round button, Send, or Stop
 * while the agent works; a dictation under way stands its strip in Dictate's
 * and the round's place. While a call into the agent stands, its three
 * presses take the model chip's and Dictate's place, since the call holds the
 * microphone and a phone's pill has no room for all of them. Note that the
 * model chip is offered its whole width first, but the field keeps its least
 * (`FIELD_LEAST_WIDTH`), so at a large text size the chip's name is cut
 * rather than the field, with no width of ours measured.
 */
function PillEnd({
  props,
  parts,
  pickedApart,
}: {
  readonly props: ComposerProps;
  readonly parts: ComposerParts;
  /** Whether what is picked stands on a line of its own under the field's (`FieldLine`), so the line leaves it out. */
  readonly pickedApart: boolean;
}) {
  const { trailing, dictation } = props;
  const calling = parts.call !== null;

  if (dictation !== undefined && dictation.phase !== DICTATION_PHASE.IDLE) {
    return <PillDictation dictation={dictation} />;
  }

  return (
    <>
      {trailing === undefined || calling || pickedApart ? null : (
        <HStack modifiers={[layoutPriority(1), ON_PRESS_LINE]}>{trailing}</HStack>
      )}
      {/* Note that Dictate stands whether or not words are typed, as the desktop's stands, so the field never widens under the first word (Dean, Nov 29, 2026). */}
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

/**
 * Whether a box stands on one line, as the pill does: in a window short of
 * height, such as an iPhone on its side, while the keyboard stands, where
 * about a hundred points stand between the screen's bar and the keyboard,
 * too few for a box's field over its row. Its field holds one line and
 * scrolls, and the capsules saying where the work runs step aside until the
 * keyboard goes, the + and the pill's end standing beside the field. Note
 * that it turns on the window's height and the keyboard alone, never on the
 * text size, as iOS's vertical size class does.
 */
function useOneLine(props: ComposerProps): boolean {
  const { height } = useWindowDimensions();
  // Note that the keyboard is read from the system's own, not the dock's overlap (`useDockKeyboard`), since that is handed to the dock's content alone and the bar is not its content.
  const keyboard = useKeyboardHeight() > 0;

  return (
    props.look === COMPOSER_LOOK.BOX &&
    keyboard &&
    heightClass(height) === WINDOW_SIZE_CLASS.COMPACT
  );
}

/**
 * The field's line, the one place the field stands in either look: in the
 * pill, the + before it and the pill's end after it, laid along its last
 * line; in a box, the field alone, its row standing under the line. Past the
 * accessibility sizes the pill stands what is picked, the model chip, on a
 * line of its own under the field's, at its end, as the box's row stands it
 * over its presses there, so neither the field's words ("Send…") nor the
 * model's name ("Op…") is cut to a word, but for a box standing on one line
 * in a short window (`oneLine`), whose one row is the point. Note that the field keeps this one
 * parent whatever stands beside or under it, so nothing a holder gives or
 * takes away, nor a press or the chip's line coming and going, draws it
 * anew and lets go of its keyboard.
 */
function FieldLine({
  props,
  parts,
  oneLine = false,
}: {
  readonly props: ComposerProps;
  readonly parts: ComposerParts;
  /** Whether a box stands on one line in the pill's slots (`useOneLine`), as in a short window with the keyboard up, where what is picked stays on the field's line rather than standing a line under it. */
  readonly oneLine?: boolean | undefined;
}) {
  const pill = standsAsPill(props.look);
  const large = useAccessibilitySize() && !oneLine;
  const calling = parts.call !== null;
  const dictating = props.dictation !== undefined && props.dictation.phase !== DICTATION_PHASE.IDLE;
  const pickedApart = pill && large && props.trailing !== undefined && !calling && !dictating;

  return (
    <VStack alignment="trailing" spacing={TOOL_SPACING}>
      <HStack alignment="bottom" spacing={BAR_ROW_SPACING}>
        {pill ? (
          <AddPress menu={props.addMenu} onAdd={props.onAdd} testId={props.testIds?.add} />
        ) : null}
        {parts.field}
        {pill ? <PillEnd props={props} parts={parts} pickedApart={pickedApart} /> : null}
      </HStack>
      {pickedApart ? (
        <HStack modifiers={[ON_PRESS_LINE, padding({ trailing: FIELD_TRAILING })]}>
          {props.trailing}
        </HStack>
      ) : null}
    </VStack>
  );
}

/**
 * A composer in the system's Liquid Glass at the screen's foot, above the tab
 * bar. A conversation's stands as one pill (`COMPOSER_LOOK.PILL`), a bar's
 * height tall (`BAR_HEIGHT`) and `BAR_MARGIN` in from the screen's edges, as
 * Messages stands its field: the + for what a message carries, the field,
 * which grows with its words, the model chip on an agent's own page,
 * Dictate, and Send filled with the ink, or Stop while the field is empty
 * and a turn runs. A start's stands as the desktop's box
 * (`COMPOSER_LOOK.BOX`): the field, and under it the row of the +, the
 * capsules saying where the work runs, what is picked for it, Dictate, and
 * Send. Where its holder keeps the words, the field follows them, so words a
 * refused send hands back stand in it again; else it empties on Send.
 * Pictures dropped on it, on an iPad, go to its holder's `onDropPictures`. It
 * stands in a React Native bar (`GlassBar`), docked over a compact window's
 * screen (`GlassDock`), Jump to latest standing over its end in the row of
 * capsules over it (`DockChips`).
 */
export function Composer(props: ComposerProps) {
  const { onDropPictures } = props;
  const oneLine = useOneLine(props);
  // Note that a box on one line stands its field in the pill's slots, the + before it and the pill's end after it, so the same `FieldLine` holds it and its keyboard.
  const standing = oneLine ? { ...props, look: COMPOSER_LOOK.PILL } : props;
  const parts = useComposerParts(standing, oneLine);
  // Note that a composer with no row of capsules of its own, such as a Manager thread's, stands Jump to latest in a row of its own over it while the dock's content offers it, so it stands where an agent's page stands it.
  const above = useDockAbove(props.above);
  const box = props.look === COMPOSER_LOOK.BOX;
  // Note that a box on one line keeps a foot, empty, rather than none, since the bar stands a row with no foot in a shape of its own, and the field moved into it would be drawn anew and let go of the keyboard.
  const row = oneLine ? null : <ComposerRow props={props} parts={parts} />;

  return (
    <GlassBar
      head={props.head}
      heads={props.pills !== undefined}
      foot={box ? row : undefined}
      above={above}
      modifiers={onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]}
    >
      <FieldLine props={standing} parts={parts} oneLine={oneLine} />
    </GlassBar>
  );
}

/**
 * The same composer at the foot of a SwiftUI column, such as a split view's
 * detail, where no React Native bar can stand: the same pill, or a box's
 * field over its row, in the system's own glass, rounded as the bar is
 * (`BAR_GLASS`), taking pictures dropped on it as the bar does, and Jump to
 * latest standing over its end while the page it stands under offers it, as
 * over the docked composer (`useDockAbove`).
 */
export function ComposerFoot(props: ComposerProps) {
  const above = useDockAbove(props.above);

  return <GlassComposer props={props} above={above} margin />;
}

/**
 * The same composer standing inside a block of a SwiftUI list, such as an
 * Inbox feed card's foot: the column's glass pill, at the width its block
 * gives it, with no margin of its own, since the block sets it in, and its
 * head standing whole, however long an ask it holds, since the list scrolls
 * it (`BarHead`'s `inPlace`).
 */
export function ComposerInCard(props: ComposerProps) {
  return <GlassComposer props={props} above={props.above} margin={false} />;
}

/** The composer in the system's own glass, inside SwiftUI, under what stands `above` it: `ComposerFoot`'s, `margin` in from a column's edges and over its foot, or `ComposerInCard`'s, flush with what holds it. */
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
  const parts = useComposerParts(props);
  const box = props.look === COMPOSER_LOOK.BOX;

  const glass = [
    padding({ all: BAR_EDGE }),
    ...BAR_GLASS,
    ...(margin ? [padding({ horizontal: BAR_MARGIN, bottom: SPACE.ROW })] : []),
    ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
  ];

  // Note that the composer keeps its place under what stands over it whether or not anything stands there, and its field keeps its column whether or not a head stands over it, so neither the queue nor the `@` offer coming and going draws the field anew and drops its keyboard.
  return (
    <VStack spacing={SPACE.TIGHT * 2}>
      {above ?? null}
      <VStack alignment="leading" spacing={SPACE.TIGHT * 2} modifiers={glass}>
        {props.head === undefined ? null : <BarHead inPlace={margin}>{props.head}</BarHead>}
        <VStack alignment="leading" spacing={FIELD_ROW_GAP}>
          <FieldLine props={props} parts={parts} />
          {box ? <ComposerRow props={props} parts={parts} /> : null}
        </VStack>
      </VStack>
    </VStack>
  );
}

/** What a start page's field takes: the words its holder keeps, its field of pills, and what sends them, which a press apart from the field asks for (`sendAsk`). */
type PageFieldProps = Pick<
  ComposerProps,
  "placeholder" | "onLongPaste" | "autoFocus" | "onSend" | "sendAsk"
> & {
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly pills: ComposerPills;
  /** The name a flow finds the field by. */
  readonly testId: string;
};

/**
 * A start page's field (`COMPOSER_LOOK.PAGE`), standing on the page itself
 * in the body's type with no glass around it, as Mail's compose stands its
 * body: the composer's own field, its pills, its growth to its most lines
 * and its keyboard the same as every composer's, with no room of its own,
 * since the page sets it in. Its words are its holder's, and a press apart
 * from it, such as Start in the sheet's bar, sends them through `onSend` by
 * moving `sendAsk`, the same take as Send's.
 */
export function ComposerPageField(props: PageFieldProps) {
  const { testId, ...rest } = props;

  return useComposerParts({
    ...rest,
    look: COMPOSER_LOOK.PAGE,
    testIds: { field: testId, add: ADD_TEST_ID },
  }).field;
}

/** The system's glass circle a docked press stands in, as a capsule beside it stands in the system's glass capsule. */
function glassRound(colors: ReturnType<typeof useColors>): readonly ModifierConfig[] {
  return [buttonStyle("glass"), SwiftModifiers.buttonBorderShape("circle"), tint(colors.TEXT)];
}

/** A docked press's glyph, set in the capsules' words' type, so the circle stands as tall as a capsule beside it. */
function DockedGlyph({ glyph }: { readonly glyph: Glyph }) {
  return <Image {...glyphImage(glyph)} modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE })]} />;
}

/** A docked press: its glyph alone in the system's glass circle, heard by its words. */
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

/** The docked +: the system's menu of what it adds where it offers more than one thing, else its one act, in the same glass circle; nothing where it is given neither. */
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

/** Nothing to do with the capsules' whole width, which only a box's row lays itself out by. */
function unmeasured(): void {}

/**
 * A start page's capsules, docked on the keyboard apart from its field
 * (`ComposerPageField`), as round 4's New task stands them (Nov 30, 2026):
 * the + in the system's glass circle, then the capsules saying where and
 * how the work runs, each the system's glass capsule, scrolling sideways
 * where they outrun the row and fading where they run on (`CapsuleScroll`),
 * then Dictate and Talk where the page offers them, each in a glass circle.
 * The row stands in from the column's edges as the pill does
 * (`BAR_MARGIN`). While a dictation stands, its strip stands in the row's
 * place in a glass of its own, as the pill's stands in its presses' place.
 */
export function DockedTools({
  addMenu,
  onAdd,
  tools,
  dictation,
  onTalk,
  addTestId,
}: Pick<ComposerProps, "addMenu" | "onAdd" | "tools" | "dictation"> & {
  /** Talk at the row's end, as the pill's empty field offers it; none where the page offers none, or while words stand to start on. */
  readonly onTalk?: (() => void) | undefined;
  /** The name a flow finds the + by. */
  readonly addTestId: string;
}) {
  if (dictation !== undefined && dictation.phase !== DICTATION_PHASE.IDLE) {
    return (
      <VStack
        alignment="leading"
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
          padding({ all: BAR_EDGE }),
          ...BAR_GLASS,
          padding({ horizontal: BAR_MARGIN }),
        ]}
      >
        <DictationStrip dictation={dictation} />
      </VStack>
    );
  }

  return (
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
  );
}
