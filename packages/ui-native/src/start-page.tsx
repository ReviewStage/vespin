import {
  Host,
  HStack,
  Image,
  Menu,
  Section,
  Button as SwiftUIButton,
  Toggle,
  VStack,
} from "@expo/ui/swift-ui";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  buttonStyle,
  controlSize,
  foregroundStyle,
  frame,
  lineLimit,
  menuIndicator,
  padding,
  scrollDismissesKeyboard,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import type { ModelProvider } from "@repo/features/models-wire";
import type { ReactNode } from "react";
import { useAnnounced, useScaledSize } from "./accessibility.js";
import {
  COMPOSER_LOOK,
  Composer,
  type ComposerDictation,
  type ComposerMenu,
  type ComposerPills,
  DICTATION_PHASE,
} from "./composer.js";
import { type SkillSuggestion, SkillSuggestions } from "./composer-head.js";
import type { ComposerSend } from "./composer-press.js";
import { font } from "./font.js";
import { GlassDock } from "./glass-bar.js";
import { GLYPH, type Glyph, glyphImage } from "./glyph.js";
import { dropPictures, replayShownGlyph, type TakeDroppedPictures } from "./interactions.js";
import { choiceContent, type MenuChoice } from "./list-row.js";
import { AttentionDot, HarnessMark } from "./marks.js";
import { SCROLL_BAR, Scroll } from "./scroll.js";
import { Text } from "./text.js";
import { useColors } from "./tokens/colors.js";
import { GLYPH_GAP, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";
import { useWindowSizeClass } from "./use-window-size-class.js";
import { WINDOW_SIZE_CLASS } from "./window-size-class.js";

type MenuChipProps = {
  readonly label: string;
  readonly testId?: string | undefined;
} & (
  | {
      readonly harness: ModelProvider | undefined;
      readonly fallback?: string | undefined;
      readonly onOpen: () => void;
    }
  | {
      readonly title: string;
      readonly choices: readonly MenuChoice[];
      readonly symbol?: Glyph | undefined;
      readonly onOpen?: undefined;
    }
);

const CHIP_STYLE = [buttonStyle("borderless"), controlSize("small")];

function ChipMark({
  symbol,
  harness,
}: {
  readonly symbol?: Glyph | undefined;
  readonly harness?: ModelProvider | undefined;
}) {
  const markSize = useScaledSize(MARK_SIZE.PROVIDER);

  if (harness !== undefined) return <HarnessMark provider={harness} size={markSize} />;

  return (
    <Image
      {...glyphImage(symbol ?? GLYPH.MODELS)}
      modifiers={[font({ textStyle: TYPE_ROLE.ROW_TITLE })]}
    />
  );
}

function ChipOpens({ children }: { readonly children: ReactNode }) {
  const colors = useColors();

  return (
    <HStack spacing={SPACE.S1}>
      {children}
      <Image
        {...glyphImage(GLYPH.MENU_OPENS)}
        modifiers={[
          font({ textStyle: TYPE_ROLE.ROW_LINE }),
          replayShownGlyph(glyphImage(GLYPH.MENU_OPENS), colors.TEXT),
        ]}
      />
    </HStack>
  );
}

export function MenuChip(props: MenuChipProps) {
  const colors = useColors();
  const { label, testId } = props;
  const found = testId === undefined ? [] : [accessibilityIdentifier(testId)];
  const compact = useWindowSizeClass() === WINDOW_SIZE_CLASS.COMPACT;
  const type = font({ textStyle: TYPE_ROLE.ROW_TITLE });
  const words = <Text modifiers={[type, lineLimit(1)]}>{label}</Text>;

  if (props.onOpen !== undefined) {
    return (
      <SwiftUIButton
        onPress={props.onOpen}
        modifiers={[
          ...CHIP_STYLE,
          tint(colors.TEXT),
          ...(compact ? [accessibilityLabel(label)] : []),
          ...(props.fallback === undefined ? [] : [accessibilityValue(props.fallback)]),
          ...found,
        ]}
      >
        <ChipOpens>
          {compact ? <ChipMark harness={props.harness} /> : words}
          {props.fallback === undefined ? null : <AttentionDot />}
        </ChipOpens>
      </SwiftUIButton>
    );
  }

  const { symbol } = props;
  const marked = compact && symbol !== undefined;

  const content =
    symbol === undefined ? (
      words
    ) : (
      <HStack spacing={GLYPH_GAP.REGULAR}>
        <Image {...glyphImage(symbol)} modifiers={[type]} />
        {words}
      </HStack>
    );

  return (
    <Menu
      label={
        marked ? (
          <ChipOpens>
            <ChipMark symbol={symbol} />
          </ChipOpens>
        ) : (
          content
        )
      }
      modifiers={[
        ...CHIP_STYLE,
        menuIndicator(marked ? "hidden" : "visible"),
        tint(colors.TEXT),
        ...(marked ? [accessibilityLabel(label)] : []),
        ...found,
      ]}
    >
      <Section title={props.title}>
        {props.choices.map((choice, at) => (
          <Toggle
            key={at}
            {...choiceContent(choice, colors)}
            isOn={choice.on}
            onIsOnChange={() => {
              if (!choice.on) choice.onPress();
            }}
          />
        ))}
      </Section>
    </Menu>
  );
}

type StartWords = {
  readonly placeholder: string;
  readonly words: string;
  readonly onWords: (words: string) => void;
  readonly onLongPaste?: ((words: string) => boolean) | undefined;
};

type StartAdd = {
  readonly menu?: ComposerMenu | undefined;
};

type StartSkills = {
  readonly skills: readonly SkillSuggestion[];
  readonly empty: string | undefined;
  readonly onPick: (name: string) => void;
};

type ConversationStartPageProps = {
  readonly title?: string | undefined;
  readonly words: StartWords;
  readonly skills?: StartSkills | undefined;
  readonly onDropPictures?: TakeDroppedPictures | undefined;
  readonly notes: readonly string[];
  readonly add: StartAdd;
  readonly dictation?: ComposerDictation | undefined;
  readonly onTalk?: (() => void) | undefined;
  readonly testIds: { readonly field: string; readonly add: string };
  readonly pills: ComposerPills;
  readonly onStart: ComposerSend;
  readonly trailing?: ReactNode;
  readonly ready: boolean;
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

function startOffer({ skills }: Pick<ConversationStartPageProps, "skills">): ReactNode {
  if (skills === undefined) return undefined;

  return <SkillSuggestions skills={skills.skills} empty={skills.empty} onPick={skills.onPick} />;
}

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
          onTalk={onTalk}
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
