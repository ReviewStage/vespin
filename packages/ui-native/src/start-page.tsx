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
  accessibilityElement,
  accessibilityIdentifier,
  accessibilityLabel,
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
import type { ManagerFace as ManagerFaceValue } from "@repo/features/manager-face";
import type { ModelProvider } from "@repo/features/models-wire";
import type { TaskStatus } from "@repo/features/task-wire";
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
  DICTATION_PHASE,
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
import { AgentTile, HarnessMark, RepositoryPicture, TaskStatusMark } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { type BarMenu, BarMenuButton } from "./split-view.js";
import { Text } from "./text.js";
import { STATUS_TONE, toneColor, useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, READING_WIDTH, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { useWindowSizeClass } from "./use-window-size-class.js";
import { WINDOW_SIZE_CLASS } from "./window-size-class.js";

export const MENU_CHIP_LOOK = {
  COMPOSER: "composer",
  DOCK: "dock",
  PAGE: "page",
} as const;

type MenuChipLook = (typeof MENU_CHIP_LOOK)[keyof typeof MENU_CHIP_LOOK];

export type ChipMenuGroup = {
  readonly title?: string | undefined;
  readonly choices: readonly MenuChoice[];
};

export type ChipMenu = {
  readonly groups: readonly ChipMenuGroup[];
  readonly actions?: BarMenu["actions"] | undefined;
  readonly submenus?: readonly BarMenu[] | undefined;
};

export type ChipPlace =
  | {
      readonly face?: ManagerFaceValue | undefined;
      readonly harness?: ModelProvider | undefined;
      readonly status?: undefined;
    }
  | { readonly status: TaskStatus; readonly face?: undefined; readonly harness?: undefined };

type ChipLead =
  | {
      readonly symbol?: Glyph | undefined;
      readonly repository?: undefined;
      readonly harness?: undefined;
      readonly place?: undefined;
    }
  | {
      readonly repository: string;
      readonly symbol?: undefined;
      readonly harness?: undefined;
      readonly place?: undefined;
    }
  | {
      readonly harness: ModelProvider;
      readonly symbol?: undefined;
      readonly repository?: undefined;
      readonly place?: undefined;
    }
  | {
      readonly place: ChipPlace | undefined;
      readonly symbol?: undefined;
      readonly repository?: undefined;
      readonly harness?: undefined;
    };

type MenuChipProps = ChipLead & {
  readonly label: string;
  readonly testId?: string | undefined;
} & (
    | {
        readonly look: typeof MENU_CHIP_LOOK.COMPOSER | typeof MENU_CHIP_LOOK.DOCK;
        readonly menu?: ChipMenu | undefined;
        readonly onOpen?: undefined;
      }
    | {
        readonly look: typeof MENU_CHIP_LOOK.COMPOSER | typeof MENU_CHIP_LOOK.DOCK;
        readonly onOpen: () => void;
        readonly menu?: undefined;
      }
    | {
        readonly look?: typeof MENU_CHIP_LOOK.PAGE | undefined;
        readonly menu?: ChipMenu | undefined;
        readonly onOpen?: undefined;
      }
  );

function PlaceMark({ place, size }: { readonly place: ChipPlace; readonly size: number }) {
  const tile = useScaledSize(size);

  if (place.status !== undefined) return <TaskStatusMark status={place.status} />;

  return <AgentTile face={place.face} harness={place.harness} size={tile} />;
}

function ChipLabel({ label, symbol, repository, place }: ChipLead & { readonly label: string }) {
  const markSize = useScaledSize(MARK_SIZE.FACE);
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });
  const words = <Text modifiers={[type, lineLimit(1)]}>{label}</Text>;

  if (place !== undefined) {
    return (
      <HStack spacing={GLYPH_GAP.REGULAR}>
        <PlaceMark place={place} size={MARK_SIZE.LEAD} />
        {words}
      </HStack>
    );
  }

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

function ChipMark({ symbol, repository, harness, place }: ChipLead) {
  const markSize = useScaledSize(MARK_SIZE.PROVIDER);
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });

  if (place !== undefined) return <PlaceMark place={place} size={MARK_SIZE.PROVIDER} />;

  if (harness !== undefined) return <HarnessMark provider={harness} size={markSize} />;

  if (repository !== undefined)
    return <RepositoryPicture repository={repository} size={markSize} />;

  return <Image {...glyphImage(symbol ?? GLYPH.MODELS)} modifiers={[type]} />;
}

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

