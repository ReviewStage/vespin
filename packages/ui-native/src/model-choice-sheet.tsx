import {
  BottomSheet,
  Capsule,
  Form,
  Group,
  Host,
  HStack,
  Image,
  NavigationStack,
  Popover,
  Section,
  Spacer,
  Button as SwiftUIButton,
  Toolbar,
  ToolbarItem,
  useNativeState,
  ZStack,
} from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  accessibilityIdentifier,
  accessibilityLabel,
  background,
  buttonStyle,
  fixedSize,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  monospacedDigit,
  navigationBarTitleDisplayMode,
  navigationTitle,
  opacity,
  padding,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  scrollContentBackground,
  scrollDismissesKeyboard,
  searchable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import { CONTEXT_WORD, FAST_WORD, SPEED_LABEL, SPEED_WORD } from "@repo/features/model-effort";
import {
  MODELS_NO_MATCH,
  MODELS_SEARCH_PROMPT,
  matchingModels,
  type SearchableModel,
} from "@repo/features/model-search";
import { MODEL_SPEED, type ModelProvider, type ModelSpeed } from "@repo/features/models-wire";
import { type ReactNode, useState } from "react";
import { useScaledSize } from "./accessibility.js";
import { MenuPickRow } from "./form-rows.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { replayPrivate, softTopEdge } from "./interactions.js";
import { HarnessMark } from "./marks.js";
import { FOOTER_TONE, SectionFooter } from "./row-list.js";
import { type PickOption, PickRows, ToggleRow } from "./settings-form.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE, SPACE } from "./tokens/space.js";
import { TYPE_ROLE } from "./tokens/type.js";

const POPOVER_SIZE = LAYOUT_SIZE.MODEL_POPOVER;

const USAGE_BAR = LAYOUT_SIZE.USAGE_BAR;

const CHOICE_WORDS = {
  MODEL: "Model",
  EFFORT: "Effort",
  DONE: "Done",
  JOINED: " · ",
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
  readonly onPress?: (() => void) | undefined;
};

