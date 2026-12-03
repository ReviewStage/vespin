// start-page.tsx -- a page that starts work, as Mail starts a message and Slack a new one: the sheet's bar holding Cancel and Start, its words on the page itself in the body's type, and the + and the capsules saying where and how the work starts docked on the keyboard.

import {
  Circle,
  Divider,
  Host,
  HStack,
  Image,
  Menu,
  Section,
  Button as SwiftUIButton,
  Toggle,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityAddTraits,
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityRemoveTraits,
  buttonStyle,
  controlSize,
  disabled,
  foregroundStyle,
  frame,
  lineLimit,
  type ModifierConfig,
  menuIndicator,
  padding,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ReactNode } from "react";
import { useAnnounced, useScaledSize } from "./accessibility.js";
import { COMPOSER_CALL } from "./call.js";
import {
  COMPOSER_LOOK,
  Composer,
  type ComposerDictation,
  type ComposerMenu,
  ComposerPageField,
  type ComposerPills,
  DockedTools,
} from "./composer.js";
import { type SkillSuggestion, SkillSuggestions } from "./composer-head.js";
import type { ComposerSend } from "./composer-press.js";
import { font } from "./font.js";
import {
  BAR_EDGE,
  BAR_GLASS,
  BAR_MARGIN,
  BarHead,
  DockedRow,
  GlassDock,
  useDockKeyboard,
  useDockRoom,
} from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { dropPictures } from "./interactions.js";
import { choiceContent, type MenuChoice } from "./list-row.js";
import { RepositoryPicture } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { type BarMenu, BarMenuButton } from "./split-view.js";
import { Text } from "./text.js";
import { STATUS_TONE, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, READING_WIDTH, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/**
 * Where a capsule menu stands: in a composer's row, such as the model an
 * agent's pill or the share page's box holds, as the system's small capsule
 * with no glass of its own, since the composer's glass is the one layer
 * there; docked on the keyboard under a start page's words, saying where
 * and how the work starts (`DockedTools`), as the system's glass capsule,
 * as the capsules over an agent's composer stand (`DockChips`); or on the
 * page, such as the task a new one is related to, as the system's small
 * bordered capsule.
 */
export const MENU_CHIP_LOOK = {
  COMPOSER: "composer",
  DOCK: "dock",
  PAGE: "page",
} as const;

type MenuChipLook = (typeof MENU_CHIP_LOOK)[keyof typeof MENU_CHIP_LOOK];

/** One group of a capsule menu's choices, one of which is on, under its own heading, such as a model's or its effort's. */
export type ChipMenuGroup = {
  readonly title?: string | undefined;
  readonly choices: readonly MenuChoice[];
};

/** What a capsule menu opens: its groups of choices, each checked as the system checks one, then its acts and the menus within it. */
export type ChipMenu = {
  readonly groups: readonly ChipMenuGroup[];
  readonly actions?: BarMenu["actions"] | undefined;
  readonly submenus?: readonly BarMenu[] | undefined;
};

/** What leads a capsule's words: the panel's glyph for what it picks, or, for a repository, its owner's picture, as the panel's repository chip leads with it. A model's capsule is its words alone, as the panel's model chip stands. */
type ChipLead =
  | { readonly symbol?: Glyph | undefined; readonly repository?: undefined }
  | { readonly repository: string; readonly symbol?: undefined };

type MenuChipProps = ChipLead & {
  /** What is picked, as the capsule says it: a repository, a model and its effort, where an agent runs. */
  readonly label: string;
  /** The name a flow finds the capsule by. */
  readonly testId?: string | undefined;
} & (
    | {
        readonly look: typeof MENU_CHIP_LOOK.COMPOSER | typeof MENU_CHIP_LOOK.DOCK;
        /** What the capsule opens; none where what it says can't be changed here, such as a sub-task's repository, which its tree holds, drawn as the system draws a control it holds still. */
        readonly menu?: ChipMenu | undefined;
        readonly onOpen?: undefined;
      }
    | {
        readonly look: typeof MENU_CHIP_LOOK.COMPOSER | typeof MENU_CHIP_LOOK.DOCK;
        /** Opens what the capsule picks in, such as a sheet of the models, on a tap, in place of a menu. */
        readonly onOpen: () => void;
        readonly menu?: undefined;
      }
    | {
        readonly look?: typeof MENU_CHIP_LOOK.PAGE | undefined;
        /** What the capsule opens; none where what it says can't be changed here, held still as in a composer's row. */
        readonly menu?: ChipMenu | undefined;
        readonly onOpen?: undefined;
      }
  );

/** The capsule's words, what leads them before them, in the capsule's small type. */
function ChipLabel({ label, symbol, repository }: ChipLead & { readonly label: string }) {
  const markSize = useScaledSize(MARK_SIZE.FACE);
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });
  const words = <Text modifiers={[type, lineLimit(1)]}>{label}</Text>;

  if (repository !== undefined) {
    return (
      <HStack spacing={GLYPH_GAP.REGULAR}>
        <RepositoryPicture repository={repository} size={markSize} />
        {words}
      </HStack>
    );
  }

  if (symbol === undefined) return words;

  return (
    <HStack spacing={GLYPH_GAP.REGULAR}>
      <Image {...glyphImage(symbol)} modifiers={[type]} />
      {words}
    </HStack>
  );
}

