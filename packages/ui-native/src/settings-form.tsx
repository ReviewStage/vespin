// settings-form.tsx -- the app's Settings as SwiftUI's own Form: its sections' rows on the brand's surface over the sidebar's ground, an account's face and address, a value, a script read whole, a switch, a row that goes to a page or out of the app, a choice among a few, workspaces, or people, an act, a note such as a memory, a row whose press opens a menu of acts, a connection such as an integration, and an automation or one of its runs.

import {
  Form,
  HStack,
  Image,
  LabeledContent,
  Menu,
  ProgressView,
  Spacer,
  Button as SwiftUIButton,
  SwipeActions,
  Toggle,
  VStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityElement,
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  alignmentGuide,
  aspectRatio,
  background,
  buttonStyle,
  disabled,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listRowSeparator,
  listSectionSpacing,
  menuIndicator,
  menuStyle,
  padding,
  resizable,
  scrollContentBackground,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import {
  AUTOMATION_RUN_STANDING,
  type AutomationRunStanding,
} from "@repo/features/automation-list-model";
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ReactElement, ReactNode } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { addressWords } from "./address-words-model.js";
import { BUTTON_LOOK, BUTTON_SIZE, Button } from "./button.js";
import { TRY_AGAIN_WORDS } from "./empty-state.js";
import { font } from "./font.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent, GlyphImage, LookIcon } from "./glyph-label.js";
import type { IntegrationMarkAsset } from "./integration-marks.js";
import {
  actionButton,
  LongPressMenu,
  ROW_ACTION_TONE,
  type RowAction,
  useKeptInsetSelection,
} from "./list-row.js";
import {
  Avatar,
  FailedMark,
  HarnessMark,
  MANAGER_FACE_SEAT,
  ManagerFace,
  RepositoryPicture,
  WorkingMark,
} from "./marks.js";
import { useServiceReached } from "./offline-read-model.js";
import { PickedCheck } from "./picked-check.js";
import { ProblemLine } from "./problem-line.js";
import { FOOTER_TONE, ListSection } from "./row-list.js";
import { CHOICE_MARK, type ChoiceMark, markLook } from "./row-menu-model.js";
import { Text } from "./text.js";
import { type BrandColors, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, LEAD_COLUMN, MARK_SIZE, PRESS_SIZE, SPACE } from "./tokens/space.js";
import { SYSTEM_COLOR, useSystemColors } from "./tokens/swipe-colors.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { type SwitcherWorkspace, WorkspaceTile } from "./workspace-tile.js";

/** How far apart a form's sections stand, and how far its first stands under the bar. */
export const FORM_SPACING = {
  /** The system's grouped spacing, as a page of Settings stands. */
  REGULAR: "regular",
  /** Close under the bar and between sections, as a short sheet of a few rows stands, Reminders' Details and Mail's options among them. */
  COMPACT: "compact",
} as const;

export type FormSpacing = (typeof FORM_SPACING)[keyof typeof FORM_SPACING];

/** An account's face in its row, larger than a list's. */
const ACCOUNT_FACE_SIZE = 36;

/** A face or tile a picking or member row leads with, in points, before Dynamic Type scales it: smaller than the account's, since the row is a plain one. */
const ROW_FACE_SIZE = ACCOUNT_FACE_SIZE - 8;

/** An account's face heading its own page, as large as Apple Account's photo stands over its name. */
const ACCOUNT_HEAD_FACE_SIZE = 72;

/** Where a row goes on a press, such as a `PushRow` or a pull request's check, and the mark at its end that says so, where iOS's own Settings marks them. */
export const PUSH_ROW_GOES = {
  /** A page of Settings, pushed over this one: iOS's own chevron, as every row that goes on draws it. */
  PAGE: GLYPH.DISCLOSURE,
  /** Out of the app, to Safari or iOS's own Settings: iOS's own small arrow out, as its Settings marks a link. */
  OUT: GLYPH.GOES_OUT,
} as const satisfies Record<string, Glyph>;

export type PushRowGoes = (typeof PUSH_ROW_GOES)[keyof typeof PUSH_ROW_GOES];

/** What VoiceOver hears a row's ⋯ as. */
const ROW_MORE_LABEL = "More";

/**
 * How far the ⋯'s 44 pt target reaches past the glyph into the row's own
 * room above, below and after it, in points: about half of what 44 pt
 * stands past the glyph's line, so the target is Apple's minimum while
 * the row stands no taller and the glyph keeps its place at the row's end.
 */
const ROW_MORE_REACH = 12;

/** The size of the glyph leading a `MenuRow`, as a list's leading mark stands. */
const GLYPH_SIZE = 15;

/**
 * A row's value at its end, and the mark that says where a press goes, in
 * the label hierarchy iOS's own Settings draws them in: a value in the
 * secondary ink and the chevron in the tertiary, each of the words' own ink,
 * so they stand lighter than the row's name rather than nearly as dark.
 */
const VALUE_INK = { type: "hierarchical", style: "secondary" } as const;
const GOES_INK = { type: "hierarchical", style: "tertiary" } as const;

/**
 * The mark at a row's end that says where a press goes, in the tertiary
 * ink, semibold at the row's small line, as iOS draws its chevron, so it
 * grows with the reader's text size.
 */
export function GoesMark({ goes }: { readonly goes: PushRowGoes }) {
  return (
    <Image
      {...glyphImage(goes)}
      modifiers={[
        font({ textStyle: TYPE_ROLE.ROW_LINE, weight: "semibold" }),
        foregroundStyle(GOES_INK),
      ]}
    />
  );
}

/**
 * The ⋯ at the end of a row whose acts would otherwise hide behind a long
 * press and a swipe, such as a connection with nothing to press at its end:
 * the system's menu of them under the glyph alone, in the secondary ink, so
 * the row says it holds acts, as the panel's ⋯ does. Note that the glyph's
 * label takes a 44 pt frame and its shape, since only a label's shape
 * answers a press and the glyph alone stood about 20 pt; the menu then
 * gives back that reach (`ROW_MORE_REACH`), so the target stretches into
 * the row's own room rather than growing it.
 */
function RowMoreMenu({ acts }: { readonly acts: readonly MenuRowAct[] }) {
  return (
    <Menu
      label={
        <Image
          {...glyphImage(GLYPH.MORE)}
          modifiers={[
            foregroundStyle(VALUE_INK),
            frame({ width: PRESS_SIZE, height: PRESS_SIZE }),
            SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ]}
        />
      }
      modifiers={[
        menuStyle("button"),
        buttonStyle("plain"),
        menuIndicator("hidden"),
        padding({ vertical: -ROW_MORE_REACH, trailing: -ROW_MORE_REACH }),
        accessibilityLabel(ROW_MORE_LABEL),
      ]}
    >
      <RowActs acts={acts} />
    </Menu>
  );
}

/** The row's other words, joined as VoiceOver reads a value after its label; none where there are none. */
function spokenValue(...parts: readonly (string | undefined)[]) {
  const said = parts.filter((part) => part !== undefined && part.length > 0).join(", ");

  return said.length === 0 ? [] : [accessibilityValue(said)];
}

/**
 * A row's words and what stands at its end, such as a value, a role or an
 * act: beside each other at the reader's usual sizes, and the end under the
 * words at an accessibility size, as iOS Settings stacks a value under its
 * label, so neither is squeezed into a word a line. A spacer follows either
 * way, so a chevron after it keeps the row's end.
 */
function WordsAndEnd({ words, end }: { readonly words: ReactNode; readonly end: ReactNode }) {
  const stacked = useAccessibilitySize();

  if (!stacked || end === null) {
    return (
      <>
        {words}
        <Spacer />
        {end}
      </>
    );
  }

  return (
    <>
      <VStack alignment="leading" spacing={SPACE.TIGHT}>
        {words}
        {end}
      </VStack>
      <Spacer />
    </>
  );
}

