import { workspaceKeysShown } from "@repo/features/agent-credentials-model";
import { DEFAULT_SAVE_FAILED_NOTE } from "@repo/features/agent-refusal-words";
import { CONTEXT_WINDOW } from "@repo/features/agent-wire";
import {
  CONTEXT_WORD,
  choiceAtModel,
  choiceOn,
  contextWindowsOf,
  effortFor,
  effortsOf,
  longWindowNote,
  windowLabel,
  windowOf,
  withoutPersistent,
} from "@repo/features/model-effort";
import {
  pickedModelId,
  readModelChoice,
  speedOffer,
  speedRead,
  unlistedModel,
} from "@repo/features/model-search";
import type { CatalogModel, ModelChoice, ModelSpeed } from "@repo/features/models-wire";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import { ACT_KIND } from "@repo/host/acts";
import { selectAgentDefault } from "@repo/host/app-state-reads";
import {
  AGENT_ENTER,
  AGENT_ENTER_TOUCH_DETAIL,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  isAgentEnter,
  isPermissionMode,
  isWorkingStyle,
  SETTING_SECTION,
  SETTINGS_PAGE,
  type SettingSection,
  type SettingsPage,
  settingFromOption,
  settingRowsForPage,
} from "@repo/settings";
import { SECTION, SETTINGS_SECTIONS } from "@repo/settings/settings-sections";
import { PLANS_AND_KEYS_TITLE, SETTINGS_SCOPE_HEADING } from "@repo/settings/settings-views";
import {
  ActionRow,
  CHOICE_MARK,
  footerToneOf,
  GLYPH,
  ListSection,
  MenuPickRow,
  PERMISSION_MODE_GLYPH,
  type PickOption,
  PUSH_ROW_GOES,
  PushRow,
  rejectionWords,
  SCREEN_GROUND,
  Screen,
  SECTION_LOOK,
  SettingsForm,
  SpeedRow,
  type SpeedRowChoice,
  WORKING_STYLE_GLYPH,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";

import { useRouter } from "expo-router";
import { Fragment, useMemo, useState } from "react";
import { useAgentKeys } from "../../../agent-keys/agent-keys.js";
import { useHostActs } from "../../../host/host-provider.js";
import { useAppState } from "../../../host/use-app-state.js";
import { SETTINGS_ROUTE } from "../../../settings-button.js";
import { useSettingsRowsInput } from "../../../settings-rows-input.js";
import { useTasksWorkspace } from "../../../tasks/tasks-workspace.js";
import { effortOptions, modelOptions, useModelCatalog } from "../../../tasks/use-start.js";
import { useLatestWrites } from "../../../use-write.js";
import { useCallStands } from "../../../voice-call.js";
import { useVoiceSample } from "../../../voice-sample.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const NO_ROUNDS: ReadonlyMap<AppSettingField, number> = new Map();

const NO_MODELS: readonly CatalogModel[] = [];

const DEFAULT_WORDS = {
  MANAGERS: "Managers",
  VOICE: "Voice",
  MODEL: "Model",
  EFFORT: "Effort",
} as const;

const SAMPLE_WORDS = {
  PLAY: "Play the voice",
  STOP: "Stop the voice",
  ON_CALL: "Not while you're on a call.",
} as const;

const SCHEMA_GROUP = {
  VOICE: { page: SETTINGS_PAGE.AGENTS, section: SETTING_SECTION.VOICE },
  MANAGERS: { page: SETTINGS_PAGE.AGENTS, section: SETTING_SECTION.MANAGERS },
  PREFERENCES: { page: SETTINGS_PAGE.AGENTS, section: SETTING_SECTION.AGENT_PREFERENCES },
} as const satisfies Record<string, { page: SettingsPage; section: SettingSection }>;

type SchemaRow = ReturnType<typeof settingRowsForPage>[number];

function modeSymbol(field: AppSettingField, token: string) {
  if (field === APP_SETTING_SCHEMA.agentPermissionMode.field && isPermissionMode(token)) {
    return PERMISSION_MODE_GLYPH[token];
  }

  if (field === APP_SETTING_SCHEMA.workingStyle.field && isWorkingStyle(token)) {
    return WORKING_STYLE_GLYPH[token];
  }

  return undefined;
}

function defaultModelOptions(
  catalog: readonly CatalogModel[],
  saved: string,
): readonly PickOption[] {
  const options = modelOptions(catalog);
  const unlisted = unlistedModel(catalog, saved);

  if (unlisted === undefined) return options;
  const { id, label, provider } = unlisted;

  return [
    ...options,
    {
      id,
      label,
      ...(provider === undefined ? undefined : { lead: { kind: CHOICE_MARK.HARNESS, provider } }),
    },
  ];
}

function followsUp({ field }: SchemaRow): boolean {
  return field === APP_SETTING_SCHEMA.agentEnter.field;
}

function touchDetailOf({ entry, control }: SchemaRow): string | undefined {
  return control === undefined
    ? entry.detail
    : AGENT_ENTER_TOUCH_DETAIL[isAgentEnter(control.value) ? control.value : AGENT_ENTER.STEER];
}

export default function AgentsScreen() {
  const acts = useHostActs();
  const router = useRouter();
  const sample = useVoiceSample();
  const calling = useCallStands();
  const listed = useModelCatalog()?.models ?? NO_MODELS;
  const catalog = useMemo(() => withoutPersistent(listed), [listed]);

  const workspace = useTasksWorkspace();
  const preferencesWorkspace = workspace?.id;
  const { answer: keys } = useAgentKeys();

  const current = useAppState(selectAgentDefault(preferencesWorkspace));

  const view = useSettingsRowsInput();
  const write = useLatestWrites<string, ModelChoice | undefined>(rejectionWords);
  const setting = useLatestWrites<string, string>(rejectionWords);
  const [defaultRound, setDefaultRound] = useState(0);

  const [settingRounds, setSettingRounds] =
    useState<ReadonlyMap<AppSettingField, number>>(NO_ROUNDS);

  const standard = current === undefined ? undefined : readModelChoice(catalog, current.model).base;

  const windows = current === undefined ? undefined : contextWindowsOf(catalog, current.model);

  const latest = (): ModelChoice | undefined =>
    write.newest(ACT_KIND.AGENTS_DEFAULT_WRITE, current);

  const choose = (choice: ModelChoice | undefined) => {
    if (choice === undefined) {
      setDefaultRound((round) => round + 1);

      return;
    }

    void write
      .run(ACT_KIND.AGENTS_DEFAULT_WRITE, choice, () =>
        acts[ACT_KIND.AGENTS_DEFAULT_WRITE](choice).then((answer) =>
          "failure" in answer ? DEFAULT_SAVE_FAILED_NOTE : undefined,
        ),
      )
      .then((landed) => {
        if (!landed) setDefaultRound((round) => round + 1);
      });
  };

  const atSpeed = (next: ModelSpeed) => {
    const now = latest();
    const nowOffer = now === undefined ? undefined : speedOffer(catalog, now.model);

    if (now === undefined || nowOffer === undefined || nowOffer.speed === next) return;
    choose(choiceAtModel(catalog, nowOffer.idAt(next), now));
  };

  const read = current === undefined ? undefined : speedRead(catalog, current.model);

  const speedRow: SpeedRowChoice | undefined =
    read === undefined || "resting" in read
      ? read
      : { speeds: read.speeds, picked: read.speed, onPick: atSpeed };

  const store = (field: AppSettingField, token: string) => {
    if (view === undefined) return;
    const value = settingFromOption(field, token, view);
    void setting
      .run(field, token, () => acts[ACT_KIND.SETTING_UPDATE]({ field, value }).then(actionRefused))
      .then((landed) => {
        if (!landed) {
          setSettingRounds((rounds) => new Map(rounds).set(field, (rounds.get(field) ?? 0) + 1));
        }
      });
  };

  const rowsOf = (group: (typeof SCHEMA_GROUP)[keyof typeof SCHEMA_GROUP]): readonly SchemaRow[] =>
    view === undefined
      ? []
      : settingRowsForPage(group.page, group.section, view).filter(
          (row) => row.control !== undefined,
        );

  const voiceRows = rowsOf(SCHEMA_GROUP.VOICE);
  const voice = view?.settings.voice ?? DEFAULT_LIVE_VOICE;
  const managerRows = rowsOf(SCHEMA_GROUP.MANAGERS);
  const preferenceGroup = rowsOf(SCHEMA_GROUP.PREFERENCES);
  const followUpRows = preferenceGroup.filter(followsUp);
  const preferenceRows = preferenceGroup.filter((row) => !followsUp(row));

  const refusalOf = (rows: readonly SchemaRow[], also: readonly string[] = []) =>
    [...also, ...rows.flatMap((row) => setting.refusals.get(row.field) ?? [])].join(" ") ||
    undefined;

  const pickRow = ({ field, entry, control }: SchemaRow) =>
    control === undefined ? null : (
      <Fragment key={entry.id}>
        <MenuPickRow
          key={settingRounds.get(field) ?? 0}
          label={entry.label}
          options={control.options.map((option) => ({
            id: option.value,
            label: option.label,
            symbol: modeSymbol(field, option.value),
          }))}
          picked={control.value}
          onPick={(token) => {
            if (token !== setting.newest(field, control.value)) store(field, token);
          }}
        />
      </Fragment>
    );

  return (
    <Screen ground={SCREEN_GROUND.GROUPED}>
      <SettingsForm>
        {current === undefined && preferenceRows.length === 0 ? null : (
          <ListSection
            title={SETTINGS_SCOPE_HEADING.YOU}
            look={SECTION_LOOK.GROUP}
            footer={
              refusalOf(preferenceRows, write.said) ??
              (windows === undefined ? undefined : longWindowNote(windows))
            }
            footerTone={footerToneOf(refusalOf(preferenceRows, write.said))}
          >
            {current === undefined || standard === undefined ? null : (
              <Fragment key={defaultRound}>
                <MenuPickRow
                  label={DEFAULT_WORDS.MODEL}
                  options={defaultModelOptions(catalog, standard)}
                  picked={standard}
                  onPick={(id) => {
                    const now = latest();

                    if (now !== undefined && id !== readModelChoice(catalog, now.model).base) {
                      choose(choiceAtModel(catalog, pickedModelId(catalog, id, now.model), now));
                    }
                  }}
                />
                {effortOptions(catalog, current.model).length <= 1 ? null : (
                  <MenuPickRow
                    label={DEFAULT_WORDS.EFFORT}
                    options={effortOptions(catalog, current.model)}
                    picked={current.effort}
                    onPick={(effort) => {
                      const now = latest();

                      if (now === undefined) return;
                      const fitted = effortFor(effortsOf(catalog, now.model), effort);

                      if (fitted === undefined || fitted === now.effort) return;
                      choose({
                        model: now.model,
                        effort: fitted,
                        ...(now.contextWindow === undefined
                          ? undefined
                          : { contextWindow: now.contextWindow }),
                      });
                    }}
                  />
                )}
                {speedRow === undefined ? null : <SpeedRow speed={speedRow} />}
                {windows === undefined ? null : (
                  <MenuPickRow
                    label={CONTEXT_WORD}
                    options={[
                      {
                        id: CONTEXT_WINDOW.STANDARD,
                        label: windowLabel(windows.standardTokens),
                      },
                      { id: CONTEXT_WINDOW.LONG, label: windowLabel(windows.longTokens) },
                    ]}
                    picked={windowOf(catalog, current)}
                    onPick={(id) => {
                      const now = latest();

                      if (now === undefined || id === windowOf(catalog, now)) return;
                      choose(
                        choiceOn(
                          catalog,
                          now,
                          id === CONTEXT_WINDOW.STANDARD
                            ? CONTEXT_WINDOW.STANDARD
                            : CONTEXT_WINDOW.LONG,
                        ),
                      );
                    }}
                  />
                )}
              </Fragment>
            )}
            {preferenceRows.map(pickRow)}
          </ListSection>
        )}
        {followUpRows.map((row) => (
          <ListSection
            key={row.entry.id}
            footer={refusalOf([row]) ?? touchDetailOf(row)}
            footerTone={footerToneOf(refusalOf([row]))}
          >
            {pickRow(row)}
          </ListSection>
        ))}
        <ListSection>
          <PushRow
            label={PLANS_AND_KEYS_TITLE}
            goes={PUSH_ROW_GOES.PAGE}
            onPress={() => router.push(SETTINGS_ROUTE.PLANS_AND_KEYS)}
            testId="settings-plans-and-keys"
          />
        </ListSection>
        {voiceRows.map((row) => (
          <ListSection key={row.entry.id} title={DEFAULT_WORDS.VOICE}>
            <PushRow
              label={row.entry.label}
              detail={row.control?.options.find(({ value }) => value === row.control?.value)?.label}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.VOICE)}
              testId="settings-voice"
            />
            <ActionRow
              label={sample.playing ? SAMPLE_WORDS.STOP : SAMPLE_WORDS.PLAY}
              symbol={sample.playing ? GLYPH.STOP : GLYPH.PLAY}
              disabled={calling && !sample.playing}
              detail={calling && !sample.playing ? SAMPLE_WORDS.ON_CALL : undefined}
              onPress={() => (sample.playing ? sample.stop() : sample.play(voice))}
            />
          </ListSection>
        ))}
        {managerRows.length === 0 ? null : (
          <ListSection
            title={DEFAULT_WORDS.MANAGERS}
            footer={refusalOf(managerRows)}
            footerTone={footerToneOf(refusalOf(managerRows))}
          >
            {managerRows.map(pickRow)}
          </ListSection>
        )}
        {workspace !== undefined && workspaceKeysShown(workspace, keys?.workspaceKeys ?? []) ? (
          <ListSection title={SETTINGS_SCOPE_HEADING.WORKSPACE} look={SECTION_LOOK.GROUP}>
            <PushRow
              label={SETTINGS_SECTIONS[SECTION.WORKSPACE_API_KEYS].head}
              goes={PUSH_ROW_GOES.PAGE}
              onPress={() => router.push(SETTINGS_ROUTE.WORKSPACE_API_KEYS)}
              testId="settings-workspace-api-keys"
            />
          </ListSection>
        ) : null}
      </SettingsForm>
    </Screen>
  );
}
