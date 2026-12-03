import { signedInAccountId } from "@repo/credentials/snapshot";
import { DEFAULT_SAVE_FAILED_NOTE } from "@repo/features/agent-refusal-words";
import { modelsInWorkspace } from "@repo/features/agent-runtime-models";
import { choiceAtModel, effortFor, effortsOf } from "@repo/features/model-effort";
import { pickedModelId, readModelChoice, speedOffer, speedRead } from "@repo/features/model-search";
import type { CatalogModel, ModelChoice, ModelSpeed } from "@repo/features/models-wire";
import { DEFAULT_LIVE_VOICE } from "@repo/features/voices";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAccount,
  selectAgentDefault,
  selectAppSettingsView,
} from "@repo/host/app-state-reads";
import {
  AGENT_ENTER,
  AGENT_ENTER_TOUCH_DETAIL,
  APP_SETTING_ID,
  APP_SETTING_SCHEMA,
  type AppSettingField,
  isAgentEnter,
  isPermissionMode,
  SETTING_SECTION,
  SETTINGS_PAGE,
  type SettingSection,
  type SettingsPage,
  type SettingsRowsInput,
  settingFromOption,
  settingRowsForPage,
} from "@repo/settings";
import {
  ActionRow,
  FOOTER_TONE,
  footerToneOf,
  GLYPH,
  ListSection,
  MenuPickRow,
  PERMISSION_MODE_GLYPH,
  rejectionWords,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
  SpeedRow,
  type SpeedRowChoice,
  ToggleRow,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
import { AgentKeySections, useAgentKeyRemoval } from "../../../agent-keys/agent-keys.js";
import { appStateQuery } from "../../../host/app-state-query.js";
import { useHostActs } from "../../../host/host-provider.js";
import { effortOptions, modelOptions, useModelCatalog } from "../../../tasks/use-start.js";
import { useLatestWrites } from "../../../use-write.js";
import { useCallStands } from "../../../voice-call.js";
import { useVoiceSample } from "../../../voice-sample.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const NO_ROUNDS: ReadonlyMap<AppSettingField, number> = new Map();

const NO_MODELS: readonly CatalogModel[] = [];

const DEFAULT_WORDS = {
  SECTION: "New agents",
  MODEL: "Model",
  EFFORT: "Effort",
} as const;

const SAMPLE_WORDS = {
  PLAY: "Play the voice",
  STOP: "Stop the voice",
  ON_CALL: "Not while you're on a call.",
} as const;

const ABOUT_SEPARATOR = " · ";

const SCHEMA_GROUP = {
  VOICE: { page: SETTINGS_PAGE.AGENTS, section: SETTING_SECTION.VOICE },
  NEW_AGENTS: { page: SETTINGS_PAGE.AGENTS, section: SETTING_SECTION.NEW_AGENTS },
  PREFERENCES: { page: SETTINGS_PAGE.PREFERENCES, section: SETTING_SECTION.AGENTS },
  GENERAL: { page: SETTINGS_PAGE.PREFERENCES, section: SETTING_SECTION.GENERAL },
} as const satisfies Record<string, { page: SettingsPage; section: SettingSection }>;

const INBOX_FIELD = APP_SETTING_SCHEMA.inbox.field;

type SchemaRow = ReturnType<typeof settingRowsForPage>[number];

function modeSymbol(field: AppSettingField, token: string) {
  return field === APP_SETTING_SCHEMA.agentPermissionMode.field && isPermissionMode(token)
    ? PERMISSION_MODE_GLYPH[token]
    : undefined;
}

const selectCapabilities = (state: AppStateSnapshot) => state.run.capabilities;

export default function AgentsScreen() {
  const acts = useHostActs();
  const removal = useAgentKeyRemoval();
  const sample = useVoiceSample();
  const calling = useCallStands();
  const listed = useModelCatalog()?.models ?? NO_MODELS;
  const catalog = useMemo(() => modelsInWorkspace(listed, false), [listed]);
  const { data: current } = useQuery({ ...appStateQuery, select: selectAgentDefault });
  const { data: settings } = useQuery({ ...appStateQuery, select: selectAppSettingsView });
  const { data: capabilities = [] } = useQuery({ ...appStateQuery, select: selectCapabilities });
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const write = useLatestWrites<string, ModelChoice | undefined>(rejectionWords);
  const setting = useLatestWrites<string, string>(rejectionWords);
  const [defaultRound, setDefaultRound] = useState(0);

  const [settingRounds, setSettingRounds] =
    useState<ReadonlyMap<AppSettingField, number>>(NO_ROUNDS);

  const standard = current === undefined ? undefined : readModelChoice(catalog, current.model).base;

  const view: SettingsRowsInput | undefined =
    settings === undefined
      ? undefined
      : {
          settings,
          accountDrawn: account !== undefined && signedInAccountId(account) !== undefined,
          capabilities,
        };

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

  const storeInbox = (on: boolean) => {
    void setting
      .run(INBOX_FIELD, String(on), () =>
        acts[ACT_KIND.SETTING_UPDATE]({ field: INBOX_FIELD, value: on }).then(actionRefused),
      )
      .then((landed) => {
        if (!landed) {
          setSettingRounds((rounds) =>
            new Map(rounds).set(INBOX_FIELD, (rounds.get(INBOX_FIELD) ?? 0) + 1),
          );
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
  const voice = settings?.voice ?? DEFAULT_LIVE_VOICE;
  const newAgentRows = rowsOf(SCHEMA_GROUP.NEW_AGENTS);
  const preferenceRows = rowsOf(SCHEMA_GROUP.PREFERENCES);

  const inboxRow =
    view === undefined
      ? undefined
      : settingRowsForPage(SCHEMA_GROUP.GENERAL.page, SCHEMA_GROUP.GENERAL.section, view).find(
          (row) => row.field === INBOX_FIELD,
        );

  const refusalOf = (rows: readonly SchemaRow[], also: readonly string[] = []) =>
    [...also, ...rows.flatMap((row) => setting.refusals.get(row.field) ?? [])].join(" ") ||
    undefined;

  const detailOf = ({ entry, control }: SchemaRow) =>
    entry.id !== APP_SETTING_ID.AGENT_ENTER || control === undefined
      ? entry.detail
      : AGENT_ENTER_TOUCH_DETAIL[isAgentEnter(control.value) ? control.value : AGENT_ENTER.STEER];

  const voiceFooterOf = ({ entry, control }: SchemaRow) => {
    const picked = control?.options.find((option) => option.value === control.value);
    const about = [picked?.group, picked?.tag].filter((part) => part !== undefined);

    if (about.length === 0) return entry.detail;
    const lead = about.join(ABOUT_SEPARATOR);

    return entry.detail === undefined ? lead : `${lead}. ${entry.detail}`;
  };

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
    <>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        <SettingsForm>
          <AgentKeySections onRemove={removal.remove} />
          {voiceRows.map((row) => (
            <ListSection
              key={row.entry.id}
              footer={refusalOf([row]) ?? voiceFooterOf(row)}
              footerTone={footerToneOf(refusalOf([row]))}
            >
              {pickRow(row)}
              <ActionRow
                label={sample.playing ? SAMPLE_WORDS.STOP : SAMPLE_WORDS.PLAY}
                symbol={sample.playing ? GLYPH.STOP : GLYPH.PLAY}
                disabled={calling && !sample.playing}
                detail={calling && !sample.playing ? SAMPLE_WORDS.ON_CALL : undefined}
                onPress={() => (sample.playing ? sample.stop() : sample.play(voice))}
              />
            </ListSection>
          ))}
          {current === undefined && newAgentRows.length === 0 ? null : (
            <ListSection
              title={DEFAULT_WORDS.SECTION}
              footer={refusalOf(newAgentRows, write.said)}
              footerTone={FOOTER_TONE.FAILURE}
            >
              {current === undefined || standard === undefined ? null : (
                <Fragment key={defaultRound}>
                  <MenuPickRow
                    label={DEFAULT_WORDS.MODEL}
                    options={modelOptions(catalog)}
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
                </Fragment>
              )}
              {newAgentRows.map(pickRow)}
            </ListSection>
          )}
          {preferenceRows.map((row) => (
            <ListSection
              key={row.entry.id}
              footer={refusalOf([row]) ?? detailOf(row)}
              footerTone={footerToneOf(refusalOf([row]))}
            >
              {pickRow(row)}
            </ListSection>
          ))}
          {inboxRow === undefined || settings === undefined ? null : (
            <ListSection
              footer={refusalOf([inboxRow]) ?? inboxRow.entry.detail}
              footerTone={footerToneOf(refusalOf([inboxRow]))}
            >
              <ToggleRow
                key={settingRounds.get(INBOX_FIELD) ?? 0}
                label={inboxRow.entry.label}
                on={settings.inbox !== false}
                onChange={storeInbox}
              />
            </ListSection>
          )}
        </SettingsForm>
      </Screen>
      {removal.ask}
    </>
  );
}
