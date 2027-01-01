import {
  BottomSheet,
  Capsule,
  Form,
  Group,
  Host,
  HStack,
  Image,
  NavigationDestination,
  NavigationLink,
  NavigationStack,
  Popover,
  Section,
  Spacer,
  Button as SwiftUIButton,
  Toolbar,
  ToolbarItem,
  useNativeState,
  VStack,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  buttonStyle,
  containerBackground,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  listRowBackground,
  listSectionSpacing,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  scrollContentBackground,
  scrollDismissesKeyboard,
  searchable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { harnessNameOf } from "@repo/features/agent-runtime-models";
import { CONTEXT_WORD, FAST_WORD, SPEED_LABEL, SPEED_WORD } from "@repo/features/model-effort";
import {
  MODELS_NO_MATCH,
  MODELS_SEARCH_PROMPT,
  MORE_MODELS_LABEL,
  matchingModels,
  modelsByProvider,
  moreModels,
  type ProviderModels,
  type SearchableModel,
} from "@repo/features/model-search";
import { MODEL_SPEED, type ModelProvider, type ModelSpeed } from "@repo/features/models-wire";
import { loadingWords } from "@repo/features/words";
import { type ReactNode, useState } from "react";
import { useAccessibilitySize, useScaledSize } from "./accessibility.js";
import { useComposerHold } from "./composer-hold.js";
import { EmptyState } from "./empty-state.js";
import { font as brandFont } from "./font.js";
import { MenuPickRow } from "./form-rows.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { softTopEdge } from "./interactions.js";
import { HarnessMark } from "./marks.js";
import { replayPrivate } from "./replay-private.js";
import { SectionFooter } from "./row-list.js";
import { FOOTER_TONE } from "./section-look.js";
import { type PickOption, PickRows, ToggleRow } from "./settings-form.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE, SPACE_OFF_GRID } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const POPOVER_SIZE = LAYOUT_SIZE.MODEL_POPOVER;

const USAGE_BAR = LAYOUT_SIZE.USAGE_BAR;

const MORE_PAGE = "more-models";

function usagePage(provider: ModelProvider): string {
  return `usage-${provider}`;
}

const CHOICE_WORDS = {
  LOADING: loadingWords("the models"),
  MODEL: "Model",
  EFFORT: "Effort",
  OPTIONS: "Options",
  DONE: "Done",
  USAGE_OF: (harness: string) => `${harness} usage`,
} as const;

export type ModelOption = PickOption &
  SearchableModel & {
    readonly provider: ModelProvider;
  };

export type ModeChoice = {
  readonly title: string;
  readonly options: readonly PickOption[];
  readonly picked: string | undefined;
  readonly onPick: (mode: string) => void;
  readonly footer?: string | undefined;
  readonly note?: string | undefined;
};

type ModelChoiceSheetProps = ModelChoices & {
  readonly presented: boolean;
  readonly onDismiss: () => void;
  readonly onDismissed?: (() => void) | undefined;
};

type ModelChoicePopoverProps = ModelChoices & {
  readonly chip: ReactNode;
  readonly presented: boolean;
  readonly onDismiss: () => void;
};

export type SpeedChoice = {
  readonly speeds: readonly ModelSpeed[];
  readonly picked: ModelSpeed;
  readonly onPick: (speed: ModelSpeed) => void;
};

type FastResting = {
  readonly resting: string;
};

export type SpeedRowChoice = SpeedChoice | FastResting;

export type ContextChoice = {
  readonly options: readonly PickOption[];
  readonly picked: string;
  readonly onPick: (window: string) => void;
  readonly note: string;
};

export const STANDING_TONE = {
  NOTE: "note",
  ATTENTION: "attention",
  LINK: "link",
} as const;

export type ProviderStanding = {
  readonly words: string;
  readonly tone: (typeof STANDING_TONE)[keyof typeof STANDING_TONE];
  readonly usedPercent?: number | undefined;
  readonly page?: ReactNode;
  readonly onPress?: (() => void) | undefined;
};

export type ModelChoices = {
  readonly loading?: boolean | undefined;
  readonly models: readonly ModelOption[];
  readonly model: string | undefined;
  readonly onModel: (model: string) => void;
  readonly efforts: readonly PickOption[];
  readonly effort: string | undefined;
  readonly onEffort: (effort: string) => void;
  readonly speed?: SpeedRowChoice | undefined;
  readonly context?: ContextChoice | undefined;
  readonly standingOf?: ((provider: ModelProvider) => ProviderStanding | undefined) | undefined;
  readonly mode?: ModeChoice | undefined;
  readonly note?: string | undefined;
};

function modeFooter(mode: ModeChoice) {
  if (mode.note !== undefined)
    return <SectionFooter words={mode.note} tone={FOOTER_TONE.FAILURE} />;

  if (mode.footer === undefined) return undefined;

  return <SectionFooter words={mode.footer} tone={FOOTER_TONE.NOTE} />;
}

export function SpeedRow({ speed }: { readonly speed: SpeedRowChoice }) {
  if ("resting" in speed) {
    return (
      <ToggleRow
        label={FAST_WORD}
        detail={speed.resting}
        on={false}
        disabled
        onChange={() => undefined}
        testId="options-fast"
      />
    );
  }

  if (!speed.speeds.includes(MODEL_SPEED.ULTRAFAST)) {
    return (
      <ToggleRow
        label={FAST_WORD}
        on={speed.picked === MODEL_SPEED.FAST}
        onChange={(on) => speed.onPick(on ? MODEL_SPEED.FAST : MODEL_SPEED.STANDARD)}
        testId="options-fast"
      />
    );
  }

  return (
    <MenuPickRow
      label={SPEED_LABEL}
      options={speed.speeds.map((each) => ({ id: each, label: SPEED_WORD[each] }))}
      picked={speed.picked}
      onPick={(picked) => {
        const chosen = speed.speeds.find((each) => each === picked);

        if (chosen !== undefined) speed.onPick(chosen);
      }}
    />
  );
}

function HarnessModels({
  models,
  model,
  onModel,
}: {
  readonly models: readonly ModelOption[];
  readonly model: string | undefined;
  readonly onModel: (model: string) => void;
}) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <PickRows
      options={models.map((option) => ({
        id: option.id,
        label: option.label,
        mark: <HarnessMark provider={option.provider} size={size} />,
        disabled: option.disabled,
      }))}
      picked={model}
      onPick={onModel}
    />
  );
}