/**
 * A row's content made one press, as a Form's navigation row is: the whole
 * row takes the press and flashes the system's gray while it is held, as
 * Settings' rows do, its words keep their own ink rather than the tint a
 * button lends, and VoiceOver hears it by its name, then its other words as
 * its value, so a flow still finds it by the name alone. Note that it is the
 * system's default button rather than a plain one, since a plain button in a
 * Form turns off the row's highlight; each row's stack still carries the
 * rectangle as its content shape, so the blank run between its words and its
 * chevron takes the press too.
 */
function PressedRow({
  label,
  value,
  onPress,
  children,
  testId,
  clear = false,
  selected = false,
  disabled: off = false,
}: {
  readonly label: string;
  /** The row's other words, read after its name. */
  readonly value?: readonly (string | undefined)[] | undefined;
  readonly onPress: () => void;
  readonly children: ReactElement;
  readonly testId?: string | undefined;
  /** Whether it stands clear on a plain list's ground rather than raised on a form's card. */
  readonly clear?: boolean | undefined;
  /** Whether its list stands it selected, as the page open beside the list, which VoiceOver hears. */
  readonly selected?: boolean | undefined;
  /** Whether it stands dimmed and takes no press. */
  readonly disabled?: boolean | undefined;
}) {
  const colors = useColors();

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        accessibilityLabel(label),
        ...spokenValue(...(value ?? [])),
        ...(selected ? [accessibilityAddTraits(["isSelected"])] : []),
        listRowBackground(clear ? "clear" : colors.RAISED),
        disabled(off),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      {children}
    </SwiftUIButton>
  );
}

/**
 * The form a settings screen is: its sections (`ListSection`) of the rows
 * below, under their small muted headers, every row's words in the row
 * title's style, as iOS's Settings reads. Note that it stands on the sidebar's ground with each row
 * on the surface, as the panel's settings cards stand on its page, rather
 * than on the system's grouped grays. A drag on it lowers the keyboard at
 * once, as a composing sheet's words otherwise keep it standing over the
 * rows below them, with no key of the keyboard's own that lowers it. A
 * clear form paints no ground between its cards, so they stand on a
 * half-height sheet's own glass.
 */
export function SettingsForm({
  clear = false,
  spacing = FORM_SPACING.REGULAR,
  children,
}: {
  /** Whether the form stands on what is under it, such as a half-height sheet's glass, rather than on its own ground. */
  readonly clear?: boolean | undefined;
  /** How far apart its sections stand; a short sheet's stand close, so its first section doesn't sit under an empty band. */
  readonly spacing?: FormSpacing;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <Form
      modifiers={[
        ...(spacing === FORM_SPACING.COMPACT ? [listSectionSpacing("compact")] : []),
        scrollContentBackground("hidden"),
        scrollDismissesKeyboard("immediately"),
        ...(clear ? [] : [background(colors.GROUPED)]),
        tint(colors.TEXT),
        font({ textStyle: TYPE_ROLE.ROW_TITLE }),
      ]}
    >
      {children}
    </Form>
  );
}

type HeadRowProps = {
  /** What leads the row: a person's face or a workspace's tile, at the head's size. */
  readonly face: ReactNode;
  readonly name: string;
  /** The line under the name, such as an account's address or a workspace's role, as it is heard. */
  readonly line: string;
  /** That line as it is drawn, where it differs from how it is heard, such as an address that must never hyphenate (`addressWords`). */
  readonly shownLine?: string | undefined;
  /** A quiet line under that, such as how the account signed in. */
  readonly detail?: string | undefined;
  /** Where a press goes; a row with none takes no press. */
  readonly onPress?: (() => void) | undefined;
  /** The name a flow finds a pressed row by, where its words are not its own, such as a workspace named for its owner. */
  readonly testId?: string | undefined;
};

/** A page's head: its face, its name, its lines, and the chevron where a press goes on, as the account heads iOS's own Settings. */
function HeadRow({ face, name, line, shownLine, detail, onPress, testId }: HeadRowProps) {
  const colors = useColors();

  const drawn = (
    <HStack
      spacing={SPACE.ROW + 2}
      modifiers={[
        listRowBackground(colors.RAISED),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      {face}
      <VStack alignment="leading" spacing={2}>
        {/* Note that the separator starts at the words, not the face, as every row of the form starts it. */}
        <Text
          modifiers={[
            font({ textStyle: TYPE_ROLE.ROW_TITLE, weight: "semibold" }),
            foregroundStyle(colors.TEXT),
            alignmentGuide("listRowSeparatorLeading", 0),
          ]}
        >
          {name}
        </Text>
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {shownLine ?? line}
        </Text>
        {detail === undefined ? null : (
          <Text
            modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}
          >
            {detail}
          </Text>
        )}
      </VStack>
      {onPress === undefined ? null : (
        <>
          <Spacer />
          <GoesMark goes={PUSH_ROW_GOES.PAGE} />
        </>
      )}
    </HStack>
  );

  return onPress === undefined ? (
    drawn
  ) : (
    <PressedRow label={name} value={[line, detail]} onPress={onPress} testId={testId}>
      {drawn}
    </PressedRow>
  );
}

type AccountRowProps = {
  readonly name: string;
  readonly email: string;
  /** The account's sign-in picture, drawn in place of its letters where it has one. */
  readonly picture?: string | undefined;
  /** A quiet line under the address, such as how the account signed in. */
  readonly detail?: string | undefined;
  /** Where a press goes, such as the Account page from Settings' head; a row with none takes no press. */
  readonly onPress?: (() => void) | undefined;
};

/**
 * Who is signed in: their photo or monogram, their name, their address, and
 * how they signed in. Pressed, it goes to its page, the chevron at its end,
 * as the account heads iOS's own Settings.
 */
export function AccountRow({ name, email, picture, detail, onPress }: AccountRowProps) {
  const faceSize = useScaledSize(ACCOUNT_FACE_SIZE);

  return (
    <HeadRow
      face={<Avatar name={name} picture={picture} size={faceSize} />}
      name={name}
      line={email}
      shownLine={addressWords(email)}
      detail={detail}
      onPress={onPress}
    />
  );
}

/**
 * Who is signed in, heading their own Account page as Apple Account's page
 * heads: their photo or monogram large and centered on the form's ground
 * rather than in a row's card, their name under it, then their address and
 * how they signed in in the muted ink. It takes no press, and VoiceOver
 * hears it as one element, their name then the rest.
 */
export function AccountHead({ name, email, picture, detail }: Omit<AccountRowProps, "onPress">) {
  const colors = useColors();

  return (
    <VStack
      spacing={SPACE.TIGHT}
      modifiers={[
        frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "center" }),
        listRowBackground(colors.GROUPED),
        accessibilityElement("ignore"),
        accessibilityLabel(name),
        ...spokenValue(email, detail),
      ]}
    >
      <Avatar name={name} picture={picture} size={ACCOUNT_HEAD_FACE_SIZE} />
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.PAGE_HEADING, weight: "semibold" }),
          foregroundStyle(colors.TEXT),
        ]}
      >
        {name}
      </Text>
      <Text
        modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
      >
        {addressWords(email)}
      </Text>
      {detail === undefined ? null : (
        <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(colors.TEXT_MUTED)]}>
          {detail}
        </Text>
      )}
    </VStack>
  );
}

/**
 * A workspace heading its own page: its tile, as the switcher draws it (its
 * photo, its owner's picture, or its letter on its hue, on a softened square,
 * since a square says a team as a circle says a person), its name, and a
 * line under it, such as what the reader is in it. Pressed, it goes to the
 * workspace's page, the chevron at its end, as it heads Settings' Workspace
 * group.
 */
export function WorkspaceRow({
  workspace,
  line,
  onPress,
  testId,
}: {
  readonly workspace: SwitcherWorkspace;
  /** The line under its name: the reader's role in it, in the panel's words, or who invited them into it. */
  readonly line: string;
  /** Where a press goes, such as the Workspace page from Settings' main list; a row with none takes no press. */
  readonly onPress?: (() => void) | undefined;
  readonly testId?: string | undefined;
}) {
  const faceSize = useScaledSize(ACCOUNT_FACE_SIZE);

  return (
    <HeadRow
      face={<WorkspaceTile workspace={workspace} size={faceSize} />}
      name={workspace.name}
      line={line}
      onPress={onPress}
      testId={testId}
    />
  );
}