/** The system's button style a capsule stands in, by where it stands: a plain capsule on the composer's glass, a glass capsule docked on the keyboard, a bordered capsule on the page. */
function chipStyle(look: MenuChipLook): readonly ModifierConfig[] {
  switch (look) {
    case MENU_CHIP_LOOK.COMPOSER:
      return [buttonStyle("borderless"), controlSize("small")];
    case MENU_CHIP_LOOK.DOCK:
      return [buttonStyle("glass")];
    case MENU_CHIP_LOOK.PAGE:
      return [
        buttonStyle("bordered"),
        SwiftModifiers.buttonBorderShape("capsule"),
        controlSize("small"),
      ];
  }
}

/**
 * A choice among many as one of the system's capsules, opening its menu on
 * a press, as Mail's and Notes' compose stand one: it says what is picked,
 * after the panel's glyph for it (or a repository's owner's picture; a
 * model's capsule its words alone, as the panel's model chip), with the
 * system's chevron after it, and its menu checks the one on in each group,
 * under the group's heading, then its acts and the menus within it. In a
 * composer's row it stands plain on the composer's glass; on the page, as
 * the small bordered capsule. One that picks in a sheet of its own, such as
 * the models', opens it on a tap (`onOpen`) rather than a menu. Docked on
 * the keyboard under a start page's words, it stands in the system's glass.
 * Drawn in the ink, never the accent.
 */
export function MenuChip(props: MenuChipProps) {
  const colors = useColors();
  const { label, menu, testId } = props;
  const look = props.look ?? MENU_CHIP_LOOK.PAGE;
  const content = <ChipLabel label={label} {...leadOf(props)} />;
  const found = testId === undefined ? [] : [accessibilityIdentifier(testId)];

  // Note that a capsule that opens a sheet of its own stands as the same capsule, its up-and-down chevron after its words as a menu's stands.
  if (props.onOpen !== undefined) {
    return (
      <SwiftUIButton
        onPress={props.onOpen}
        modifiers={[...chipStyle(look), tint(colors.TEXT), ...found]}
      >
        <HStack spacing={SPACE.TIGHT}>
          {content}
          <Image
            {...glyphImage(GLYPH.MENU_OPENS)}
            modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE })]}
          />
        </HStack>
      </SwiftUIButton>
    );
  }

  // Note that a capsule that can't be changed here stands as the same capsule held still, so the row's capsules keep one height and one look, and is heard as words rather than a button, as the field it reads is.
  if (menu === undefined) {
    return (
      <SwiftUIButton
        onPress={() => undefined}
        modifiers={[
          ...chipStyle(look),
          tint(colors.TEXT),
          disabled(true),
          accessibilityRemoveTraits(["isButton"]),
          accessibilityAddTraits(["isStaticText"]),
          ...found,
        ]}
      >
        {content}
      </SwiftUIButton>
    );
  }

  const actions = menu.actions ?? [];

  return (
    <Menu
      label={content}
      modifiers={[...chipStyle(look), menuIndicator("visible"), tint(colors.TEXT), ...found]}
    >
      {menu.groups.map((group, at) => (
        // Note that a group is keyed by its place, since a group may have no heading.
        <GroupChoices key={at} group={group} />
      ))}
      {actions.length === 0 ? null : <Divider />}
      {actions.map((action) => (
        <SwiftUIButton
          key={action.label}
          {...actContent(action.label, action.symbol)}
          onPress={action.onPress}
          modifiers={[disabled(action.disabled === true)]}
          {...(action.destructive === true ? { role: "destructive" } : {})}
        />
      ))}
      {(menu.submenus ?? []).map((submenu) => (
        <BarMenuButton key={submenu.label} menu={submenu} />
      ))}
    </Menu>
  );
}

