import {
  BottomSheet,
  Form,
  Group,
  Host,
  NavigationStack,
  Popover,
  Section,
  Button as SwiftUIButton,
  Toolbar,
  ToolbarItem,
  useNativeState,
} from "@expo/ui/swift-ui";
import {
  background,
  foregroundStyle,
  frame,
  navigationBarTitleDisplayMode,
  navigationTitle,
  presentationBackground,
  presentationDetents,
  presentationDragIndicator,
  scrollContentBackground,
  scrollDismissesKeyboard,
  searchable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { HARNESS_SPEC, harnessOfProvider } from "@repo/features/harness-spec";
import { FAST_WORD, SPEED_LABEL, SPEED_WORD } from "@repo/features/model-effort";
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
import { SectionFooter } from "./form-section.js";
import { softTopEdge } from "./interactions.js";
import { HarnessMark } from "./marks.js";
import { FOOTER_TONE } from "./section-look.js";
import type { PickOption } from "./settings-form.js";
import { PickRows, ToggleRow } from "./settings-form.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { LAYOUT_SIZE, MARK_SIZE } from "./tokens/space.js";

const POPOVER_SIZE = LAYOUT_SIZE.MODEL_POPOVER;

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

export type ModelChoices = {
  readonly models: readonly ModelOption[];
  readonly model: string | undefined;
  readonly onModel: (model: string) => void;
  readonly efforts: readonly PickOption[];
  readonly effort: string | undefined;
  readonly onEffort: (effort: string) => void;
  readonly speed?: SpeedRowChoice | undefined;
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
      }))}
      picked={model}
      onPick={(id) => {
        if (id !== model) onModel(id);
      }}
    />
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

function ModelChoiceForm(props: ModelChoiceSheetProps) {
  const { presented, onDismiss } = props;
  const colors = useColors();

  return (
    <Host matchContents style={{ position: "absolute" }}>
      <BottomSheet
        isPresented={presented}
        onIsPresentedChange={(shown) => {
          if (!shown) onDismiss();
        }}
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
  const { models, model, onModel, efforts, effort, onEffort, onDone } = props;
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

  return (
    <NavigationStack modifiers={[tint(colors.TEXT)]}>
      <Toolbar>
        <Form
          modifiers={[
            scrollContentBackground("hidden"),
            background(colors.GROUPED),
            scrollDismissesKeyboard("interactively"),
            softTopEdge(),
            navigationTitle(CHOICE_WORDS.MODEL),
            navigationBarTitleDisplayMode("inline"),
            searchable(field, {
              placement: "navigationBarDrawer",
              prompt: MODELS_SEARCH_PROMPT,
              onChange: setQuery,
            }),
          ]}
        >
          {!choosesEffort && props.speed === undefined && props.note === undefined ? null : (
            <Section
              footer={
                props.note === undefined ? undefined : (
                  <SectionFooter words={props.note} tone={FOOTER_TONE.FAILURE} />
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
            </Section>
          )}
          {groups.length === 0 && models.length > 0 ? (
            <Section>
              <Text modifiers={[foregroundStyle(colors.TEXT_MUTED)]}>{MODELS_NO_MATCH}</Text>
            </Section>
          ) : (
            groups.map((group) => (
              <Section
                key={group.provider}
                title={HARNESS_SPEC[harnessOfProvider(group.provider)].shortName}
              >
                <HarnessModels models={group.models} model={model} hint={hint} onModel={onModel} />
              </Section>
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
