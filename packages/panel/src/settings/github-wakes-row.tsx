import {
  APP_SETTING_SCHEMA,
  type AppSettingField,
  GITHUB_WAKE,
  GITHUB_WAKE_LIST,
  GITHUB_WAKES_LABEL,
  type GitHubWake,
  githubWakesOffFrom,
  githubWakesOffWith,
  isGitHubWakesOffJson,
  type SettingsRowsInput,
} from "@repo/settings";
import { SETTINGS_SEARCH_ROW, searchAnchorProps } from "@repo/settings/settings-anchors";
import { SETTINGS_ROW_INDENT, SettingsRow, SettingsRowsFold } from "@repo/ui";
import { ReplayWords } from "@repo/ui/session-replay-marks";
import type { UnparsedWireValue } from "@repo/wire";
import { useSettingRowWrite, useSettledWrite } from "./row-write.js";
import { SwitchRow } from "./switch-row.js";

const WAKE_LABEL = {
  [GITHUB_WAKE.REVIEW]: "Reviews",
  [GITHUB_WAKE.COMMENT]: "Comments",
  [GITHUB_WAKE.CHECK_FAILED]: "Failed checks",
  [GITHUB_WAKE.CHECKS_FINISHED]: "Finished checks",
  [GITHUB_WAKE.DEQUEUED]: "Merge queue removals",
  [GITHUB_WAKE.CLOSED]: "Merges and closes",
} as const satisfies Record<GitHubWake, string>;

function storedList(value: UnparsedWireValue): string | undefined {
  return isGitHubWakesOffJson(value) ? value : undefined;
}

function offWords(off: number): string | undefined {
  return off === 0 ? undefined : `${off} off`;
}

export function GitHubWakesRow({ view }: { view: SettingsRowsInput }): React.JSX.Element {
  const stored = storedList(view.settings.githubWakesOff);

  const write = useSettingRowWrite<AppSettingField, string>(
    APP_SETTING_SCHEMA.githubWakesOff.field,
    (list) => list,
    (value) => storedList(value) ?? "",
    true,
  );

  const latest = write.ahead?.value ?? stored;
  const off = githubWakesOffFrom(latest);
  useSettledWrite(write, stored);

  return (
    <SettingsRowsFold
      label={GITHUB_WAKES_LABEL}
      head={(chevron) => (
        <div {...searchAnchorProps(SETTINGS_SEARCH_ROW.GITHUB_WAKES)}>
          <SettingsRow
            label={<ReplayWords unmasked>{GITHUB_WAKES_LABEL}</ReplayWords>}
            description={offWords(off.length)}
            end={() => chevron}
          />
        </div>
      )}
      rows={GITHUB_WAKE_LIST.map((wake) => (
        <SwitchRow
          key={wake}
          label={WAKE_LABEL[wake]}
          labelReplayUnmasked
          indent={SETTINGS_ROW_INDENT.MARK}
          checked={!off.includes(wake)}
          onChange={(on) => write.run(githubWakesOffWith(latest, wake, on))}
        />
      ))}
    />
  );
}
