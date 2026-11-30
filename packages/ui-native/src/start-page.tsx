// start-page.tsx -- a page that starts work, as Messages, ChatGPT and Claude start a conversation: an empty page with what the start is about at its head, and the agent page's composer on the keyboard, the + and the capsules saying where and how the work starts in a row under its field.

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
  type ComposerPills,
} from "./composer.js";
import {
  type AttachedPicture,
  AttachedPictures,
  type MentionCrumb,
  type MentionSuggestionGroup,
  MentionSuggestions,
  type SkillSuggestion,
  SkillSuggestions,
} from "./composer-head.js";
import type { ComposerSend } from "./composer-press.js";
import { font } from "./font.js";
import { GlassDock } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { actContent } from "./glyph-label.js";
import { choiceContent, type MenuChoice } from "./list-row.js";
import { RepositoryPicture } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { type BarMenu, BarMenuButton } from "./split-view.js";
import { Text } from "./text.js";
import { STATUS_TONE, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

/**
 * Where a capsule menu stands: in a composer's row under its field, where
 * a start says where and how it runs, as the system's small capsule with no
 * glass of its own, since the composer's glass is the one layer there; or
 * on the page, such as the task a new one is related to, or the
 * repository a new task works in over the composer, as the desktop stands
 * its repository chip over its box, as the system's small bordered capsule.
 */
export const MENU_CHIP_LOOK = {
  COMPOSER: "composer",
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
        readonly look: typeof MENU_CHIP_LOOK.COMPOSER;
        /** What the capsule opens; none where what it says can't be changed here, such as a sub-task's repository, which its tree holds, drawn as the system draws a control it holds still. */
        readonly menu?: ChipMenu | undefined;
        readonly onOpen?: undefined;
      }
    | {
        readonly look: typeof MENU_CHIP_LOOK.COMPOSER;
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

/** The system's button style a capsule stands in, by where it stands: a plain capsule on the composer's glass, a bordered capsule on the page. */
function chipStyle(look: MenuChipLook): readonly ModifierConfig[] {
  return look === MENU_CHIP_LOOK.COMPOSER
    ? [buttonStyle("borderless"), controlSize("small")]
    : [buttonStyle("bordered"), SwiftModifiers.buttonBorderShape("capsule"), controlSize("small")];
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
 * the models', opens it on a tap (`onOpen`) rather than a menu. Drawn in
 * the ink, never the accent.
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

/** What the composer's + adds: a menu of what it offers, or its one act, such as a picture. */
type StartAdd = {
  readonly menu?: ComposerMenu | undefined;
  readonly onAdd?: (() => void) | undefined;
};

type StartPageProps = {
  /** The line at the page's head, such as who suggested the words; none for a draft of the member's own. */
  readonly title?: string | undefined;
  /** What stands at the page's head, such as the task the new one is related to, as capsules. */
  readonly head?: ReactNode;
  /** What stands just over the composer's glass, on the page, such as the repository a new task works in, as the desktop stands its repository chip over its box; none where nothing stands there. */
  readonly over?: ReactNode;
  readonly words: StartWords;
  /** The skills a `/` being typed offers; none while no `/` word ends the words. */
  readonly skills?:
    | {
        readonly skills: readonly SkillSuggestion[];
        readonly empty: string | undefined;
        readonly onPick: (name: string) => void;
      }
    | undefined;
  /** What an `@` being typed offers, as the agent page's composer offers it; none while no `@` word ends the words. */
  readonly mentions?:
    | {
        readonly groups: readonly MentionSuggestionGroup[];
        readonly empty: string | undefined;
        readonly crumb?: MentionCrumb | undefined;
        readonly onPick: (group: string, id: string) => void;
      }
    | undefined;
  readonly pictures: readonly AttachedPicture[];
  readonly onDetach: (id: string) => void;
  /** Called with the file addresses of pictures dropped on the page, on an iPad; it takes no drop where none is given. */
  readonly onDropPictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
  /** What a start, the picker, or a read said, each its own line over the field. */
  readonly notes: readonly string[];
  readonly add: StartAdd;
  /** The capsules after the + under the field, saying where the start runs, such as the Machine. */
  readonly chips: ReactNode;
  /** What stands at the end of the row under the field before Send, such as Model · Effort, as the desktop composer stands its model picker. */
  readonly trailing?: ReactNode;
  /** Dictate before Send, and its strip while a dictation stands; none where the page takes none. */
  readonly dictation?: ComposerDictation | undefined;
  /** Whether Start may be pressed now: there is something to start on, and no start is out. */
  readonly ready: boolean;
  /** Starts on the words Start took out of the field (`ComposerSend`). */
  readonly onStart: ComposerSend;
  /** Talk in Start's place while the field holds nothing, as an agent's composer offers it; none where the page offers no Talk. */
  readonly onTalk?: (() => void) | undefined;
  /** The names a flow finds the field and the + by. */
  readonly testIds: { readonly field: string; readonly add: string };
  /** Draws the words with their mentions and files as pills (`ComposerPills`), the files then standing in the words rather than in a row over them; the same field, with no holder of its own, where none is given. */
  readonly pills?: ComposerPills | undefined;
};

/**
 * What a start, the picker, or a read said, in the muted line over the
 * field, as the panel's composer says it. Note that VoiceOver is told it at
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

/** The page over the composer: empty, as a new conversation's is, but for the line naming who suggested the words and what the start is about, such as the task it is related to; a tap on it lowers the keyboard. */
function StartHead({ title, head }: Pick<StartPageProps, "title" | "head">) {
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
            padding({ horizontal: SPACE.EDGE, top: SPACE.ROW }),
          ]}
        >
          {title === undefined ? null : <Text modifiers={muted}>{title}</Text>}
          {head}
        </VStack>
      </Scroll>
    </Host>
  );
}