type PushRowProps = {
  readonly label: string;
  /** The glyph before the words, in the muted ink. */
  readonly symbol?: Glyph | undefined;
  /** Where the row stands, at its end before the mark, such as a page's current choice. */
  readonly detail?: string | undefined;
  readonly goes: PushRowGoes;
  readonly onPress: () => void;
  /** The name a flow finds the row by, where its words are not its own, such as a workspace named for its owner. */
  readonly testId?: string | undefined;
};

/**
 * A row a press takes somewhere: a page of Settings, with the chevron at its
 * end, or out of the app, with the arrow out, its words in the ink and what
 * stands at its end in the muted ink.
 */
export function PushRow({ label, symbol, detail, goes, onPress, testId }: PushRowProps) {
  const colors = useColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);

  return (
    <PressedRow label={label} value={[detail]} onPress={onPress} testId={testId}>
      <HStack
        spacing={SPACE.ROW}
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        {symbol === undefined ? null : (
          <Image {...glyphImage(symbol)} size={leadSize} color={colors.TEXT_MUTED} />
        )}
        <WordsAndEnd
          words={<Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>}
          end={
            detail === undefined ? null : (
              <Text modifiers={[foregroundStyle(VALUE_INK)]}>{detail}</Text>
            )
          }
        />
        <GoesMark goes={goes} />
      </HStack>
    </PressedRow>
  );
}

/** The side of the picture at a `PictureRow`'s end, as a row's lead mark stands, before Dynamic Type scales it. */
const ROW_PICTURE_SIDE = 28;

/**
 * A row a press opens a picker from, as the panel's well opens its icon
 * picker: its words, then at its end what stands picked as its picture,
 * such as a Manager's face, or `detail`'s muted words
 * while nothing does, and the chevron. It is heard as its words, then what
 * stands.
 */
export function PictureRow({
  label,
  picture,
  heard,
  detail,
  onPress,
  testId,
  disabled: off = false,
}: {
  readonly label: string;
  /** Whether it stands dimmed and takes no press. */
  readonly disabled?: boolean | undefined;
  /** The picture of what stands picked, drawn at the side it is handed; none while nothing does. */
  readonly picture?: ((side: number) => ReactElement) | undefined;
  /** What stands picked, in words, such as "Blue planet". */
  readonly heard?: string | undefined;
  /** What the row says at its end while nothing stands picked. */
  readonly detail?: string | undefined;
  readonly onPress: () => void;
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const side = useScaledSize(ROW_PICTURE_SIDE);

  return (
    <PressedRow
      label={label}
      value={[heard ?? detail]}
      onPress={onPress}
      testId={testId}
      disabled={off}
    >
      <HStack
        spacing={SPACE.ROW}
        modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
      >
        <WordsAndEnd
          words={<Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>}
          end={
            picture === undefined ? (
              detail === undefined ? null : (
                <Text modifiers={[foregroundStyle(VALUE_INK)]}>{detail}</Text>
              )
            ) : (
              picture(side)
            )
          }
        />
        <GoesMark goes={PUSH_ROW_GOES.PAGE} />
      </HStack>
    </PressedRow>
  );
}

type ToggleRowProps = {
  readonly label: string;
  /** A quiet line under the label, saying what the switch does. */
  readonly detail?: string | undefined;
  readonly on: boolean;
  /** Whether it cannot be turned now, such as while the setting is unread. */
  readonly disabled?: boolean | undefined;
  readonly onChange: (on: boolean) => void;
  /** The name a flow finds the switch by. */
  readonly testId?: string | undefined;
  /** A press of words under the detail, such as an experiment's Send feedback, as the panel's row ends its detail with one. */
  readonly link?: ToggleRowLink | undefined;
};

/** A press of words a switch's row holds under what it does. */
interface ToggleRowLink {
  readonly label: string;
  readonly onPress: () => void;
}

/**
 * A setting turned on or off, as the system's switch, in the brand's copper,
 * with what it does under its name, and a press of words under the switch's
 * line where handed one. Note that the press stands beside the switch in the
 * row rather than inside its label, so a switch that cannot be turned, such
 * as a member's workspace experiment, leaves the press taking taps, and that
 * it is a plain button, so it takes only the taps on its own words.
 */
export function ToggleRow({
  label,
  detail,
  on,
  disabled: off = false,
  onChange,
  testId,
  link,
}: ToggleRowProps) {
  const colors = useColors();
  const ground = listRowBackground(colors.RAISED);

  const toggle = (
    <Toggle
      isOn={on}
      onIsOnChange={onChange}
      modifiers={[
        tint(colors.ACCENT),
        disabled(off),
        ...(link === undefined ? [ground] : []),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>
      {detail === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {detail}
        </Text>
      )}
    </Toggle>
  );

  if (link === undefined) return toggle;

  return (
    <VStack alignment="leading" spacing={SPACE.ROW} modifiers={[ground]}>
      {toggle}
      <SwiftUIButton onPress={link.onPress} modifiers={[buttonStyle("plain")]}>
        <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT)]}>
          {link.label}
        </Text>
      </SwiftUIButton>
    </VStack>
  );
}

/** How a row still waiting stands: the bare spinner alone, as a group's rows while they are read, or beside words the person must read, as a sign-in that waits on them, or alone at a plain list's end while its next page is read, as Mail stands one under its oldest message. */
export const LOADING_ROW_LOOK = {
  BARE: "bare",
  SAID: "said",
  LIST_END: "list-end",
} as const;

type LoadingRowLook = (typeof LOADING_ROW_LOOK)[keyof typeof LOADING_ROW_LOOK];

/**
 * A group's rows while they are read: the system's small spinner centered
 * in the row, as Settings stands one in a group still filling, so a header
 * never stands over nothing, with no words beside it (the developer, Nov 18,
 * 2026); VoiceOver hears `words`. Where they tell the person what happens,
 * such as a sign-in waiting on them, they stand beside it in the muted ink
 * (`LOADING_ROW_LOOK.SAID`).
 */
export function LoadingRow({
  words,
  look = LOADING_ROW_LOOK.BARE,
}: {
  readonly words: string;
  readonly look?: LoadingRowLook | undefined;
}) {
  const colors = useColors();

  // Note that a plain list's end stands on the list's own ground with no hairline under it, since its rows stand plain rather than in a form's raised group.
  if (look === LOADING_ROW_LOOK.LIST_END) {
    return (
      <ProgressView
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          tint(colors.TEXT_MUTED),
          accessibilityLabel(words),
          listRowBackground("clear"),
          listRowSeparator("hidden"),
        ]}
      />
    );
  }

  if (look === LOADING_ROW_LOOK.BARE) {
    return (
      <ProgressView
        modifiers={[
          frame({ maxWidth: Number.POSITIVE_INFINITY }),
          tint(colors.TEXT_MUTED),
          accessibilityLabel(words),
          listRowBackground(colors.RAISED),
        ]}
      />
    );
  }

  return (
    <HStack spacing={SPACE.ROW} modifiers={[listRowBackground(colors.RAISED)]}>
      <ProgressView modifiers={[tint(colors.TEXT_MUTED)]} />
      <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{words}</Text>
    </HStack>
  );
}

/** A setting's name and where it stands, as the system lays a value out beside its label. */
export function ValueRow({ label, value }: { readonly label: string; readonly value: string }) {
  const colors = useColors();

  return (
    <LabeledContent label={label} modifiers={[listRowBackground(colors.RAISED)]}>
      <Text modifiers={[foregroundStyle(VALUE_INK)]}>{value}</Text>
    </LabeledContent>
  );
}

/**
 * A code to hold against another screen, such as the one a machine shows
 * while it pairs: in the monospaced face at a heading's size, VoiceOver
 * hearing it letter by letter so each can be checked.
 */