/**
 * An act in a composer's row as its glyph alone, heard by its words, as the
 * panel's box stands a tool beside where its agent runs, such as a cloud
 * agent's Ports: the same plain capsule on the composer's glass as a
 * `MenuChip` there, in the ink, opening what it names on a press. While
 * something of it is on (`on`), such as a port shared, a green dot stands at
 * the glyph's corner and the words are heard after its name, as the panel's
 * plug lights.
 */
export function ToolChip({
  label,
  symbol,
  on,
  onPress,
  testId,
}: {
  readonly label: string;
  readonly symbol: Glyph;
  /** What of it is on, such as "Sharing 3000"; none while nothing is. */
  readonly on?: string | undefined;
  readonly onPress: () => void;
  /** The name a flow finds the capsule by. */
  readonly testId?: string | undefined;
}) {
  const colors = useColors();
  const dot = useScaledSize(MARK_SIZE.DOT);

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        ...chipStyle(MENU_CHIP_LOOK.COMPOSER),
        tint(colors.TEXT),
        accessibilityLabel(on === undefined ? label : `${label}: ${on}`),
        ...(testId === undefined ? [] : [accessibilityIdentifier(testId)]),
      ]}
    >
      <ZStack alignment="topTrailing">
        <Image {...glyphImage(symbol)} modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE })]} />
        {on === undefined ? null : (
          <Circle
            modifiers={[
              frame({ width: dot, height: dot }),
              foregroundStyle(toneColor(colors, STATUS_TONE.COMPLETE)),
            ]}
          />
        )}
      </ZStack>
    </SwiftUIButton>
  );
}

/**
 * A capsule menu's group, as a bar's menu stands one (`BarMenuButton`): a
 * section under its heading, each choice the system's toggle, the one on
 * checked. Note that the group is not an inline picker, since in a menu an
 * inline picker is a section of its own, and the heading over it, on the
 * section around it or as its label, drew nowhere (#11171's shots); that
 * each choice is keyed by its place, so two of one name, such as two Macs
 * both called MacBook Pro, stay two; and that a press on the choice already
 * on sends nothing, as a pick of one already picked changes nothing.
 */
function GroupChoices({ group }: { readonly group: ChipMenuGroup }) {
  const colors = useColors();

  const choices = group.choices.map((choice, at) => (
    <Toggle
      key={at}
      {...choiceContent(choice, colors)}
      isOn={choice.on}
      onIsOnChange={() => {
        if (!choice.on) choice.onPress();
      }}
    />
  ));

  return group.title === undefined ? (
    <Section>{choices}</Section>
  ) : (
    <Section title={group.title}>{choices}</Section>
  );
}

/** What leads a capsule's words, as its props name it. */
function leadOf(props: ChipLead): ChipLead {
  if (props.repository !== undefined) return { repository: props.repository };

  return { symbol: props.symbol };
}

/** The words a start sends, as its holder keeps them. */
type StartWords = {
  /** What the field says before anything is typed: "Describe the task". */
  readonly placeholder: string;
  readonly words: string;
  readonly onWords: (words: string) => void;
  /** Takes words pasted long enough to come as a file, answering whether it did; they paste as words where none is given. */
  readonly onLongPaste?: ((words: string) => boolean) | undefined;
};

/** What the + adds: a menu of what it offers, or its one act, such as a picture. */
type StartAdd = {
  readonly menu?: ComposerMenu | undefined;
  readonly onAdd?: (() => void) | undefined;
};

/** What a `/` being typed offers; none while no `/` word ends the words. */
type StartSkills = {
  readonly skills: readonly SkillSuggestion[];
  readonly empty: string | undefined;
  readonly onPick: (name: string) => void;
};

/**
 * How a start page stands its capsules: `DOCKED` on the keyboard under a
 * page that fills its sheet, as on an iPhone; or `FITTED`, right under the
 * words at the sheet's top, as an iPad's form sheet stands New task.
 */
export const START_LAYOUT = {
  DOCKED: "docked",
  FITTED: "fitted",
} as const;

