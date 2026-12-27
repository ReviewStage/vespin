import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import {
  APP_SETTING_SCHEMA,
  GITHUB_WAKE_LABEL,
  GITHUB_WAKE_LIST,
  GITHUB_WAKES_LABEL,
  type GitHubWake,
  githubWakesOffFrom,
  githubWakesOffWith,
} from "@repo/settings";
import { footerToneOf, ListSection, rejectionWords, ToggleRow } from "@repo/ui-native";
import { actionRefused } from "@repo/wire";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useLatestWrites } from "./use-write.js";

const { field } = APP_SETTING_SCHEMA.githubWakesOff;

export function GitHubWakesSection(): React.JSX.Element | null {
  const acts = useHostActs();
  const { data: settings } = useQuery({ ...appStateQuery, select: selectAppSettingsView });
  const list = useLatestWrites<string, string | undefined>(rejectionWords);
  const [round, setRound] = useState(0);

  if (settings === undefined) return null;

  const stored = settings.githubWakesOff;
  const off = githubWakesOffFrom(stored);
  const refusal = list.refusals.get(field);

  const turn = (wake: GitHubWake, on: boolean) => {
    const value = githubWakesOffWith(list.newest(field, stored), wake, on);

    void list
      .run(field, value, () => acts[ACT_KIND.SETTING_UPDATE]({ field, value }).then(actionRefused))
      .then((landed) => {
        if (!landed) setRound((last) => last + 1);
      });
  };

  return (
    <ListSection title={GITHUB_WAKES_LABEL} footer={refusal} footerTone={footerToneOf(refusal)}>
      {GITHUB_WAKE_LIST.map((wake) => (
        <ToggleRow
          key={`${wake}-${round}`}
          label={GITHUB_WAKE_LABEL[wake]}
          on={!off.includes(wake)}
          onChange={(on) => turn(wake, on)}
          testId={`github-wake-${wake}`}
        />
      ))}
    </ListSection>
  );
}