export function CodeRow({ code, testId }: { readonly code: string; readonly testId?: string }) {
  const colors = useColors();
  const spelled = [...code].filter((letter) => letter !== "-").join(" ");

  return (
    <Text
      modifiers={[
        font({ textStyle: TYPE_ROLE.PAGE_HEADING, design: "monospaced", weight: "semibold" }),
        foregroundStyle(colors.TEXT),
        listRowBackground(colors.RAISED),
        accessibilityLabel(spelled),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      {code}
    </Text>
  );
}

/**
 * A script as it is saved, read and never edited here, such as a
 * workspace's install script: its name, the script whole under it in the
 * monospaced face, and a quiet line under that where one is given, such as
 * how it last ran. VoiceOver hears it as one element, its name then the
 * script and the line.
 */
export function ScriptRow({
  name,
  script,
  line,
}: {
  readonly name: string;
  readonly script: string;
  readonly line?: string | undefined;
}) {
  const colors = useColors();

  return (
    <VStack
      alignment="leading"
      spacing={SPACE.TIGHT}
      modifiers={[listRowBackground(colors.RAISED), accessibilityElement("combine")]}
    >
      <Text modifiers={[foregroundStyle(colors.TEXT)]}>{name}</Text>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE, design: "monospaced" }),
          foregroundStyle(colors.TEXT_BODY),
        ]}
      >
        {script}
      </Text>
      {line === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {line}
        </Text>
      )}
    </VStack>
  );
}

type ActionRowProps = {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  /** Whether the act ends something, such as Sign out, which the system draws red. */
  readonly destructive?: boolean | undefined;
  /** Whether it takes no press, such as while another act on the page is out. */
  readonly disabled?: boolean | undefined;
  /** What the row is heard as, where its words alone would be heard as another row's, such as two rows that say the same words; its words where none is given. */
  readonly heard?: string | undefined;
  /** A line under its name in the muted ink, such as why it takes no press; none for none. */
  readonly detail?: string | undefined;
  /** Whether its words stand centered in the row with no glyph, as Sign Out closes Apple Account's page. */
  readonly centered?: boolean | undefined;
  readonly onPress: () => void;
};

/**
 * A row a person presses to act, in the ink with its glyph leading where it
 * has one, such as Invite's +, flashing the row's gray while held as
 * Settings' rows do, or the system's red where it ends something; dimmed
 * where it takes no press, with a line under its
 * name where one is given, such as why Unfollow is out for a task's
 * assignee.
 */
export function ActionRow({
  label,
  symbol,
  destructive = false,
  disabled: off = false,
  heard = label,
  detail,
  centered = false,
  onPress,
}: ActionRowProps) {
  const colors = useColors();
  const role = destructive ? "destructive" : "default";

  const modifiers = [
    listRowBackground(colors.RAISED),
    disabled(off),
    accessibilityLabel(heard),
    ...(detail === undefined ? [] : [accessibilityValue(detail)]),
  ];

  if (centered) {
    return (
      <SwiftUIButton role={role} onPress={onPress} modifiers={modifiers}>
        <Text modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "center" })]}>
          {label}
        </Text>
      </SwiftUIButton>
    );
  }

  if (symbol === undefined && detail === undefined) {
    return <SwiftUIButton label={label} role={role} onPress={onPress} modifiers={modifiers} />;
  }

  // Note that the glyph and the words stand in a stack of our own rather than SwiftUI's `Label`, because a form's button draws a `Label` as one run of text, so its words, wrapped at a large text size, ran on under the glyph.
  return (
    <SwiftUIButton role={role} onPress={onPress} modifiers={modifiers}>
      <HStack spacing={SPACE.ROW} alignment="firstTextBaseline">
        {symbol === undefined ? null : <GlyphImage glyph={symbol} />}
        <VStack alignment="leading" spacing={1}>
          {/* Note that the separator starts at the words, not the glyph, as a `Label`'s does. */}
          <Text modifiers={[alignmentGuide("listRowSeparatorLeading", 0)]}>{label}</Text>
          {detail === undefined ? null : (
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
              ]}
            >
              {detail}
            </Text>
          )}
        </VStack>
      </HStack>
    </SwiftUIButton>
  );
}

/**
 * A form's section whose read failed, with nothing else to show: its
 * title, why under it, and Try again, as Settings says a list it could not
 * load. While the phone does not reach the service (`ServiceReached`), it
 * says only that the section is there once back online and offers no Try
 * again, since the app's one offline notice already said why and the read
 * starts again by itself (`FOOTER_TONE.READ_FAILED`).
 */
export function ReadFailedSection({
  title,
  words,
  onRetry,
}: {
  readonly title: string;
  /** Why it could not be read, such as "The connected apps could not be read." */
  readonly words: string;
  readonly onRetry: () => void;
}) {
  const reached = useServiceReached();

  return (
    <ListSection title={title} footer={words} footerTone={FOOTER_TONE.READ_FAILED}>
      {reached ? <ActionRow label={TRY_AGAIN_WORDS} onPress={onRetry} /> : null}
    </ListSection>
  );
}

/** One of the few things a `PickRows` picks among, with what it does under its name where it says. */
export type PickOption = {
  readonly id: string;
  readonly label: string;
  /** What picking it does, in the muted ink under its name, such as a permission mode's; none for none. */
  readonly hint?: string | undefined;
  /** The panel's glyph the option leads with, in a menu or a row of `PickRows`, such as a permission mode's; none for none. */
  readonly symbol?: Glyph | undefined;
  /** A mark of its own leading a row of `PickRows` in the glyph's place, such as a model's harness mark; none for none. */
  readonly mark?: ReactNode | undefined;
  /** The entity's own mark leading it in a `MenuPickRow`'s menu in the glyph's place, as its rows draw it, such as a model's harness; none for none. */
  readonly lead?: ChoiceMark | undefined;
};

type PickRowsProps = {
  readonly options: readonly PickOption[];
  /** The one option picked, or, for a choice that takes any that apply, each one picked. */
  readonly picked: string | readonly string[] | undefined;
  /** Called with the option pressed; a choice that takes several hands its holder the press, which adds or takes back the pick. */
  readonly onPick: (id: string) => void;
};

/** An entity's mark leading a row of `PickRows`, as its rows elsewhere draw it, at a glyph's size scaled with the reader's text: a repository's owner's picture, a model's harness mark, or the mark a menu draws for any other. */
function LeadMark({ lead }: { readonly lead: ChoiceMark }) {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);

  switch (lead.kind) {
    case CHOICE_MARK.REPOSITORY:
      return <RepositoryPicture repository={lead.repository} size={size} />;
    case CHOICE_MARK.HARNESS:
      return <HarnessMark provider={lead.provider} size={size} />;
    default:
      return <LookIcon look={markLook(lead)} toneInk={(tone) => toneColor(colors, tone)} />;
  }
}

/**
 * A choice among a few, each a row of its own with what it does under its
 * name where it says, and the picked one checked in copper, as iOS's own
 * Settings checks a choice: Notify me, and a running agent's permission
 * modes, as the panel's menu offers them with their hints. Note that the rows are
 * drawn here rather than by SwiftUI's inline picker, because its check takes
 * the form's tint, which stands in the ink, and neither a tint on the picker
 * nor one on a group around it reached the check. VoiceOver hears each row
 * as a button by its words, the picked one selected, under the section's
 * title. Handed several picks, such as setup's survey questions, which take
 * any answers that apply, it checks each, as Settings checks a list's
 * several choices.
 */
export function PickRows({ options, picked, onPick }: PickRowsProps) {
  const colors = useColors();
  const pickedIds: readonly (string | undefined)[] = [picked].flat();

  // Note that the rows stand in a fragment, each its own row of the form, because a group around them made one element of them all, which neither VoiceOver nor a flow could pick from.
  return (
    <>
      {options.map((option) => (
        <SwiftUIButton
          key={option.id}
          onPress={() => onPick(option.id)}
          modifiers={[
            accessibilityLabel(option.label),
            ...(option.hint === undefined ? [] : [accessibilityValue(option.hint)]),
            ...(pickedIds.includes(option.id) ? [accessibilityAddTraits(["isSelected"])] : []),
            listRowBackground(colors.RAISED),
          ]}
        >
          <HStack
            spacing={SPACE.ROW}
            modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
          >
            {option.mark ??
              (option.lead === undefined ? null : <LeadMark lead={option.lead} />) ??
              (option.symbol === undefined ? null : (
                <Image {...glyphImage(option.symbol)} color={colors.TEXT_MUTED} />
              ))}
            <VStack alignment="leading" spacing={2}>
              <Text modifiers={[foregroundStyle(colors.TEXT)]}>{option.label}</Text>
              {option.hint === undefined ? null : (
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {option.hint}
                </Text>
              )}
            </VStack>
            <Spacer />
            {pickedIds.includes(option.id) ? <PickedCheck /> : null}
          </HStack>
        </SwiftUIButton>
      ))}
    </>
  );
}