type StartLayout = (typeof START_LAYOUT)[keyof typeof START_LAYOUT];

type StartPageProps = {
  /** The line at the page's head, such as who suggested the words; none for a draft of the member's own. */
  readonly title?: string | undefined;
  /** What stands at the page's head over the words, such as the task the new one is related to, as capsules. */
  readonly head?: ReactNode;
  readonly words: StartWords;
  readonly skills?: StartSkills | undefined;
  /** Called with the file addresses of pictures dropped on the page, on an iPad; it takes no drop where none is given. */
  readonly onDropPictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
  /** What a start, the picker, or a read said, each its own line under the words. */
  readonly notes: readonly string[];
  readonly add: StartAdd;
  /** The capsules after the + saying where and how the work starts, in their order, such as its repository, its section, where it runs, and its model (`MenuChip`'s `DOCK` look). */
  readonly chips: ReactNode;
  /** Dictate at the docked row's end, and its strip in the row's place while a dictation stands; none where the page takes none. */
  readonly dictation?: ComposerDictation | undefined;
  /** Talk at the docked row's end while the field holds nothing, as an agent's composer offers it; none where the page offers no Talk. */
  readonly onTalk?: (() => void) | undefined;
  /** The names a flow finds the field and the + by. */
  readonly testIds: { readonly field: string; readonly add: string };
  /** The field's words with their mentions and files as pills (`ComposerPills`). */
  readonly pills: ComposerPills;
  /** Starts on the words taken out of the field (`ComposerSend`), as Start in the sheet's bar asks by moving `startAsk`. */
  readonly onStart: ComposerSend;
  /** How many times Start in the sheet's bar was pressed: each move sends the field's words through `onStart`, the same take as a composer's Send. */
  readonly startAsk: number;
};

/**
 * What a start, the picker, or a read said, in the muted line under the
 * words, as the panel's composer says it. Note that VoiceOver is told it at
 * once, since it stands because something did not go, such as a refused
 * start.
 */
function StartNote({ words }: { readonly words: string }) {
  const colors = useColors();
  useAnnounced(words, true);

  return (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}>
      {words}
    </Text>
  );
}

/**
 * The page under the sheet's bar, as Mail's compose stands its body: the
 * line naming who suggested the words and what the start is about, such as
 * the task it is related to, then the words themselves in the body's type
 * with no glass around them (`ComposerPageField`), then what a start said.
 * Its foot keeps clear of the capsules docked on the keyboard and of the
 * keyboard, so its last line scrolls into sight over them; a drag on it
 * lowers the keyboard. Note that the head stands in one column whether or
 * not anything heads it, so a relation picked never moves the field to
 * another place among the page's pieces, which would draw it anew and let
 * go of the keyboard.
 */
function StartSheetPage(props: StartPageProps) {
  const { title, head, words, notes, pills, testIds, onDropPictures } = props;
  const colors = useColors();
  const room = useDockRoom();
  const keyboard = useDockKeyboard();
  const muted = [font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)];

  return (
    <Host style={{ flex: 1, backgroundColor: colors.GROUND }} modifiers={[tint(colors.TEXT)]}>
      <Scroll bar={SCROLL_BAR.APART} modifiers={[scrollDismissesKeyboard("immediately")]}>
        <VStack
          alignment="leading"
          spacing={SPACE.ROW}
          modifiers={[
            // Note that the words stand in the reading width's column, centered in a wide window, as the capsules docked under them do (`GlassDock`), so the + stands under the words' first letter rather than in from them.
            padding({ horizontal: SPACE.EDGE }),
            frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
            frame({ maxWidth: Number.POSITIVE_INFINITY }),
            padding({ top: SPACE.ROW, bottom: room + keyboard }),
            ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
          ]}
        >
          <VStack alignment="leading" spacing={SPACE.ROW}>
            {title === undefined ? null : <Text modifiers={muted}>{title}</Text>}
            {head}
          </VStack>
          <ComposerPageField
            placeholder={words.placeholder}
            words={words.words}
            onWords={words.onWords}
            onLongPaste={words.onLongPaste}
            pills={pills}
            autoFocus
            testId={testIds.field}
            onSend={props.onStart}
            sendAsk={props.startAsk}
          />
          {notes.map((note) => (
            <StartNote key={note} words={note} />
          ))}
        </VStack>
      </Scroll>
    </Host>
  );
}

