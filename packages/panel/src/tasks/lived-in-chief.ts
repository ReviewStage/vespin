import type { InboxSpec } from "./lived-in-stories.js";

export interface ChiefExchange {
  readonly key: string;
  readonly ask: string;
  readonly answer: string;
  readonly opens?: InboxSpec;
}

export const LIVED_IN_CHIEF_ROLLUP = "rollup";

export const LIVED_IN_CHIEF_MERGEABLE = "mergeable";

export const LIVED_IN_CHIEF_EXCHANGES: readonly ChiefExchange[] = [
  {
    key: LIVED_IN_CHIEF_ROLLUP,
    ask: "Hey, can you tell me what all my Managers are working on?",
    answer: "",
  },
  {
    key: LIVED_IN_CHIEF_MERGEABLE,
    ask: "Is there anything we can merge right now?",
    answer:
      "18 of your open PRs could merge now, and none has auto-merge on. I'd ask each PR's agent first whether it's holding on purpose, then arm the rest. The ask is in your Inbox; I haven't touched any PRs yet.",
    opens: {
      title: "Arm auto-merge on your 18 mergeable PRs?",
      thread: [
        {
          ago: 64 * 60_000,
          text: "18 of your open PRs pass CI and could merge now, and none has auto-merge on. Some agents may be holding theirs on purpose, for a review or device screenshots.",
          options: ["Check with their agents first", "Arm all 18"],
          recommended: "Check with their agents first",
        },
      ],
    },
  },
  {
    key: "prs-a-week",
    ask: "How many PRs are we shipping a week?",
    answer:
      "About 1,000 a week lately: 1,027 the week of Nov 16 and 1,002 last week. Last week about half were yours and most of the rest Marcus's; the agent bot opened a few dozen.",
  },
  {
    key: "ci-time",
    ask: "How long does CI take on average?",
    answer:
      "About 5 minutes. A passing run averages 4.8 minutes, and 9 in 10 finish within 6. CodeQL runs beside it and takes about 8, so that's closer to how long a PR waits for green.",
  },
  {
    key: "babysit",
    ask: "Address the review comment on #15196 and push the fix. Then babysit it",
    answer:
      "Pushed the fix for the review comment on #15196 and resolved its thread. Auto-merge is on, and CI is running on the new commit. I'll check back every 10 minutes and only tell you if something breaks.",
  },
  {
    key: "last-merge",
    ask: "What was the last PR that merged and when?",
    answer:
      "Owen's #15192, which ranks message hits level with tasks in Search, about 20 minutes ago. Just before it, #15189 stopped deleted sandboxes from leaving their snapshots behind.",
  },
  {
    key: "on-my-mac",
    ask: "GitHub won't let the app push workflow files. Run it on my Mac for me",
    answer:
      "Done: I committed the workflow change from your Mac, and it's on your branch. Auto-merge is on; I'll watch CI and tell you only if it fails.",
  },
];