/** A workspace a `WorkspacePickRows` picks among: how its tile draws it, the line under its name, and whether it may be picked. */
export type WorkspacePickOption = {
  readonly workspace: SwitcherWorkspace;
  /** Who shares it, or why it cannot be picked. */
  readonly line: string | undefined;
  readonly disabled: boolean;
};

type WorkspacePickRowsProps = {
  readonly options: readonly WorkspacePickOption[];
  readonly picked: string | undefined;
  readonly onPick: (id: string) => void;
};

/**
 * A choice among workspaces, as `PickRows` draws a choice: each a row with
 * its tile, its name, and its line under it, the picked one checked in
 * copper; one that may not be picked stands dimmed, its line saying why, as
 * the panel's Move to workspace lists one whose GitHub cannot reach the
 * task's repository.
 */
export function WorkspacePickRows({ options, picked, onPick }: WorkspacePickRowsProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);

  return (
    <>
      {options.map(({ workspace, line, disabled: off }) => (
        <SwiftUIButton
          key={workspace.id}
          onPress={() => onPick(workspace.id)}
          modifiers={[
            accessibilityLabel(workspace.name),
            ...(line === undefined ? [] : [accessibilityValue(line)]),
            ...(workspace.id === picked ? [accessibilityAddTraits(["isSelected"])] : []),
            disabled(off),
            listRowBackground(colors.RAISED),
          ]}
        >
          <HStack
            spacing={SPACE.ROW}
            modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
          >
            <WorkspaceTile workspace={workspace} size={faceSize} />
            <VStack alignment="leading" spacing={1}>
              <Text modifiers={[foregroundStyle(off ? colors.TEXT_MUTED : colors.TEXT)]}>
                {workspace.name}
              </Text>
              {line === undefined ? null : (
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {line}
                </Text>
              )}
            </VStack>
            <Spacer />
            {workspace.id === picked ? <PickedCheck /> : null}
          </HStack>
        </SwiftUIButton>
      ))}
    </>
  );
}

/** A person a `PersonPickRows` picks among: who they are, the line under their name, and whether they may be picked. */
export type PersonPickOption = {
  /** Their account's id, which a pick is told. */
  readonly id: string;
  readonly name: string;
  readonly picture?: string | undefined;
  /** Their address, or why they cannot be picked, such as Following. */
  readonly line: string | undefined;
  readonly disabled: boolean;
};

type PersonPickRowsProps = {
  readonly options: readonly PersonPickOption[];
  readonly onPick: (id: string) => void;
};

/**
 * A choice among people, each a row with their photo or letters, their name,
 * and their line under it, a press picking them at once, as a contact
 * picker does; one that may not be picked stands dimmed, its line saying
 * why, such as a member who already follows a task.
 */
export function PersonPickRows({ options, onPick }: PersonPickRowsProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);

  return (
    <>
      {options.map(({ id, name, picture, line, disabled: off }) => (
        <SwiftUIButton
          key={id}
          onPress={() => onPick(id)}
          modifiers={[
            accessibilityLabel(name),
            ...(line === undefined ? [] : [accessibilityValue(line)]),
            disabled(off),
            listRowBackground(colors.RAISED),
          ]}
        >
          <HStack
            spacing={SPACE.ROW}
            modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
          >
            <Avatar name={name} id={id} picture={picture} size={faceSize} />
            <VStack alignment="leading" spacing={1}>
              <Text modifiers={[foregroundStyle(off ? colors.TEXT_MUTED : colors.TEXT)]}>
                {name}
              </Text>
              {line === undefined ? null : (
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {addressWords(line)}
                </Text>
              )}
            </VStack>
            <Spacer />
          </HStack>
        </SwiftUIButton>
      ))}
    </>
  );
}

/** One thing a row's menu does, such as a member's Remove from workspace or a port's Share. */
export interface MenuRowAct {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  /** Whether it takes something away, such as Remove from workspace, which the system draws red. */
  readonly destructive?: boolean | undefined;
  readonly onPress: () => void;
}

/** One thing a connection's menu does, such as an integration's Disconnect. */
export type MemberRowAct = MenuRowAct;

/** Where a member's row stands: on a settings form's card, clear in a plain list, such as an iPhone's Search's People, or clear in a list whose pick opens beside it, as an iPad's Search opens a person in its detail, with no chevron, since nothing is pushed over the list. */
export const MEMBER_ROW_LOOK = {
  FORM: "form",
  LIST: "list",
  BESIDE: "beside",
} as const;

export type MemberRowLook = (typeof MEMBER_ROW_LOOK)[keyof typeof MEMBER_ROW_LOOK];

type MemberRowProps = {
  readonly look?: MemberRowLook | undefined;
  /** The row's id in its list, by which it stands selected while its page is open beside the list (`RowList`'s `selected`); none where it never does. */
  readonly id?: string | undefined;
  readonly name: string;
  /** The line under their name: their address, or You on the reader's own row. */
  readonly line: string;
  readonly picture?: string | undefined;
  /** Their role, in the words the panel says it: Owner, Admin, Member; none where the list says none, as ⌘K's People says none. */
  readonly role?: string | undefined;
  /** Opens the member's own page, where what the reader may do to them stands. */
  readonly onOpen: () => void;
};

/**
 * A member of a workspace, as iOS Settings lists a family member: their
 * photo or letters, their name over a line in the muted ink, their role at
 * the end as the row's value where it says one, and the chevron but where
 * their page opens beside the list, the whole row one press that opens
 * their page, where what the reader may do to them stands as rows.
 */
export function MemberRow({
  look = MEMBER_ROW_LOOK.FORM,
  id,
  name,
  line,
  picture,
  role,
  onOpen,
}: MemberRowProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);
  const selection = useKeptInsetSelection(id);

  return (
    <PressedRow
      label={name}
      value={[line, role]}
      onPress={onOpen}
      clear={look !== MEMBER_ROW_LOOK.FORM}
      selected={selection.selected}
    >
      <HStack
        spacing={SPACE.ROW}
        modifiers={[
          SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
          ...selection.fill,
        ]}
      >
        <Avatar name={name} picture={picture} size={faceSize} />
        <WordsAndEnd
          words={
            <VStack alignment="leading" spacing={1}>
              {/* Note that the separator starts at the words, not the face, as every row of the form starts it. */}
              <Text
                modifiers={[
                  foregroundStyle(colors.TEXT),
                  alignmentGuide("listRowSeparatorLeading", 0),
                ]}
              >
                {name}
              </Text>
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {addressWords(line)}
              </Text>
            </VStack>
          }
          end={
            role === undefined ? null : <Text modifiers={[foregroundStyle(VALUE_INK)]}>{role}</Text>
          }
        />
        {look === MEMBER_ROW_LOOK.BESIDE ? null : <GoesMark goes={PUSH_ROW_GOES.PAGE} />}
      </HStack>
    </PressedRow>
  );
}

type FollowerRowProps = {
  /** Their name, or You for the reader. */
  readonly name: string;
  /** Their member id, which their letters' hue is read off. */
  readonly id: string;
  readonly picture?: string | undefined;
  /** The muted word after their name, such as Assignee; none for none. */
  readonly role?: string | undefined;
  /** Whether the task's agents may use their machines, which a laptop at the row's end says. */
  readonly machines: boolean;
  /** What VoiceOver hears after their name and role: what agents may do on their machines. */
  readonly heard: string;
};

