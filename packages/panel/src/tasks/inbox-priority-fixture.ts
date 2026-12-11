export const PRIORITY_TIER = {
  NOW: "now",
  NEXT: "next",
  LATER: "later",
} as const;

export type PriorityTier = (typeof PRIORITY_TIER)[keyof typeof PRIORITY_TIER];

export const PRIORITY_PLACE = {
  TASK: "task",
  PULL_REQUEST: "pull-request",
  MANAGER: "manager",
} as const;

export type PriorityPlace = (typeof PRIORITY_PLACE)[keyof typeof PRIORITY_PLACE];

export interface PriorityPart {
  readonly id: string;
  readonly words: string;
  readonly act: string;
}

export interface PriorityAsk {
  readonly id: string;
  readonly tier: PriorityTier;
  readonly place: string;
  readonly placeKind: PriorityPlace;
  readonly title: string;
  readonly from: string;
  readonly ago: string;
  readonly minutesAgo: number;
  readonly reason: string;
  readonly why: string;
  readonly question: string;
  readonly options: readonly string[];
  readonly parts: readonly PriorityPart[];
  readonly bundleAct: string | undefined;
}

function ask(fields: Omit<PriorityAsk, "parts" | "bundleAct"> & Partial<PriorityAsk>): PriorityAsk {
  return { parts: [], bundleAct: undefined, ...fields };
}

export const PRIORITY_ASKS: readonly PriorityAsk[] = [
  ask({
    id: "release-094",
    tier: PRIORITY_TIER.NOW,
    place: "Ship 0.94",
    placeKind: PRIORITY_PLACE.TASK,
    title: "Tag and publish v0.94.0?",
    from: "Release",
    ago: "6m",
    minutesAgo: 6,
    reason: "Unblocks release",
    why: "Three PRs and the TestFlight build wait on this tag, and Eastern business hours end in 3 hours.",
    question:
      "Release notes are drafted and CI is green on main. Tag v0.94.0 and publish the DMG and the update manifest?",
    options: ["Publish now", "Hold until Monday"],
  }),
  ask({
    id: "turn-state-migration",
    tier: PRIORITY_TIER.NOW,
    place: "Move turn state to Postgres 17",
    placeKind: PRIORITY_PLACE.TASK,
    title: "Drop the legacy turns_v1 table?",
    from: "Database",
    ago: "22m",
    minutesAgo: 22,
    reason: "Blocking 3 PRs",
    why: "#14301, #14306 and #14310 are stacked on this migration and can't merge until it lands.",
    question:
      "The backfill finished and row counts match. The last step drops turns_v1, which can't be undone. Go ahead?",
    options: ["Drop it", "Keep it for a week"],
  }),
  ask({
    id: "slack-edits",
    tier: PRIORITY_TIER.NOW,
    place: "Slack mirror",
    placeKind: PRIORITY_PLACE.TASK,
    title: "Mirror edits to Slack?",
    from: "Slack mirror",
    ago: "41m",
    minutesAgo: 41,
    reason: "Quick 2s yes/no",
    why: "One tap, and the agent finishes the PR on its own after that.",
    question: "When a member edits a mirrored message here, should Slack's copy be edited too?",
    options: ["Yes, mirror edits", "No, keep Slack as posted"],
  }),
  ask({
    id: "merge-bundle",
    tier: PRIORITY_TIER.NEXT,
    place: "Inbox prototypes",
    placeKind: PRIORITY_PLACE.PULL_REQUEST,
    title: "3 pull requests ready to merge",
    from: "Chief of Staff",
    ago: "1h",
    minutesAgo: 58,
    reason: "Same call, 3 times",
    why: "Each one is green with an approving review. Bundled so you decide once.",
    question: "These are green and approved. Merge them one by one or all at once.",
    options: [],
    parts: [
      { id: "pr-14290", words: "#14290 Keep the composer's focus when an ask lands", act: "Merge" },
      { id: "pr-14298", words: "#14298 Show the sandbox desktop tab", act: "Merge" },
      { id: "pr-14302", words: "#14302 Compile-time Manager tool coverage", act: "Merge" },
    ],
    bundleAct: "Merge all 3",
  }),
  ask({
    id: "pricing-headline",
    tier: PRIORITY_TIER.NEXT,
    place: "Pricing page",
    placeKind: PRIORITY_PLACE.TASK,
    title: "Pick the pricing headline",
    from: "Marketing site",
    ago: "2h",
    minutesAgo: 126,
    reason: "Launch copy due Tue",
    why: "The page ships with Tuesday's launch post, and design needs a day after you pick.",
    question: "Three headlines tested with five design partners. Which one goes on the page?",
    options: [
      "Work through a task with agents",
      "Your agents, one inbox",
      "Ship the plan, not the prompts",
    ],
  }),
  ask({
    id: "ipad-sidebar",
    tier: PRIORITY_TIER.NEXT,
    place: "iPad split view",
    placeKind: PRIORITY_PLACE.TASK,
    title: "System sidebar can't collapse to icons",
    from: "iOS",
    ago: "3h",
    minutesAgo: 190,
    reason: "Design call only you can make",
    why: "It's a product call, so CoS can't take it, and the iOS agent is idle until you answer.",
    question:
      "UISplitViewController has no icon-only state. Keep the system sidebar as it is, or drop the collapse?",
    options: ["Keep the system sidebar", "Drop the collapse"],
  }),
  ask({
    id: "dependabot",
    tier: PRIORITY_TIER.LATER,
    place: "Dependencies",
    placeKind: PRIORITY_PLACE.PULL_REQUEST,
    title: "4 minor dependency bumps",
    from: "Chief of Staff",
    ago: "5h",
    minutesAgo: 300,
    reason: "Low risk, batch weekly",
    why: "All patch or minor bumps with green CI. CoS batches these into Friday's review.",
    question: "Four bumps are green. Approve them together?",
    options: [],
    parts: [
      { id: "dep-effect", words: "effect 3.19.4 → 3.19.6", act: "Approve" },
      { id: "dep-vite", words: "vite 7.2.1 → 7.2.3", act: "Approve" },
      { id: "dep-oxlint", words: "oxlint 1.31.0 → 1.32.0", act: "Approve" },
      { id: "dep-sentry", words: "@sentry/react 10.4.0 → 10.5.0", act: "Approve" },
    ],
    bundleAct: "Approve all 4",
  }),
  ask({
    id: "later-rename",
    tier: PRIORITY_TIER.LATER,
    place: "Inbox",
    placeKind: PRIORITY_PLACE.MANAGER,
    title: "Rename Later to Snoozed?",
    from: "Product",
    ago: "1d",
    minutesAgo: 1400,
    reason: "Can wait until Friday",
    why: "Nothing depends on the name yet; CoS will raise it again at Friday's review.",
    question: "Two testers read Later as a to-do list. Rename the view to Snoozed?",
    options: ["Rename to Snoozed", "Keep Later"],
  }),
];

export const ARRIVING_ASK: PriorityAsk = ask({
  id: "sweep-errors",
  tier: PRIORITY_TIER.NOW,
  place: "Production",
  placeKind: PRIORITY_PLACE.MANAGER,
  title: "Error spike in the scheduled sweep",
  from: "On-call",
  ago: "now",
  minutesAgo: 0,
  reason: "Production incident",
  why: "Errors in the sweep went from 0 to 140 a minute after the last deploy; turns may stall.",
  question: "The last deploy looks like the cause. Roll back production to the previous build?",
  options: ["Roll back", "Let On-call keep digging"],
});