/**
 * A page that starts work, as Messages, ChatGPT and Claude start a new
 * conversation: an empty page, what the start is about at its head, and the
 * agent page's own composer docked on the keyboard, the same glass with
 * Send, or Talk while it holds nothing, at its end. Under its field, inside
 * the same glass, stand the + and the capsules saying where and how the work
 * starts (`MenuChip` in its composer look), so the keyboard, or the bar iOS
 * stands over it, never covers them. The skills a `/` offers, what an `@` offers, the pictures
 * attached, and what a start said stand over the field, as they do on an
 * agent's page. The page's own bar holds its close.
 */
export function StartPage(props: StartPageProps) {
  const { words, skills, mentions, pictures, onDetach, notes } = props;
  const { add, chips, trailing, ready, onStart, onTalk } = props;
  // Note that a field of pills stands each picture attached in its words, so no row over the field repeats them.
  const shown = props.pills === undefined ? pictures : [];

  const head =
    skills === undefined &&
    mentions === undefined &&
    shown.length === 0 &&
    notes.length === 0 ? undefined : (
      <>
        {skills === undefined ? null : (
          <SkillSuggestions skills={skills.skills} empty={skills.empty} onPick={skills.onPick} />
        )}
        {mentions === undefined ? null : (
          <MentionSuggestions
            groups={mentions.groups}
            empty={mentions.empty}
            crumb={mentions.crumb}
            onPick={mentions.onPick}
          />
        )}
        <AttachedPictures pictures={shown} onDetach={onDetach} />
        {notes.map((note) => (
          <StartNote key={note} words={note} />
        ))}
      </>
    );

  return (
    <GlassDock
      bar={
        <Composer
          look={COMPOSER_LOOK.BOX}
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
          above={props.over}
          tools={chips}
          trailing={trailing}
          dictation={props.dictation}
          autoFocus
          onDropPictures={props.onDropPictures}
          testIds={props.testIds}
          pills={props.pills}
        />
      }
    >
      <StartHead title={props.title} head={props.head} />
    </GlassDock>
  );
}