/**
 * One person following a task: their face, their name with a muted role
 * after it, such as Assignee, and a laptop at the row's end where the task's
 * agents may use their machines, nothing where they may not. It takes no
 * press. VoiceOver hears it as one element, its name then its role and what
 * agents may do there, since the laptop alone says that on screen.
 */
export function FollowerRow({ name, id, picture, role, machines, heard }: FollowerRowProps) {
  const colors = useColors();
  const faceSize = useScaledSize(ROW_FACE_SIZE);

  return (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[
        listRowBackground(colors.RAISED),
        accessibilityElement("ignore"),
        accessibilityLabel(name),
        ...spokenValue(role, heard),
      ]}
    >
      <Avatar name={name} id={id} picture={picture} size={faceSize} />
      <Text modifiers={[foregroundStyle(colors.TEXT)]}>{name}</Text>
      {role === undefined ? null : (
        <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{role}</Text>
      )}
      <Spacer />
      {machines ? <Image {...glyphImage(GLYPH.MAC)} color={colors.TEXT_MUTED} /> : null}
    </HStack>
  );
}

/** A row menu's acts, each the system's button, red where it takes something away. */
function RowActs({ acts }: { readonly acts: readonly MenuRowAct[] }) {
  return acts.map((act) => (
    <SwiftUIButton
      key={act.label}
      {...actContent(act.label, act.symbol)}
      role={act.destructive === true ? "destructive" : "default"}
      onPress={act.onPress}
    />
  ));
}

type MenuRowProps = {
  readonly label: string;
  /** The glyph leading it, in the muted ink, where no `lead` stands in its place. */
  readonly symbol: Glyph;
  /** An entity's mark leading it in the glyph's place, as `PickRows` leads a row with one, such as a repository's owner's picture; none for the glyph. */
  readonly lead?: ChoiceMark | undefined;
  /** The line under its name in the muted ink, such as what serves a port; none for none. */
  readonly detail?: string | undefined;
  /** What stands at its end in the muted ink, such as Sharing; none for none. */
  readonly value?: string | undefined;
  /** What a press offers; a row with none takes no press. */
  readonly acts: readonly MenuRowAct[];
};

/**
 * A thing a sheet lists, such as one of an agent's ports or a Manager's
 * repositories: its glyph, or the entity's own mark where it has one, its
 * name with a line under it, and a value at its end, each but the name in
 * the muted ink. Where it offers anything, a press opens the system's menu
 * of what it offers, as a contact's row opens one; VoiceOver hears it by its name,
 * then its line and its value.
 */
export function MenuRow({ label, symbol, lead, detail, value, acts }: MenuRowProps) {
  const colors = useColors();
  const glyphSize = useScaledSize(GLYPH_SIZE);

  const face = (
    <HStack spacing={SPACE.ROW}>
      {lead === undefined ? (
        <Image {...glyphImage(symbol)} size={glyphSize} color={colors.TEXT_MUTED} />
      ) : (
        <LeadMark lead={lead} />
      )}
      <WordsAndEnd
        words={
          <VStack alignment="leading" spacing={1}>
            <Text modifiers={[foregroundStyle(colors.TEXT)]}>{label}</Text>
            {detail === undefined ? null : (
              <Text
                modifiers={[
                  font({ textStyle: TYPE_ROLE.ROW_LINE }),
                  foregroundStyle(colors.TEXT_MUTED),
                ]}
              >
                {detail}
              </Text>
            )}
          </VStack>
        }
        end={
          value === undefined ? null : <Text modifiers={[foregroundStyle(VALUE_INK)]}>{value}</Text>
        }
      />
    </HStack>
  );

  const heard = [accessibilityLabel(label), ...spokenValue(detail, value)];

  if (acts.length === 0) {
    return <VStack modifiers={[listRowBackground(colors.RAISED), ...heard]}>{face}</VStack>;
  }

  return (
    <Menu label={face} modifiers={[listRowBackground(colors.RAISED), ...heard]}>
      <RowActs acts={acts} />
    </Menu>
  );
}

/** The act that takes a note away, as the system draws one: its glyph, and its role, in red. */
const NOTE_REMOVE = { SYMBOL: GLYPH.DELETE, ROLE: "destructive" } as const;

/** The glyph of the act that opens a note's words to be changed, as Notes' Edit draws it. */
const NOTE_EDIT_SYMBOL = GLYPH.RENAME;

/** One act of a note's: its words and what a press does. */
type NoteAct = { readonly label: string; readonly onPress: () => void };

type NoteRowProps = {
  /** The glyph before the words, in the muted ink, such as a machine's kind. */
  readonly symbol?: Glyph | undefined;
  /** The harness a credential's row stands for, whose mark leads it in the glyph's place, as the panel leads a plan's and a key's rows with its provider's logo. */
  readonly harness?: ModelProvider | undefined;
  /** A provider's mark leading it in the glyph's place, such as GitHub's for what fires an automation; none for the glyph. */
  readonly mark?: IntegrationMarkAsset | undefined;
  /** The note's own words, such as a memory's, drawn whole however many lines they take. */
  readonly words: string;
  /** What it is, under its words in the body's ink, such as a skill's description. */
  readonly detail?: string | undefined;
  /** A quiet line under them, such as who kept it and when; none where there is nothing to say. */
  readonly line?: string | undefined;
  /** Where a press goes, such as a skill's file, the chevron at its end; a row with none takes no press. */
  readonly onPress?: (() => void) | undefined;
  /** The act that opens its words to be changed on a page of their own, such as Edit, on a press of the row where it goes nowhere else, with the chevron at its end, and first in the menu a long press opens; none where the reader may not. */
  readonly edit?: NoteAct | undefined;
  /** The act that takes it away, such as Delete, behind a swipe from the trailing edge and in the menu a long press opens; none where the reader may not. */
  readonly remove?: NoteAct | undefined;
};

/**
 * A note of Settings, such as a memory, a machine, or a skill: its glyph
 * where it has one, its words whole in the ink, what it is under them where
 * it says, and the chevron where a press opens it, then a
 * quiet line of whose they are. Where the reader may, a press that goes
 * nowhere else opens its words to be changed on a page of their own, the
 * chevron saying so, as a Settings row that goes on does, and
 * the act that takes it away stands behind a swipe from the trailing edge,
 * as Notes' rows carry Delete; a long press opens a menu of both, Edit
 * first. Note that a full swipe never runs Delete, since it asks first.
 * VoiceOver hears the row as one element, its words then its line, and
 * offers its acts among its actions.
 */
export function NoteRow({
  symbol,
  harness,
  mark,
  words,
  detail,
  line,
  onPress,
  edit,
  remove,
}: NoteRowProps) {
  const colors = useColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);

  const lines = (
    <VStack alignment="leading" spacing={SPACE.TIGHT}>
      <Text modifiers={[foregroundStyle(colors.TEXT)]}>{words}</Text>
      {detail === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_BODY)]}
        >
          {detail}
        </Text>
      )}
      {line === undefined ? null : (
        <Text
          modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}
        >
          {line}
        </Text>
      )}
    </VStack>
  );

  // Note that a row a press takes somewhere, or opens to be changed on a page of its own, is the system's button with the chevron at its end, flashing the row's gray while held, its words keeping their own ink, as `PressedRow` draws one.
  const pressed = onPress ?? edit?.onPress;

  const content = (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
    >
      {harness !== undefined ? (
        <HarnessMark provider={harness} size={leadSize} />
      ) : mark !== undefined ? (
        <ProviderLead mark={mark} size={leadSize} />
      ) : symbol === undefined ? null : (
        <Image {...glyphImage(symbol)} size={leadSize} color={colors.TEXT_MUTED} />
      )}
      {lines}
      <Spacer />
      {pressed === undefined ? null : <GoesMark goes={PUSH_ROW_GOES.PAGE} />}
    </HStack>
  );

  const drawn =
    pressed === undefined ? content : <SwiftUIButton onPress={pressed}>{content}</SwiftUIButton>;

  const placed = [
    listRowBackground(colors.RAISED),
    accessibilityElement("combine"),
    accessibilityLabel(words),
    accessibilityValue([detail, line].filter((part) => part !== undefined).join(", ")),
  ];

  if (edit === undefined && remove === undefined) {
    return <HStack modifiers={placed}>{drawn}</HStack>;
  }

  const menu = (
    <LongPressMenu
      groups={[
        [
          ...(edit === undefined
            ? []
            : [
                {
                  label: edit.label,
                  symbol: NOTE_EDIT_SYMBOL,
                  tone: ROW_ACTION_TONE.NEUTRAL,
                  onPress: edit.onPress,
                },
              ]),
          ...(remove === undefined
            ? []
            : [
                {
                  label: remove.label,
                  symbol: NOTE_REMOVE.SYMBOL,
                  tone: ROW_ACTION_TONE.DESTRUCTIVE,
                  onPress: remove.onPress,
                },
              ]),
        ],
      ]}
    >
      {drawn}
    </LongPressMenu>
  );

  if (remove === undefined) return <HStack modifiers={placed}>{menu}</HStack>;

  return (
    <SwipeActions modifiers={placed}>
      {menu}
      <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
        <SwipeRemove
          label={remove.label}
          symbol={NOTE_REMOVE.SYMBOL}
          onPress={remove.onPress}
          colors={colors}
        />
      </SwipeActions.Actions>
    </SwipeActions>
  );
}

