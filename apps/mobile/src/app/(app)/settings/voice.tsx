import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_SCHEMA,
  NO_OPTIONS_MATCH,
  SETTING_SECTION,
  SETTINGS_PAGE,
  settingFromOption,
  settingOptionGroups,
  settingRowsForPage,
} from "@repo/settings";
import {
  EmptyState,
  GLYPH,
  ListSection,
  PickRows,
  SCREEN_GROUND,
  Screen,
  SettingsForm,
} from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { Stack } from "expo-router";
import { useState } from "react";
import { useHostActs } from "../../../host/host-provider.js";
import { useSettingsRowsInput } from "../../../settings-rows-input.js";
import { useWrite, WRITE_SUBJECT } from "../../../use-write.js";
import { useCallStands } from "../../../voice-call.js";
import { useVoiceSample } from "../../../voice-sample.js";

export { ScreenBoundary as ErrorBoundary } from "../../../screen-boundary.js";

const FIELD = APP_SETTING_SCHEMA.voice.field;

export default function VoiceScreen() {
  const acts = useHostActs();
  const write = useWrite();
  const view = useSettingsRowsInput();
  const playSample = useVoiceSample();
  const calling = useCallStands();
  const [query, setQuery] = useState("");

  if (view === undefined) return null;

  const row = settingRowsForPage(SETTINGS_PAGE.AGENTS, SETTING_SECTION.VOICE, view).find(
    ({ field }) => field === FIELD,
  );

  const control = row?.control;

  if (row === undefined || control === undefined) return null;

  const groups = settingOptionGroups(control.options, query);

  const pick = (token: string) => {
    const value = settingFromOption(FIELD, token, view);

    if (value !== undefined && !calling) playSample(value);
    void write(() => acts[ACT_KIND.SETTING_UPDATE]({ field: FIELD, value }), {
      refused: actionRefused,
      retry: true,
      subject: { kind: WRITE_SUBJECT.SETTING, id: FIELD },
    });
  };

  return (
    <>
      <Stack.Screen options={{ title: row.entry.label }}>
        <Stack.SearchBar
          placeholder={control.search}
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery("")}
        />
      </Stack.Screen>
      <Screen ground={SCREEN_GROUND.GROUPED}>
        {groups.length === 0 ? (
          <EmptyState title={NO_OPTIONS_MATCH} symbol={GLYPH.SEARCH} />
        ) : (
          <SettingsForm>
            {groups.map(({ title, options }) => (
              <ListSection key={title ?? ""} title={title}>
                <PickRows
                  options={options.map((option) => ({
                    id: option.value,
                    label: option.label,
                    hint: option.tag,
                  }))}
                  picked={control.value}
                  onPick={pick}
                />
              </ListSection>
            ))}
          </SettingsForm>
        )}
      </Screen>
    </>
  );
}
