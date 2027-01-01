import type { AppStateStatus } from "react-native";

const KEPT_STATES = ["active", "inactive", "background"] as const;

type KeptState = (typeof KEPT_STATES)[number];

export interface AppStateCrumb {
  readonly category: "app.lifecycle";
  readonly level: "info";
  readonly message: KeptState;
}

export function appStateCrumbs(
  first: string | null | undefined,
  keep: (crumb: AppStateCrumb) => void,
): (state: AppStateStatus) => void {
  let last = first;

  return (state) => {
    const kept = KEPT_STATES.find((known) => known === state);

    if (kept === undefined || kept === last) return;
    last = kept;
    keep({ category: "app.lifecycle", level: "info", message: kept });
  };
}