/**
 * A row's swiped act that takes something away, filled with the danger fill
 * that holds 4.5:1 under white. Note that it takes no destructive role,
 * because SwiftUI takes a row out of its list the moment a destructive swipe
 * is pressed, before an act that asks first, such as Disconnect, hears its
 * answer, so a Cancel left the row gone; the long press menu keeps the role.
 */
function SwipeRemove({
  label,
  symbol,
  onPress,
  colors,
}: {
  readonly label: string;
  readonly symbol?: Glyph | undefined;
  readonly onPress: () => void;
  readonly colors: BrandColors;
}) {
  return (
    <SwiftUIButton
      {...(symbol === undefined ? { label } : actContent(label, symbol))}
      onPress={onPress}
      modifiers={[tint(colors.DANGER_FILL)]}
    />
  );
}

/** A connection's mark in its row, in points, before Dynamic Type scales it: as large as a row's face, as iOS Settings' icons lead its rows. */
const CONNECTION_MARK_SIZE = 24;

/** A line under a connection's name: its words, and whether they say something went wrong, led by the alert glyph in the attention ink. */
export interface ConnectionLine {
  readonly text: string;
  readonly problem?: boolean | undefined;
}

type ConnectionRowProps = {
  /** The connection's name, such as "Notion · Acme". */
  readonly name: string;
  /** The provider's own mark it leads with, as the panel's row does; none for a connection with no mark of its own. */
  readonly mark?: IntegrationMarkAsset | undefined;
  /** Its lines under the name: where it stands, what it is for, or why it did not go. */
  readonly lines: readonly ConnectionLine[];
  /** The one act it offers at its end, such as Connect or Cancel, as a bordered button; none where it offers none there. */
  readonly act?:
    | {
        readonly label: string;
        /** Whether it takes no press now, such as while the last one is out. */
        readonly disabled?: boolean | undefined;
        readonly onPress: () => void;
      }
    | undefined;
  /** The rest of what it offers, in the menu a long press opens, a destructive one also behind a swipe from the trailing edge. */
  readonly menu?: readonly MemberRowAct[] | undefined;
  /** Opens the connection's own page, as iOS Settings opens an account from its row: the whole row one press ending in the chevron, its acts on that page rather than at its end; or, with `goes` out, leaves the app to connect it, ending in the arrow out. */
  readonly onOpen?: (() => void) | undefined;
  /** Where `onOpen` goes: a page of Settings, the chevron, or out of the app, such as a provider's sign-in, the arrow out. */
  readonly goes?: PushRowGoes | undefined;
};

/**
 * A connection of the account's, such as an integration or an app given
 * access: the provider's mark where it has one, as iOS Settings leads a row
 * with its icon, its name in the ink, its lines in the muted ink, a
 * problem's led by the alert glyph in the attention ink rather than in red,
 * since its act says how to mend it, and its one act at its end as the system's small bordered
 * capsule, in the ink as a quiet act stands, as the App Store's Get and
 * Settings' Add stand in a row, so the row keeps a list row's height; the rest in the menu a long press opens, and
 * a destructive one, such as Disconnect, behind a swipe too, which a full
 * swipe never runs, since it asks first. A connection with a page of its
 * own (`onOpen`) is one press ending in the chevron instead, its acts on
 * that page, and one to connect is one press ending in the arrow out
 * (`goes`), which opens the provider's sign-in, as "Add Account" stands in
 * iOS Settings, rather than a button inside the row.
 */
export function ConnectionRow({
  name,
  mark,
  lines,
  act,
  menu = [],
  onOpen,
  goes = PUSH_ROW_GOES.PAGE,
}: ConnectionRowProps) {
  const colors = useColors();
  const markSize = useScaledSize(CONNECTION_MARK_SIZE);
  const said = lines.map((line) => line.text).join(", ");

  const drawn = (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle())]}
    >
      {mark === undefined ? null : (
        <Image
          assetName={mark}
          modifiers={[
            resizable(),
            aspectRatio({ contentMode: "fit" }),
            frame({ width: markSize, height: markSize }),
            foregroundStyle(colors.TEXT),
            accessibilityHidden(),
          ]}
        />
      )}
      <WordsAndEnd
        words={
          <VStack alignment="leading" spacing={SPACE.TIGHT}>
            <Text modifiers={[foregroundStyle(colors.TEXT)]}>{name}</Text>
            {lines.map((line) =>
              line.problem === true ? (
                <ProblemLine key={line.text} text={line.text} />
              ) : (
                <Text
                  key={line.text}
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                  ]}
                >
                  {line.text}
                </Text>
              ),
            )}
          </VStack>
        }
        end={
          onOpen !== undefined ? (
            <GoesMark goes={goes} />
          ) : act === undefined ? (
            menu.length > 0 ? (
              <RowMoreMenu acts={menu} />
            ) : null
          ) : (
            <Button
              label={act.label}
              look={BUTTON_LOOK.BORDERED}
              size={BUTTON_SIZE.SMALL}
              disabled={act.disabled}
              onPress={act.onPress}
            />
          )
        }
      />
    </HStack>
  );

  if (onOpen !== undefined) {
    return (
      <PressedRow label={name} value={[said]} onPress={onOpen}>
        {drawn}
      </PressedRow>
    );
  }

  const placed = [listRowBackground(colors.RAISED), ...spokenValue(said)];

  if (menu.length === 0) return <HStack modifiers={placed}>{drawn}</HStack>;

  const acts: readonly RowAction[] = menu.map((each) => ({
    label: each.label,
    symbol: each.symbol,
    tone: each.destructive === true ? ROW_ACTION_TONE.DESTRUCTIVE : ROW_ACTION_TONE.NEUTRAL,
    onPress: each.onPress,
  }));

  const swiped = menu.filter((each) => each.destructive === true);
  const held = <LongPressMenu groups={[acts]}>{drawn}</LongPressMenu>;

  if (swiped.length === 0) return <HStack modifiers={placed}>{held}</HStack>;

  return (
    <SwipeActions modifiers={placed}>
      {held}
      <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
        {swiped.map((each) => (
          <SwipeRemove key={each.label} label={each.label} onPress={each.onPress} colors={colors} />
        ))}
      </SwipeActions.Actions>
    </SwipeActions>
  );
}

/** Where an automation's row stands: a card's row of a form, as Settings and an automation's page list them, or a row of a tab's plain list, on the list's own ground. */
export const AUTOMATION_ROW_LOOK = {
  FORM: "form",
  LIST: "list",
} as const;

type AutomationRowLook = (typeof AUTOMATION_ROW_LOOK)[keyof typeof AUTOMATION_ROW_LOOK];