/** What a `/` being typed offers, its skills; none while none is being typed. Note that what an `@` offers stands in the field's own native list over its words (`ComposerPills`' `offer`), so it stands nowhere here. */
function startOffer({ skills }: Pick<StartPageProps, "skills">): ReactNode {
  if (skills === undefined) return undefined;

  return <SkillSuggestions skills={skills.skills} empty={skills.empty} onPick={skills.onPick} />;
}

/**
 * What stands under a start's words: what a `/` being typed
 * offers, in a glass of its own as a composer's head offers it, scrolling
 * past its share of the room over the keyboard (`BarHead`); and under it
 * the + and the capsules (`DockedTools`), in from the column's edges as the
 * words are.
 */
function StartTools(props: StartPageProps) {
  const { add, chips, dictation, onTalk, words, testIds } = props;
  const offer = startOffer(props);

  return (
    <VStack alignment="leading" spacing={SPACE.TIGHT * 2}>
      {offer === undefined ? null : (
        <VStack
          alignment="leading"
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            padding({ all: BAR_EDGE }),
            ...BAR_GLASS,
            padding({ horizontal: BAR_MARGIN }),
          ]}
        >
          <BarHead>{offer}</BarHead>
        </VStack>
      )}
      <DockedTools
        addMenu={add.menu}
        onAdd={add.onAdd}
        tools={chips}
        dictation={dictation}
        // Note that Talk stands only while the field holds nothing, as the pill's round turns to Send under the first word, since words typed are started on with Start.
        onTalk={words.words.trim() === "" ? onTalk : undefined}
        addTestId={testIds.add}
      />
    </VStack>
  );
}

/**
 * The page fitted to its sheet, as an iPad's form sheet stands New task
 * (STAG-8051, Dec 1, 2026): the head, the words and the capsules stand
 * together under the sheet's bar, the capsules right under the words rather
 * than docked on the keyboard at the foot of a tall, empty sheet, as Mail's
 * compose stands its fields at its top; the room under them is the sheet's
 * ground, and a drag on the page lowers the keyboard, as a docked page's
 * does. Note that iPadOS 27 keeps a regular window's form sheet at its own
 * size whatever detent it is handed, and a content-sized one
 * (`fitToContents`) laid the sheet's own stack out at no height, so the
 * sheet keeps the system's form-sheet size (STAG-8051's iPad run, Dec 2).
 * Note that the head, the field and the capsules keep one column whatever
 * comes and goes among them, so nothing draws the field anew and lets go of
 * the keyboard.
 */
function StartFittedPage(props: StartPageProps) {
  const { title, head, words, notes, pills, testIds, onDropPictures } = props;
  const colors = useColors();
  const muted = [font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)];

  return (
    <Host style={{ flex: 1, backgroundColor: colors.GROUND }} modifiers={[tint(colors.TEXT)]}>
      <Scroll bar={SCROLL_BAR.APART} modifiers={[scrollDismissesKeyboard("immediately")]}>
        <VStack
          alignment="leading"
          spacing={SPACE.ROW}
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            padding({ top: SPACE.ROW, bottom: SPACE.EDGE }),
            ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
          ]}
        >
          <VStack
            alignment="leading"
            spacing={SPACE.ROW}
            modifiers={[padding({ horizontal: SPACE.EDGE })]}
          >
            <VStack alignment="leading" spacing={SPACE.ROW}>
              {title === undefined ? null : <Text modifiers={muted}>{title}</Text>}
              {head}
            </VStack>
            <ComposerPageField
              placeholder={words.placeholder}
              words={words.words}
              onWords={words.onWords}
              onLongPaste={words.onLongPaste}
              pills={pills}
              autoFocus
              testId={testIds.field}
              onSend={props.onStart}
              sendAsk={props.startAsk}
            />
            {notes.map((note) => (
              <StartNote key={note} words={note} />
            ))}
          </VStack>
          <StartTools {...props} />
        </VStack>
      </Scroll>
    </Host>
  );
}

/**
 * A page that starts work, as Mail starts a message and Slack a new one
 * (round 4's New task, Nov 30, 2026): the sheet's own bar holds Cancel and
 * a filled Start, whose press moves `startAsk` and so sends the field's
 * words through `onStart`; the words stand on the page itself in the body's type,
 * under what the start is about, such as the task it is related to; and
 * docked on the keyboard, so it never covers them, stand the + and the
 * capsules saying where and how the work starts, each the system's glass
 * capsule (`MenuChip`'s `DOCK` look), then Dictate and Talk. The skills a
 * `/` offers and what an `@` offers stand docked over them; what a start
 * said stands under the words. A page `FITTED` to its sheet stands the
 * capsules right under the words at its top instead (`StartFittedPage`).
 */
