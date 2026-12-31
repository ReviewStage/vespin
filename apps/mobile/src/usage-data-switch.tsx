import { ACT_UNREACHED_WORDS, loadingWords } from "@repo/features/words";
import { ACT_KIND } from "@repo/host/acts";
import { selectAppSettingsView } from "@repo/host/app-state-reads";
import { APP_SETTING_SCHEMA } from "@repo/settings";
import { LoadingRow, type RowGround, ToggleRow, useAsyncAction } from "@repo/ui-native";
import { actionRefused } from "@repo/wire";

import { type ReactNode, useState } from "react";
import { useHostActs } from "./host/host-provider.js";
import { useAppState } from "./host/use-app-state.js";
import { useWrite } from "./use-write.js";

const USAGE_DATA_LABEL = "Share usage data";

type Said = { words?: string };

export interface UsageDataSwitch {
  readonly row: ReactNode;
  readonly refusal: string | undefined;
}

export function useUsageDataSwitch(loadingGround: RowGround | undefined): UsageDataSwitch {
  const acts = useHostActs();
  const write = useWrite();
  const settings = useAppState(selectAppSettingsView);
  const usage = useAsyncAction(() => ACT_UNREACHED_WORDS);
  const [round, setRound] = useState(0);

  const turn = (on: boolean) =>
    void usage
      .run(() => {
        const said: Said = {};

        return write(
          () =>
            acts[ACT_KIND.SETTING_UPDATE]({ field: APP_SETTING_SCHEMA.usageData.field, value: on }),
          {
            refused: actionRefused,
            inPlace: (words) => {
              said.words = words;
            },
          },
        ).then(() => said.words);
      })
      .then((landed) => {
        if (!landed) setRound((last) => last + 1);
      });

  const row =
    settings === undefined ? (
      <LoadingRow words={loadingWords("your settings")} ground={loadingGround} />
    ) : (
      <ToggleRow
        key={round}
        label={USAGE_DATA_LABEL}
        on={settings.usageData === true}
        onChange={turn}
      />
    );

  return { row, refusal: usage.refusal };
}