function UsageBar({ share, attention }: { readonly share: number; readonly attention: boolean }) {
  const colors = useColors();
  const filled = USAGE_BAR.WIDTH * share;

  return (
    <ZStack
      alignment="leading"
      modifiers={[frame({ width: USAGE_BAR.WIDTH, height: USAGE_BAR.HEIGHT })]}
    >
      <Capsule
        modifiers={[
          foregroundStyle(colors.FILL_STRONG),
          frame({ width: USAGE_BAR.WIDTH, height: USAGE_BAR.HEIGHT }),
        ]}
      />
      <Capsule
        modifiers={[
          foregroundStyle(attention ? colors.ATTENTION : colors.WORKING),
          frame({ width: Math.max(filled, USAGE_BAR.HEIGHT), height: USAGE_BAR.HEIGHT }),
        ]}
      />
    </ZStack>
  );
}

function StandingWords({
  standing: { words, tone, usedPercent },
  ink,
  stacked,
}: {
  readonly standing: ProviderStanding;
  readonly ink: string;
  readonly stacked: boolean;
}) {
  return (
    <>
      <Text
        modifiers={[
          font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "medium" }),
          monospacedDigit(),
          ...(stacked ? [] : [lineLimit(1), fixedSize()]),
          foregroundStyle(ink),
          replayPrivate(),
        ]}
      >
        {words}
      </Text>
      {usedPercent === undefined ? null : (
        <UsageBar
          share={Math.min(usedPercent / 100, 1)}
          attention={tone === STANDING_TONE.ATTENTION}
        />
      )}
    </>
  );
}