/** A provider's mark leading a row in its glyph's place, as a connection's row leads with it, at the glyph's size. */
function ProviderLead({
  mark,
  size,
}: {
  readonly mark: IntegrationMarkAsset;
  readonly size: number;
}) {
  const colors = useColors();

  return (
    <Image
      assetName={mark}
      modifiers={[
        resizable(),
        aspectRatio({ contentMode: "fit" }),
        frame({ width: size, height: size }),
        foregroundStyle(colors.TEXT),
        accessibilityHidden(),
      ]}
    />
  );
}

type AutomationRowProps = {
  /** Where it stands: a form's card, or a plain list's ground; a form's where none is given. */
  readonly look?: AutomationRowLook | undefined;
  /** The row's id in its list, by which it stands selected while its page is open beside the list (`RowList`'s `selected`); none where it never does. */
  readonly id?: string | undefined;
  /** Its name, or a run's title. */
  readonly title: string;
  /** What fires it and when it runs next, or why a run stands as it does. */
  readonly line: string;
  /** Where its newest run stands: the working mark in its lead's place, or the failed mark at its end, its lead keeping its glyph. */
  readonly standing: AutomationRunStanding;
  /** A last line, such as how its newest run went ("Last run: Finished"); none for a run's own row, whose line already says it. */
  readonly standingWords?: string | undefined;
  /** The Manager its runs land on, its face and its name leading the last line; none for one that starts a new agent each run. */
  readonly manager?:
    | { readonly name: string; readonly face: ManagerFaceValue | undefined }
    | undefined;
  /** The glyph its lead stands at rest. */
  readonly symbol: Glyph;
  /** A provider's mark its lead stands at rest in the glyph's place, such as GitHub's for what fires it (`firingLook`); none for the glyph. */
  readonly mark?: IntegrationMarkAsset | undefined;
  /** When it last moved, at its end in the muted ink, such as a run's "2h"; none for none. */
  readonly when?: string | undefined;
  /** Whether its words stand muted, as an automation turned off does. */
  readonly faded?: boolean | undefined;
  /** Opens it: an automation's page, or a run's agent, the chevron at its end; none for a run that started no agent, which takes no press. */
  readonly onPress?: (() => void) | undefined;
  /** Its acts, such as Run now and Turn off, behind a swipe from the leading edge, the first run by a full swipe, and in the menu a long press opens; none for none. */
  readonly acts?: readonly RowAction[] | undefined;
  /** The menu's other groups after its acts, such as Copy link and Take over, each set apart by a divider, in the long press alone; none for none. */
  readonly more?: readonly (readonly RowAction[])[] | undefined;
  /** The act that takes it away, such as Delete, which asks first: red behind a swipe from the trailing edge, never run by a full swipe, and last in the menu; none where the reader may not. */
  readonly remove?: RowAction | undefined;
  /** The name a flow finds it by, where its words are not its own. */
  readonly testId?: string | undefined;
};

/**
 * An automation, or one of its runs, as Settings lists them, as the panel's
 * Automations rows draw them on a phone: its lead the mark of what fires it,
 * or the working mark while its newest run works, its name, the line of
 * what fires it and when it runs next under it, and how its newest run
 * went, led by the face and name of the Manager its runs land on where they
 * land on one; then the failed mark where that run failed, as the panel's
 * `stateEndMark` ends its row, when that run fired, and the chevron where a
 * press opens it. Its acts, such as Run now, stand behind
 * a swipe from the leading edge, as Mail's Read stands there, and in the
 * menu a long press opens. VoiceOver hears it as one element, its name then
 * its lines, and offers its acts among its actions.
 */
export function AutomationRow({
  look = AUTOMATION_ROW_LOOK.FORM,
  id,
  title,
  line,
  standing,
  standingWords,
  manager,
  symbol,
  mark,
  when,
  faded = false,
  onPress,
  acts = [],
  more = [],
  remove,
  testId,
}: AutomationRowProps) {
  const colors = useColors();
  const fills = useSystemColors();
  const leadSize = useScaledSize(LEAD_COLUMN.FORM.mark);
  const leadWidth = useScaledSize(LEAD_COLUMN.FORM.width);
  const faceSize = useScaledSize(MARK_SIZE.FACE);
  const selection = useKeptInsetSelection(id);
  const ink = faded ? colors.TEXT_MUTED : colors.TEXT;

  // Note that the Manager leads the last line, before how the newest run went, so the row grows no taller for it.
  const lastLine =
    manager === undefined
      ? standingWords
      : [manager.name, standingWords].filter((words) => words !== undefined).join(" · ");

  const failed = standing === AUTOMATION_RUN_STANDING.FAILED;

  const lead =
    standing === AUTOMATION_RUN_STANDING.WORKING ? (
      <WorkingMark />
    ) : mark !== undefined ? (
      <ProviderLead mark={mark} size={leadSize} />
    ) : (
      <Image {...glyphImage(symbol)} size={leadSize} color={colors.TEXT_MUTED} />
    );

  const content = (
    <HStack
      spacing={SPACE.ROW}
      modifiers={[
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
        ...selection.fill,
      ]}
    >
      {/* Note that the lead stands in the form's lead column, the one its section's header stands its own mark in (`ListSection`'s `leadColumn`), so the two line up. */}
      <HStack modifiers={[frame({ width: leadWidth })]}>{lead}</HStack>
      <WordsAndEnd
        words={
          <VStack alignment="leading" spacing={SPACE.TIGHT}>
            <Text modifiers={[foregroundStyle(ink), lineLimit(2)]}>{title}</Text>
            <Text
              modifiers={[
                font({ textStyle: TYPE_ROLE.ROW_LINE }),
                foregroundStyle(colors.TEXT_MUTED),
                lineLimit(2),
              ]}
            >
              {line}
            </Text>
            {lastLine === undefined ? null : (
              <HStack spacing={GLYPH_GAP.COMPACT}>
                {manager?.face === undefined ? null : (
                  <ManagerFace face={manager.face} size={faceSize} seat={MANAGER_FACE_SEAT.WORDS} />
                )}
                <Text
                  modifiers={[
                    font({ textStyle: TYPE_ROLE.ROW_LINE }),
                    foregroundStyle(colors.TEXT_MUTED),
                    lineLimit(2),
                  ]}
                >
                  {lastLine}
                </Text>
              </HStack>
            )}
          </VStack>
        }
        end={
          !failed && when === undefined ? null : (
            <HStack spacing={GLYPH_GAP.COMPACT}>
              {failed ? <FailedMark /> : null}
              {when === undefined ? null : (
                <Text modifiers={[font({ textStyle: TYPE_ROLE.TIME }), foregroundStyle(VALUE_INK)]}>
                  {when}
                </Text>
              )}
            </HStack>
          )
        }
      />
      {onPress === undefined ? null : <GoesMark goes={PUSH_ROW_GOES.PAGE} />}
    </HStack>
  );

  const placed = [
    listRowBackground(look === AUTOMATION_ROW_LOOK.LIST ? "clear" : colors.RAISED),
    accessibilityElement("combine"),
    accessibilityLabel(title),
    ...selection.heard,
    ...spokenValue(line, lastLine, when),
    ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
  ];

  const drawn =
    onPress === undefined ? content : <SwiftUIButton onPress={onPress}>{content}</SwiftUIButton>;

  const groups = [acts, ...more, ...(remove === undefined ? [] : [[remove]])];

  if (groups.every((group) => group.length === 0)) {
    return <HStack modifiers={placed}>{drawn}</HStack>;
  }

  const gray = fills[SYSTEM_COLOR.GRAY];

  return (
    <SwipeActions modifiers={placed}>
      <LongPressMenu groups={groups}>{drawn}</LongPressMenu>
      <SwipeActions.Actions edge="leading" allowsFullSwipe>
        {acts.map((act) => actionButton(act, colors, gray, false))}
      </SwipeActions.Actions>
      {/* Note that Delete asks first, so a full swipe never runs it, as Notes' rows carry theirs. */}
      {remove === undefined ? null : (
        <SwipeActions.Actions edge="trailing" allowsFullSwipe={false}>
          <SwipeRemove
            label={remove.label}
            symbol={remove.symbol}
            onPress={remove.onPress}
            colors={colors}
          />
        </SwipeActions.Actions>
      )}
    </SwipeActions>
  );
}
