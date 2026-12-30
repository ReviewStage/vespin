import {
  HOST_DATA_BASELINE,
  type HostDataBaseline,
  readHostDataBaseline,
} from "../shared/host-data-guard.ts";
import { grownSinceBase } from "./base-file.ts";
import type { RepositoryGuard } from "./guard.ts";

const RATCHETS: Readonly<Record<HostDataBaseline, { counted: string; remedy: string }>> = {
  [HOST_DATA_BASELINE.UI_DATA]: {
    counted: "hand-written read(s) or write(s)",
    remedy: "read through a live read and write through a declaredWrite in @repo/host instead",
  },
  [HOST_DATA_BASELINE.UI_OVERLAY]: {
    counted: "UI-layer overlay(s) or draft(s)",
    remedy: "write through a declaredWrite, and keep the draft, in @repo/host instead",
  },
  [HOST_DATA_BASELINE.WHOLE_ON_MOVE]: {
    counted: "WHOLE_ON_MOVE read(s)",
    remedy: "give the read a delta of the rows that moved instead",
  },
  [HOST_DATA_BASELINE.NATIVE_BRIDGE]: {
    counted: "SwiftUI list or container bridge(s)",
    remedy: "draw the list with FlashList and React Native rows instead",
  },
};

async function grownProblems(root: string): Promise<readonly string[]> {
  return Object.values(HOST_DATA_BASELINE).flatMap((name) =>
    grownSinceBase(root, readHostDataBaseline(name), {
      variable: "HOST_DATA_BASELINE_BASE",
      name,
      ...RATCHETS[name],
    }),
  );
}

export const hostDataBaselinesShrinkGuard: RepositoryGuard = {
  holds: "the host data baselines only shrink against the commit they build on",
  problems: grownProblems,
};