export function MenuChip(props: MenuChipProps) {
  const colors = useColors();
  const { label, menu, testId } = props;
  const look = props.look ?? MENU_CHIP_LOOK.PAGE;
  const content = <ChipLabel label={label} {...leadOf(props)} />;
  const found = testId === undefined ? [] : [accessibilityIdentifier(testId)];
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;

  if (props.onOpen !== undefined) {
    const marked = compact && look === MENU_CHIP_LOOK.COMPOSER;

    return (
      <SwiftUIButton
        onPress={props.onOpen}
        modifiers={[
          ...chipStyle(look),
          tint(colors.TEXT),
          ...(marked ? [accessibilityLabel(label)] : []),
          ...found,
        ]}
      >
        <HStack spacing={SPACE.S1}>
          {marked ? <ChipMark {...leadOf(props)} /> : content}
          <Image
            {...glyphImage(GLYPH.MENU_OPENS)}
            modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE })]}
          />
        </HStack>
      </SwiftUIButton>
    );
  }

  if (menu === undefined) {
    return (
      <HStack
        modifiers={[
          foregroundStyle(colors.TEXT),
          accessibilityElement("ignore"),
          accessibilityLabel(label),
          accessibilityAddTraits(["isStaticText"]),
          ...found,
        ]}
      >
        {content}
      </HStack>
    );
  }

  const actions = menu.actions ?? [];

  return (
    <Menu
      label={content}
      modifiers={[...chipStyle(look), menuIndicator("visible"), tint(colors.TEXT), ...found]}
    >
      {menu.groups.map((group, at) => (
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

export function ToolChip({
  label,
  symbol,
  on,
  onPress,
  testId,
}: {
  readonly label: string;
  readonly symbol: Glyph;
  readonly on?: string | undefined;
  readonly onPress: () => void;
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

function leadOf(props: ChipLead): ChipLead {
  if (props.place !== undefined) return { place: props.place };

  if (props.harness !== undefined) return { harness: props.harness };

  if (props.repository !== undefined) return { repository: props.repository };

  return { symbol: props.symbol };
}

type StartWords = {
  readonly placeholder: string;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly onLongPaste?: ((words: string) => boolean) | undefined;
};

type StartAdd = {
  readonly menu?: ComposerMenu | undefined;
  readonly onAdd?: (() => void) | undefined;
};

type StartSkills = {
  readonly skills: readonly SkillSuggestion[];
  readonly empty: string | undefined;
  readonly onPick: (name: string) => void;
};

export const START_LAYOUT = {
  DOCKED: "docked",
  FITTED: "fitted",
} as const;

type StartLayout = (typeof START_LAYOUT)[keyof typeof START_LAYOUT];

type StartPageProps = {
  readonly title?: string | undefined;
  readonly head?: ReactNode;
  readonly words: StartWords;
  readonly skills?: StartSkills | undefined;
  readonly onDropPictures?: ((uris: readonly string[], unreadable: number) => void) | undefined;
  readonly notes: readonly string[];
  readonly add: StartAdd;
  readonly chips: ReactNode;
  readonly dictation?: ComposerDictation | undefined;
  readonly onTalk?: (() => void) | undefined;
  readonly testIds: { readonly field: string; readonly add: string };
  readonly pills: ComposerPills;
  readonly onStart: ComposerSend;
  readonly startAsk: number;
};

function StartNote({ words }: { readonly words: string }) {
  const colors = useColors();
  useAnnounced(words, true);

  return (
    <Text modifiers={[font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)]}>
      {words}
    </Text>
  );
}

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
          spacing={SPACE_OFF_GRID.S2_5}
          modifiers={[
            padding({ horizontal: SPACE.S4 }),
            frame({ maxWidth: READING_WIDTH, alignment: "leading" }),
            frame({ maxWidth: Number.POSITIVE_INFINITY }),
            padding({ top: SPACE_OFF_GRID.S2_5, bottom: room + keyboard }),
            ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
          ]}
        >
          <VStack alignment="leading" spacing={SPACE_OFF_GRID.S2_5}>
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
            onDropPictures={onDropPictures}
          />
          {notes.map((note) => (
            <StartNote key={note} words={note} />
          ))}
        </VStack>
      </Scroll>
    </Host>
  );
}

function startOffer({ skills }: Pick<StartPageProps, "skills">): ReactNode {
  if (skills === undefined) return undefined;

  return <SkillSuggestions skills={skills.skills} empty={skills.empty} onPick={skills.onPick} />;
}

function StartTools(props: StartPageProps) {
  const { add, chips, dictation, onTalk, words, testIds } = props;
  const offer = startOffer(props);

  return (
    <VStack alignment="leading" spacing={SPACE.S2}>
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
        onSend={props.onStart}
        onTalk={words.words.trim() === "" ? onTalk : undefined}
        addTestId={testIds.add}
      />
    </VStack>
  );
}

function StartFittedPage(props: StartPageProps) {
  const { title, head, words, notes, pills, testIds, onDropPictures } = props;
  const colors = useColors();
  const muted = [font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)];

  return (
    <Host style={{ flex: 1, backgroundColor: colors.GROUND }} modifiers={[tint(colors.TEXT)]}>
      <Scroll bar={SCROLL_BAR.APART} modifiers={[scrollDismissesKeyboard("immediately")]}>
        <VStack
          alignment="leading"
          spacing={SPACE_OFF_GRID.S2_5}
          modifiers={[
            frame({ maxWidth: Number.POSITIVE_INFINITY, alignment: "leading" }),
            padding({ top: SPACE_OFF_GRID.S2_5, bottom: SPACE.S4 }),
            ...(onDropPictures === undefined ? [] : [dropPictures(onDropPictures)]),
          ]}
        >
          <VStack
            alignment="leading"
            spacing={SPACE_OFF_GRID.S2_5}
            modifiers={[padding({ horizontal: SPACE.S4 })]}
          >
            <VStack alignment="leading" spacing={SPACE_OFF_GRID.S2_5}>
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
              onDropPictures={onDropPictures}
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
  readonly title?: string | undefined;
  readonly trailing?: ReactNode;
  readonly ready: boolean;
};

function ConversationStartHead({
  title,
  onDropPictures,
}: Pick<ConversationStartPageProps, "title" | "onDropPictures">) {
  const colors = useColors();
  const muted = [font({ textStyle: TYPE_ROLE.ROW_LINE }), foregroundStyle(colors.TEXT_MUTED)];

  return (
    <Host style={{ flex: 1, backgroundColor: colors.GROUND }} modifiers={[tint(colors.TEXT)]}>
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
            padding({ horizontal: SPACE.S4, top: SPACE_OFF_GRID.S2_5 }),
          ]}
        >
          {title === undefined ? null : <Text modifiers={muted}>{title}</Text>}
        </VStack>
      </Scroll>
    </Host>
  );
}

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

  const dictating = props.dictation !== undefined && props.dictation.phase !== DICTATION_PHASE.IDLE;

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
          onSend={ready || dictating ? onStart : undefined}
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