function HarnessHead({
  title,
  standing,
  onOpen,
  testId,
}: {
  readonly title: string;
  readonly standing: ProviderStanding | undefined;
  readonly onOpen: () => void;
  readonly testId: string;
}) {
  const colors = useColors();
  const stacked = useAccessibilitySize();
  const tone = standing?.tone ?? STANDING_TONE.NOTE;
  const onPress = standing?.page === undefined ? standing?.onPress : onOpen;

  const ink = {
    [STANDING_TONE.NOTE]: colors.TEXT_MUTED,
    [STANDING_TONE.ATTENTION]: colors.ATTENTION,
    [STANDING_TONE.LINK]: colors.WORKING,
  }[tone];

  const name = <Text modifiers={stacked ? [] : [lineLimit(1)]}>{title}</Text>;

  const usage =
    standing === undefined ? null : (
      <StandingWords standing={standing} ink={ink} stacked={stacked} />
    );

  const row = (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        padding({ vertical: SPACE.S1 }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      {stacked ? (
        <VStack alignment="leading" spacing={SPACE.S1}>
          {name}
          {usage}
        </VStack>
      ) : (
        name
      )}
      <Spacer />
      {stacked ? null : usage}
      {onPress === undefined ? null : (
        <Image
          {...glyphImage(GLYPH.DISCLOSURE)}
          modifiers={[
            font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "semibold" }),
            foregroundStyle(tone === STANDING_TONE.LINK ? ink : colors.TEXT_MUTED),
          ]}
        />
      )}
    </HStack>
  );

  if (standing === undefined || onPress === undefined) return row;

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(`${title}, ${standing.words}`),
        accessibilityIdentifier(testId),
      ]}
    >
      {row}
    </SwiftUIButton>
  );
}

function HarnessSection({
  provider,
  standing,
  onUsage,
  children,
}: {
  readonly provider: ModelProvider;
  readonly standing: ProviderStanding | undefined;
  readonly onUsage: (provider: ModelProvider) => void;
  readonly children: ReactNode;
}) {
  return (
    <Section
      header={
        <HarnessHead
          title={harnessNameOf(provider)}
          standing={standing}
          onOpen={() => onUsage(provider)}
          testId={`model-provider-${provider}`}
        />
      }
    >
      {children}
    </Section>
  );
}

export function ModelChoiceSheet(props: ModelChoiceSheetProps) {
  const [mounted, setMounted] = useState(props.presented);

  if (props.presented && !mounted) setMounted(true);

  if (!mounted) return null;

  return (
    <ElevatedGround>
      <ModelChoiceForm {...props} />
    </ElevatedGround>
  );
}

function useOpenings(presented: boolean): number {
  const [opening, setOpening] = useState({ presented, count: 0 });

  if (opening.presented !== presented) {
    setOpening({ presented, count: presented ? opening.count + 1 : opening.count });
  }

  return opening.count;
}

function ModelChoiceForm(props: ModelChoiceSheetProps) {
  const { presented, onDismiss, onDismissed } = props;
  const colors = useColors();
  const openings = useOpenings(presented);

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={presented}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
        {...(onDismissed === undefined ? {} : { onDismiss: onDismissed })}
      >
        <Group
          modifiers={[
            presentationDetents(["medium", "large"]),
            presentationDragIndicator("visible"),
            presentationBackground(colors.GROUPED),
          ]}
        >
          <ModelChoiceList key={openings} {...props} onDone={onDismiss} />
        </Group>
      </BottomSheet>
    </Host>
  );
}

function MoreLink() {
  const colors = useColors();
  const size = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <NavigationLink
      value={MORE_PAGE}
      modifiers={[accessibilityLabel(MORE_MODELS_LABEL), listRowBackground(colors.RAISED)]}
    >
      <HStack spacing={SPACE_OFF_GRID.S2_5}>
        <Image
          {...glyphImage(GLYPH.ADD)}
          size={size}
          color={colors.TEXT_MUTED}
          modifiers={[frame({ width: size, height: size })]}
        />
        <Text modifiers={[foregroundStyle(colors.TEXT)]}>{MORE_MODELS_LABEL}</Text>
        <Spacer />
      </HStack>
    </NavigationLink>
  );
}

