// rig-pr-mockup.ts -- RIG ONLY, never merged: which batch 2 design proposal the pull request page draws, as `-mockup <id>` names it, so the Mac queue shoots each proposal from one build.

import { Settings } from "react-native";

/** The proposals the rig draws, by the id a launch names. */
export const PR_MOCKUP = {
  NONE: "none",
  /** "3/14 viewed" on Files changed and "1/3 viewed" on Chapters, as the panel's tabs count them. */
  VIEWED: "viewed",
  /** The member's pending review in the Review menu: its count, publishing it, Discard. */
  PENDING: "pending",
  /** New commits since the member's last review, on the Files changed row. */
  NEW_COMMITS: "newcommits",
} as const;

export type PrMockup = (typeof PR_MOCKUP)[keyof typeof PR_MOCKUP];

/** The proposal this launch draws; none where no `-mockup` names one. */
export function prMockup(): PrMockup {
  const named: unknown = Settings.get("mockup");

  return Object.values(PR_MOCKUP).find((each) => each === named) ?? PR_MOCKUP.NONE;
}