export function StartPage(props: StartPageProps & { readonly layout?: StartLayout | undefined }) {
  const { layout = START_LAYOUT.DOCKED, ...page } = props;

  if (layout === START_LAYOUT.FITTED) return <StartFittedPage {...page} />;

  return (
    <GlassDock
      bar={
        <DockedRow>
          <StartTools {...page} />
        </DockedRow>
      }
    >
      <StartSheetPage {...page} />
    </GlassDock>
  );
}

type ConversationStartPageProps = Pick<
  StartPageProps,
  | "words"
  | "skills"
  | "onDropPictures"
  | "notes"
  | "add"
  | "dictation"
  | "onTalk"
  | "testIds"
  | "pills"
  | "onStart"
> & {
  /** The line at the page's head, such as the agent a fork is of or who suggested the words; none for a draft of the member's own. */
  readonly title?: string | undefined;
  /** What stands at the pill's end before Dictate, such as the model chip, as an agent's own page stands it. */
  readonly trailing?: ReactNode;
  /** Whether Send may be pressed now: there is something to start on, and no start is out. */
  readonly ready: boolean;
};

/** The page over the pill: empty, as a new conversation's is, but for the line naming what the start is of, such as the agent a fork is of; a drag on it lowers the keyboard, and pictures dropped on it, on an iPad, are attached as on the pill. */
function ConversationStartHead({
  title,
  onDropPictures,
}: Pick<ConversationStartPageProps, "title" | "onDropPictures">) {
  const colors = useColors();
  const muted = [font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)];

  return (
    <Host style={{ flex: 1, backgroundColor: colors.GROUND }} modifiers={[tint(colors.TEXT)]}>
      {/* Note that the drop is taken on the scroller, which fills the page, rather than on its one line of words. */}
      <Scroll
        bar={SCROLL_BAR.APART}
        modifiers={[
          scrollDismissesKeyboard("immediately"),
          ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
        ]}
      >
        <VStack
          alignment="leading"
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            padding({ horizontal: SPACE.EDGE, top: SPACE.ROW }),
          ]}
        >
          {title === undefined ? null : <Text modifiers={muted}>{title}</Text>}
        </VStack>
      </Scroll>
    </Host>
  );
}

/**
 * A page that starts a conversation with a new agent, as the desktop's New
 * agent tab does inside its task (the developer, Dec 3, 2026): an empty page
 * pushed over the task, headed only by what the start is of, such as a
 * fork's agent, and at its foot the agent page's own composer, the one glass
 * pill (`COMPOSER_LOOK.PILL`), so the new agent's page reads as the agent it
 * becomes: the + (Photos, and the menus such as the Machine it runs on), the
 * field, the model chip (`trailing`), Dictate, and Send, or Talk while the
 * field holds nothing. Its bar holds no Start: Send starts. The skills a `/`
 * offers and what a start said stand in the pill's head.
 */
export function ConversationStartPage(props: ConversationStartPageProps) {
  const { words, notes, add, ready, onStart, onTalk } = props;
  const offer = startOffer(props);

  const head =
    offer === undefined && notes.length === 0 ? undefined : (
      <>
        {offer ?? null}
        {notes.map((note) => (
          <StartNote key={note} words={note} />
        ))}
      </>
    );

  return (
    <GlassDock
      bar={
        <Composer
          look={COMPOSER_LOOK.PILL}
          placeholder={words.placeholder}
          words={words.words}
          onWords={words.onWords}
          onLongPaste={words.onLongPaste}
          sendable={ready}
          onSend={ready ? onStart : undefined}
          addMenu={add.menu}
          onAdd={add.onAdd}
          call={onTalk === undefined ? undefined : { kind: COMPOSER_CALL.TALK, onTalk }}
          head={head}
          trailing={props.trailing}
          dictation={props.dictation}
          autoFocus
          onDropPictures={props.onDropPictures}
          testIds={props.testIds}
          pills={props.pills}
        />
      }
    >
      <ConversationStartHead title={props.title} onDropPictures={props.onDropPictures} />
    </GlassDock>
  );
}