function useModelSearch() {
  const field = useNativeState("");
  const open = useNativeState(false);
  const [query, setQuery] = useState("");

  return {
    query,
    field: searchable(field, {
      placement: "navigationBarDrawer",
      displayMode: "always",
      prompt: MODELS_SEARCH_PROMPT,
      isPresented: open,
      onChange: setQuery,
    }),
    end: () => {
      open.value = false;
      field.value = "";
      setQuery("");
    },
  };
}

type ModelSearch = ReturnType<typeof useModelSearch>;

function ModelPage({
  title,
  search,
  loading = false,
  children,
}: {
  readonly title: string;
  readonly search?: ModelSearch | undefined;
  readonly loading?: boolean | undefined;
  readonly children: ReactNode;
}) {
  const colors = useColors();

  return (
    <ZStack
      modifiers={[
        containerBackground(colors.GROUPED, "navigation"),
        navigationTitle(title),
        navigationBarTitleDisplayMode("inline"),
        ...(search === undefined ? [] : [search.field]),
      ]}
    >
      {loading ? (
        <EmptyState title={CHOICE_WORDS.LOADING} symbol={GLYPH.MODELS} loading />
      ) : (
        <Form
          key={search === undefined || search.query.trim() === "" ? "all" : "found"}
          modifiers={[
            scrollContentBackground("hidden"),
            scrollDismissesKeyboard("interactively"),
            softTopEdge(),
            ...(search === undefined
              ? [listSectionSpacing("compact"), brandFont({ textStyle: TYPE_ROLE.ROW_TITLE })]
              : []),
          ]}
        >
          {children}
        </Form>
      )}
    </ZStack>
  );
}

function ModelSections({
  groups,
  model,
  standingOf,
  onUsage,
  onModel,
}: {
  readonly groups: readonly ProviderModels<ModelOption>[];
  readonly model: string | undefined;
  readonly standingOf: ModelChoices["standingOf"];
  readonly onUsage: (provider: ModelProvider) => void;
  readonly onModel: (model: string) => void;
}) {
  const colors = useColors();

  if (groups.length === 0) {
    return (
      <Section>
        <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{MODELS_NO_MATCH}</Text>
      </Section>
    );
  }

  return groups.map((group) => (
    <HarnessSection
      key={group.provider}
      provider={group.provider}
      standing={standingOf?.(group.provider)}
      onUsage={onUsage}
    >
      <HarnessModels models={group.models} model={model} onModel={onModel} />
    </HarnessSection>
  ));
}

