// model-choice-sheet.tsx -- where a coding agent's model is chosen, as the panel's model menu holds it: the system's search field in its bar, Effort and Fast (or Speed, for a model with an Ultrafast version, and Fast grayed out for one with no fast version, the row a form draws too) first, as labeled rows, then the models the search finds under their harness's name, each led by its mark, the chosen one checked, and Permissions where the agent's harness takes a mode; a sheet with Done in its bar in a compact window, and a popover from the model chip in a regular one.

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
import { HarnessMark } from "./marks.js";
import { FOOTER_TONE, SectionFooter } from "./row-list.js";
import { type PickOption, PickRows, SettingsForm, ToggleRow } from "./settings-form.js";
import { Text } from "./text.js";
import { ElevatedGround, useColors } from "./tokens/colors.js";
import { MARK_SIZE } from "./tokens/space.js";

/** How large a popover of the choices stands at most, in points: a phone's width, and tall enough for the efforts, a harness's models and the permission modes before it scrolls; the system shrinks it to the room the window leaves. */
const POPOVER_SIZE = { WIDTH: 375, HEIGHT: 600 } as const;

/** What the sheet names its rows and its bar's act. */
const CHOICE_WORDS = {
  MODEL: "Model",
  EFFORT: "Effort",
  DONE: "Done",
  JOINED: " · ",
} as const;

/** A model the sheet offers: its catalog id, its short name as the panel names it, the harness that runs it, and what its search reads (`@repo/features/model-search`'s `modelSearchRows`): the words it is also found by, and whether it is listed only once something is searched. */
export type ModelOption = PickOption &
  SearchableModel & {
    readonly provider: ModelProvider;
  };

/** The agent's permission mode, where its harness takes one: the modes with their hints, the one it runs on, and what a pick changes. */
export type ModeChoice = {
  readonly title: string;
  readonly options: readonly PickOption[];
  readonly picked: string | undefined;
  readonly onPick: (mode: string) => void;
  /** When a change reaches the agent; none for a new agent. */
  readonly footer?: string | undefined;
  /** Why the last change did not take, standing in the footer's place and told to VoiceOver; none while none failed. */
  readonly note?: string | undefined;
};

type ModelChoiceSheetProps = ModelChoices & {
  readonly presented: boolean;
  /** Called as the sheet goes, by Done or a drag down; each pick has already been made as it was pressed. */
  readonly onDismiss: () => void;
};

/** The model chip a popover of the choices stands from, and whether it is open. */
type ModelChoicePopoverProps = ModelChoices & {
  /** The chip it is anchored to, a `MenuChip` whose press opens it. */
  readonly chip: ReactNode;
  readonly presented: boolean;
  /** Called as the popover goes, by a tap outside it; each pick has already been made as it was pressed. */
  readonly onDismiss: () => void;
};

/** The speeds a model runs at, slowest first, the one picked, and what a pick changes: drawn as the Fast switch where they are standard and fast alone, and as Speed's picker where an Ultrafast version stands among them, as the panel's menu draws them. */
export type SpeedChoice = {
  readonly speeds: readonly ModelSpeed[];
  readonly picked: ModelSpeed;
  readonly onPick: (speed: ModelSpeed) => void;
};

/** A model with no fast version, as the panel's menu grays out its Fast row: the switch off and dimmed, with why under its name. */
type FastResting = {
  readonly resting: string;
};

/** What a model's speed row stands on: its speeds to pick among, or Fast resting where it has none but standard. */
export type SpeedRowChoice = SpeedChoice | FastResting;

/** What the choices hold: the models, efforts, speeds and permission mode, and what a pick changes. */
export type ModelChoices = {
  readonly models: readonly ModelOption[];
  readonly model: string | undefined;
  readonly onModel: (model: string) => void;
  /** The chosen model's efforts; Effort stands only where it lists more than one. */
  readonly efforts: readonly PickOption[];
  readonly effort: string | undefined;
  readonly onEffort: (effort: string) => void;
  /** The chosen model's speeds, where it runs at more than one the agent may run, or Fast resting where the agent runs fast versions but the model has none; none where the agent runs no fast version. */
  readonly speed?: SpeedRowChoice | undefined;
  readonly mode?: ModeChoice | undefined;
  /** Why the last pick did not take, under the Effort and Fast section; none while none failed. */
  readonly note?: string | undefined;
};

/**
 * The models a search finds, each harness's together under its name, the
 * harnesses in the order of their best model, as the panel's menu ranks
 * them (`matchingModels`); before a search, every model not kept for one,
 * the harnesses in the order the panel's menu stands them.
 */
function byHarness(models: readonly ModelOption[], query: string) {
  const groups = new Map<ModelProvider, ModelOption[]>();

  for (const model of matchingModels(models, query)) {
    const group = groups.get(model.provider);

    if (group === undefined) groups.set(model.provider, [model]);
    else group.push(model);
  }

  return [...groups].map(([provider, found]) => ({ provider, models: found }));
}

