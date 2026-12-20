import { DEFAULT_LIVE_VOICE, type LiveVoice } from "@repo/features/voices";
import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  SETTINGS_PAGE as SCHEMA_SETTINGS_PAGE,
  SETTING_SECTION,
  type SettingsRowsInput,
  settingRowsForPage,
  voiceSamplePath,
} from "@repo/settings";
import { IconButton, SettingsSection, Tooltip } from "@repo/ui";
import { GLYPH, PlayIcon } from "@repo/ui/icons";
import { useSamplePlayer } from "./sample-player.js";
import { SchemaSettingRows } from "./schema-rows.js";
import { SECTION, settingsSectionHead } from "./settings-sections.js";

const SAMPLE = {
  PLAY: "Play the voice",
  STOP: "Stop the voice",
} as const;

function PlayVoice({ voice }: { voice: LiveVoice }): React.JSX.Element {
  const sample = useSamplePlayer();
  const label = sample.playing ? SAMPLE.STOP : SAMPLE.PLAY;

  return (
    <Tooltip label={label}>
      <IconButton
        icon={sample.playing ? <GLYPH.STOP /> : <PlayIcon />}
        label={label}
        onClick={() => (sample.playing ? sample.stop() : sample.play(voiceSamplePath(voice)))}
      />
    </Tooltip>
  );
}

export function VoiceSection({ view }: { view: SettingsRowsInput }): React.JSX.Element | null {
  const voice = view.settings.voice ?? DEFAULT_LIVE_VOICE;

  const actions = (field: AppSettingField) =>
    field === APP_SETTING_SCHEMA.voice.field ? <PlayVoice voice={voice} /> : undefined;

  if (settingRowsForPage(SCHEMA_SETTINGS_PAGE.AGENTS, SETTING_SECTION.VOICE, view).length === 0) {
    return null;
  }

  return (
    <SettingsSection {...settingsSectionHead(SECTION.VOICE)}>
      <SchemaSettingRows
        page={SCHEMA_SETTINGS_PAGE.AGENTS}
        section={SETTING_SECTION.VOICE}
        view={view}
        actions={actions}
      />
    </SettingsSection>
  );
}