function ModelChoiceList(props: ModelChoices & { readonly onDone?: (() => void) | undefined }) {
  const {
    loading = false,
    models,
    model,
    onModel,
    efforts,
    effort,
    onEffort,
    context,
    onDone,
  } = props;

  const colors = useColors();
  const search = useModelSearch();
  const moreSearch = useModelSearch();
  const [pushed, setPath] = useState<string[]>([]);
  const [opened, setOpened] = useState<readonly ModelProvider[]>([]);
  const choosesEffort = efforts.length > 1;

  const more = moreModels(models);

  const usagePages = opened.map((provider) => ({
    provider,
    page: props.standingOf?.(provider)?.page,
  }));

  const gone = usagePages.flatMap(({ provider, page }) =>
    page === undefined ? [usagePage(provider)] : [],
  );

  const path = pushed.filter((page) => !gone.includes(page));

  const found = (query: string) => modelsByProvider(matchingModels(models, query));

  const pickModel = (id: string) => {
    if (id !== model) onModel(id);
  };

  const turnTo = (pages: string[]) => {
    if (path.includes(MORE_PAGE) && pages.length === 0) {
      search.end();
      moreSearch.end();
    }

    setPath(pages);
  };

  const openUsage = (provider: ModelProvider) => {
    setOpened((before) => [...new Set([...before, provider])]);
    setPath([...path, usagePage(provider)]);
  };

  return (
    <NavigationStack path={path} onPathChange={turnTo} modifiers={[tint(colors.TEXT)]}>
      <Toolbar>
        <ModelPage title={CHOICE_WORDS.MODEL} search={search} loading={loading}>
          {props.note === undefined ? null : (
            <Section footer={<SectionFooter words={props.note} tone={FOOTER_TONE.FAILURE} />}>
              {null}
            </Section>
          )}
          {models.length === 0 ? null : (
            <ModelSections
              groups={found(search.query)}
              model={model}
              standingOf={props.standingOf}
              onUsage={openUsage}
              onModel={pickModel}
            />
          )}
          {more.length === 0 || search.query.trim() !== "" ? null : (
            <Section>
              <MoreLink />
            </Section>
          )}
          {!choosesEffort && props.speed === undefined && context === undefined ? null : (
            <Section
              title={CHOICE_WORDS.OPTIONS}
              footer={
                context === undefined ? undefined : (
                  <SectionFooter words={context.note} tone={FOOTER_TONE.NOTE} />
                )
              }
            >
              {choosesEffort ? (
                <MenuPickRow
                  label={CHOICE_WORDS.EFFORT}
                  options={efforts}
                  picked={effort}
                  onPick={onEffort}
                />
              ) : null}
              {props.speed === undefined ? null : <SpeedRow speed={props.speed} />}
              {context === undefined ? null : (
                <MenuPickRow
                  label={CONTEXT_WORD}
                  options={context.options}
                  picked={context.picked}
                  onPick={context.onPick}
                />
              )}
            </Section>
          )}
          {props.mode === undefined ? null : (
            <Section title={props.mode.title} footer={modeFooter(props.mode)}>
              <PickRows
                options={props.mode.options}
                picked={props.mode.picked}
                onPick={props.mode.onPick}
              />
            </Section>
          )}
        </ModelPage>
        {onDone === undefined ? null : (
          <Toolbar.Content>
            <ToolbarItem placement="confirmationAction">
              <SwiftUIButton label={CHOICE_WORDS.DONE} onPress={onDone} />
            </ToolbarItem>
          </Toolbar.Content>
        )}
      </Toolbar>
      <NavigationDestination value={MORE_PAGE}>
        <ModelPage title={MORE_MODELS_LABEL} search={moreSearch} loading={loading}>
          <ModelSections
            groups={moreSearch.query.trim() === "" ? more : found(moreSearch.query)}
            model={model}
            standingOf={props.standingOf}
            onUsage={openUsage}
            onModel={(id) => {
              turnTo([]);
              pickModel(id);
            }}
          />
        </ModelPage>
      </NavigationDestination>
      {usagePages.map(({ provider, page }) => (
        <NavigationDestination key={provider} value={usagePage(provider)}>
          <ModelPage title={CHOICE_WORDS.USAGE_OF(harnessNameOf(provider))}>{page}</ModelPage>
        </NavigationDestination>
      ))}
    </NavigationStack>
  );
}

export function ModelChoicePopover(props: ModelChoicePopoverProps) {
  const { chip, presented, onDismiss } = props;
  const openings = useOpenings(presented);
  useComposerHold(presented);

  return (
    <Popover
      isPresented={presented}
      onIsPresentedChange={(shown) => {
        if (!shown) onDismiss();
      }}
    >
      <Popover.Trigger>{chip}</Popover.Trigger>
      <Popover.Content>
        <ElevatedGround>
          <PopoverChoices key={openings} {...props} />
        </ElevatedGround>
      </Popover.Content>
    </Popover>
  );
}

function PopoverChoices(props: ModelChoices) {
  const colors = useColors();

  return (
    <Group
      modifiers={[
        frame({ idealWidth: POPOVER_SIZE.WIDTH, idealHeight: POPOVER_SIZE.HEIGHT }),
        presentationBackground(colors.GROUPED),
      ]}
    >
      <ModelChoiceList {...props} />
    </Group>
  );
}