/** The permission section's footer: why the last change did not take while it stands, told as a failure, else when a change reaches the agent. */
function modeFooter(mode: ModeChoice) {
  if (mode.note !== undefined)
    return <SectionFooter words={mode.note} tone={FOOTER_TONE.FAILURE} />;

  if (mode.footer === undefined) return undefined;

  return <SectionFooter words={mode.footer} tone={FOOTER_TONE.NOTE} />;
}

/** What the chosen model's row says under its name, as the panel's menu says it beside its check: the effort it runs at, and its speed where it runs faster than standard. */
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

/**
 * The Fast switch for a model with a fast version alone beside its standard
 * one, else Speed's picker among its speeds, as the panel's menu stands
 * Speed in Fast's place for a model with an Ultrafast version; and for a
 * model with no fast version, the switch off and dimmed with why under its
 * name, as the panel grays its Fast row out rather than leave it out.
 */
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

/** The sheet's models under one harness, each a row led by its mark at a glyph's size, scaled with the reader's text, the chosen one checked and saying its effort. */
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

/**
 * A coding agent's model, effort, Fast and permission mode, as one sheet,
 * holding what the panel's model menu holds: Effort, a row naming the
 * effort chosen whose press opens the efforts the model lists, and Fast,
 * a switch, lead it as labeled rows, so they stand in sight at half height
 * rather than past a long list; then the models the account may run, in
 * place rather than a page further, the newest of each family until the
 * system's search field in the bar's drawer reaches the rest, found and
 * ranked as the panel's menu finds them (`matchingModels`), saying "No
 * models match" in their place where it finds none, under its harness's
 * name, each led by
 * its mark and the chosen one checked in copper, saying its effort under
 * its name, as the panel's menu says it beside its check; then the
 * permission mode with each mode's hint. A pick takes as it is pressed, as
 * the panel's menu takes it, so Done only closes the sheet. Every row
 * stands on the lifted ground (`ElevatedGround`), the rows its pieces draw
 * as much as its own, so in dark none stands a shade apart; and it stands
 * on the grouped ground in a host of its own beside its screen, as every
 * ask does.
 */
export function ModelChoiceSheet(props: ModelChoiceSheetProps) {
  return (
    <ElevatedGround>
      <ModelChoiceForm {...props} />
    </ElevatedGround>
  );
}

/** The sheet itself, under its lifted ground. */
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

/**
 * The choices' sections, as the sheet and the page draw them alike: Effort
 * and Fast, then the models `query` finds under each harness's name, then
 * the permission mode.
 */
function ModelChoiceSections(props: ModelChoices & { readonly query: string }) {
  const { models, model, onModel, efforts, effort, onEffort, query } = props;
  const colors = useColors();
  const choosesEffort = efforts.length > 1;

  const hint = chosenHint(
    efforts,
    effort,
    props.speed === undefined || "resting" in props.speed ? undefined : props.speed.picked,
  );

  const groups = byHarness(models, query);

  return (
    <>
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
    </>
  );
}

/**
 * The choices themselves, under their title and the search field, with Done
 * in the bar where they stand in a sheet, which a popover, let go by a tap
 * outside it, has no need of.
 */
function ModelChoiceList(props: ModelChoices & { readonly onDone?: (() => void) | undefined }) {
  const { onDone } = props;
  const colors = useColors();
  const field = useNativeState("");
  const [query, setQuery] = useState("");

  return (
    <NavigationStack modifiers={[tint(colors.TEXT)]}>
      <Toolbar>
        <Form
          modifiers={[
            scrollContentBackground("hidden"),
            background(colors.GROUPED),
            navigationTitle(CHOICE_WORDS.MODEL),
            navigationBarTitleDisplayMode("inline"),
            searchable(field, {
              placement: "navigationBarDrawer",
              prompt: MODELS_SEARCH_PROMPT,
              onChange: setQuery,
            }),
          ]}
        >
          <ModelChoiceSections {...props} query={query} />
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

/**
 * The same choices as a page of their own, pushed inside the stack of the
 * page whose chip opens them, as a settings list pushes a picker: the
 * page's bar names it and holds the search field (`query`), so the page
 * draws only the form. Note that New agent opens them so on an iPhone
 * rather than as the sheet, because UIKit leaves New agent's full-screen
 * presentation accessibility-modal while a sheet stands over it, which kept
 * the sheet out of the accessibility tree; a page pushed inside it is part
 * of it. A pick takes as it is pressed.
 */
export function ModelChoicePage(props: ModelChoices & { readonly query: string }) {
  return (
    <SettingsForm>
      <ModelChoiceSections {...props} />
    </SettingsForm>
  );
}

/**
 * The same choices as a popover from the model chip, as a regular window's
 * pickers pop over from the control that opens them rather than rising as a
 * sheet, which on an iPad stood short in the middle of the window and cut
 * its own list. It stands as tall as its choices up to `POPOVER_SIZE`, on
 * the lifted ground, and goes on a tap outside it; a pick takes as it is
 * pressed, as the sheet's does. Note that it wraps the chip itself, which
 * stands where its caller puts it, so the popover's arrow points at it.
 */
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

/** A popover's choices, sized and grounded under its lifted ground. */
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