export type ModelChoices = {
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

function byHarness(models: readonly ModelOption[], query: string) {
  const groups = new Map<ModelProvider, ModelOption[]>();

  for (const model of matchingModels(models, query)) {
    const group = groups.get(model.provider);

    if (group === undefined) groups.set(model.provider, [model]);
    else group.push(model);
  }

  return [...groups].map(([provider, found]) => ({ provider, models: found }));
}

function modeFooter(mode: ModeChoice) {
  if (mode.note !== undefined)
    return <SectionFooter words={mode.note} tone={FOOTER_TONE.FAILURE} />;

  if (mode.footer === undefined) return undefined;

  return <SectionFooter words={mode.footer} tone={FOOTER_TONE.NOTE} />;
}

function choiceFooter(note: string | undefined, context: ContextChoice | undefined) {
  if (note !== undefined) return <SectionFooter words={note} tone={FOOTER_TONE.FAILURE} />;

  if (context === undefined) return undefined;

  return <SectionFooter words={context.note} tone={FOOTER_TONE.NOTE} />;
}

function chosenHint(
  efforts: readonly PickOption[],
  effort: string | undefined,
  speed: ModelSpeed | undefined,
): string | undefined {
  const words = [
    efforts.length > 1 ? efforts.find((option) => option.id === effort)?.label : undefined,
    speed === undefined || speed === MODEL_SPEED.STANDARD ? undefined : SPEED_WORD[speed],
  ].filter((word): word is string => word !== undefined);

  return words.length === 0 ? undefined : words.join(CHOICE_WORDS.JOINED);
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
  hint,
  onModel,
}: {
  readonly models: readonly ModelOption[];
  readonly model: string | undefined;
  readonly hint: string | undefined;
  readonly onModel: (model: string) => void;
}) {
  const size = useScaledSize(MARK_SIZE.GLYPH);

  return (
    <PickRows
      options={models.map((option) => ({
        id: option.id,
        label: option.label,
        hint: option.id === model ? hint : undefined,
        mark: <HarnessMark provider={option.provider} size={size} />,
        disabled: option.disabled,
      }))}
      picked={model}
      onPick={(id) => {
        if (id !== model) onModel(id);
      }}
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

function HarnessHead({
  title,
  standing,
  slot,
  testId,
}: {
  readonly title: string;
  readonly standing: ProviderStanding;
  readonly slot: readonly string[];
  readonly testId: string;
}) {
  const colors = useColors();
  const { words, tone, usedPercent, onPress } = standing;

  const ink = {
    [STANDING_TONE.NOTE]: colors.TEXT_MUTED,
    [STANDING_TONE.ATTENTION]: colors.ATTENTION,
    [STANDING_TONE.LINK]: colors.WORKING,
  }[tone];

  const type = [
    font({ textStyle: TYPE_ROLE.GROUP_HEADER, weight: "medium" }),
    monospacedDigit(),
    lineLimit(1),
    fixedSize(),
  ];

  const label = <Text modifiers={[...type, foregroundStyle(ink)]}>{words}</Text>;

  const row = (
    <HStack
      spacing={SPACE.S2}
      modifiers={[
        padding({ vertical: SPACE.S1 }),
        SwiftModifiers.contentShape(SwiftModifiers.shapes.rectangle()),
      ]}
    >
      <Text modifiers={[lineLimit(1)]}>{title}</Text>
      <Spacer />
      {usedPercent === undefined ? (
        label
      ) : (
        <>
          <UsageBar
            share={Math.min(usedPercent / 100, 1)}
            attention={tone === STANDING_TONE.ATTENTION}
          />
          <ZStack alignment="trailing">
            {slot.map((each) => (
              <Text key={each} modifiers={[...type, opacity(0), accessibilityHidden()]}>
                {each}
              </Text>
            ))}
            {label}
          </ZStack>
        </>
      )}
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

  if (onPress === undefined) return row;

  return (
    <SwiftUIButton
      onPress={onPress}
      modifiers={[
        buttonStyle("plain"),
        accessibilityLabel(`${title}, ${words}`),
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
  slot,
  children,
}: {
  readonly provider: ModelProvider;
  readonly standing: ProviderStanding | undefined;
  readonly slot: readonly string[];
  readonly children: ReactNode;
}) {
  const title = HARNESS_SPEC[harnessOfProvider(provider)].shortName;

  if (standing === undefined) return <Section title={title}>{children}</Section>;

  return (
    <Section
      header={
        <HarnessHead
          title={title}
          standing={standing}
          slot={slot}
          testId={`model-provider-${provider}`}
        />
      }
    >
      {children}
    </Section>
  );
}

function usageSlot(
  models: readonly ModelOption[],
  standingOf: ModelChoices["standingOf"],
): readonly string[] {
  const words = new Set<string>();

  for (const provider of new Set(models.map((model) => model.provider))) {
    const standing = standingOf?.(provider);

    if (standing?.usedPercent !== undefined) words.add(standing.words);
  }

  return [...words];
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

function ModelChoiceForm(props: ModelChoiceSheetProps) {
  const { presented, onDismiss, onDismissed } = props;
  const colors = useColors();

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
          <ModelChoiceList {...props} onDone={onDismiss} />
        </Group>
      </BottomSheet>
    </Host>
  );
}

function ModelChoiceList(props: ModelChoices & { readonly onDone?: (() => void) | undefined }) {
  const { models, model, onModel, efforts, effort, onEffort, context, onDone } = props;
  const colors = useColors();
  const field = useNativeState("");
  const [query, setQuery] = useState("");
  const choosesEffort = efforts.length > 1;

  const hint = chosenHint(
    efforts,
    effort,
    props.speed === undefined || "resting" in props.speed ? undefined : props.speed.picked,
  );

  const groups = byHarness(models, query);
  const slot = usageSlot(models, props.standingOf);

  return (
    <NavigationStack modifiers={[tint(colors.TEXT)]}>
      <Toolbar>
        <Form
          modifiers={[
            scrollContentBackground("hidden"),
            background(colors.GROUPED),
            scrollDismissesKeyboard("interactively"),
            softTopEdge(),
            replayPrivate(),
            navigationTitle(CHOICE_WORDS.MODEL),
            navigationBarTitleDisplayMode("inline"),
            searchable(field, {
              placement: "navigationBarDrawer",
              prompt: MODELS_SEARCH_PROMPT,
              onChange: setQuery,
            }),
          ]}
        >
          {!choosesEffort &&
          props.speed === undefined &&
          context === undefined &&
          props.note === undefined ? null : (
            <Section footer={choiceFooter(props.note, context)}>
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
          {groups.length === 0 && models.length > 0 ? (
            <Section>
              <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{MODELS_NO_MATCH}</Text>
            </Section>
          ) : (
            groups.map((group) => (
              <HarnessSection
                key={group.provider}
                provider={group.provider}
                standing={props.standingOf?.(group.provider)}
                slot={slot}
              >
                <HarnessModels models={group.models} model={model} hint={hint} onModel={onModel} />
              </HarnessSection>
            ))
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
        </Form>
        {onDone === undefined ? null : (
          <Toolbar.Content>
            <ToolbarItem placement="confirmationAction">
              <SwiftUIButton label={CHOICE_WORDS.DONE} onPress={onDone} />
            </ToolbarItem>
          </Toolbar.Content>
        )}
      </Toolbar>
    </NavigationStack>
  );
}

export function ModelChoicePopover(props: ModelChoicePopoverProps) {
  const { chip, presented, onDismiss } = props;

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
          <PopoverChoices {...props} />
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
