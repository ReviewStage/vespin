import type { InboxSpec } from "./lived-in-stories.js";

export const BEAT_TRIGGER = {
  CHAT: "chat",
  INBOX_ANSWER: "inbox-answer",
} as const;

export const BEAT_STEP = {
  WORK: "work",
  SAY: "say",
  ASK: "ask",
  REPLY: "reply",
  MERGE: "merge",
  REST: "rest",
} as const;

export const SCRIPTED_AGENT = {
  CHIEF_OF_STAFF: "chief-of-staff",
} as const;

interface ChatTrigger {
  readonly kind: typeof BEAT_TRIGGER.CHAT;
  readonly agent: string;
  readonly gist: readonly string[];
}

interface InboxAnswerTrigger {
  readonly kind: typeof BEAT_TRIGGER.INBOX_ANSWER;
  readonly title: string;
  readonly chose: string;
}

export type BeatStep =
  | { readonly kind: typeof BEAT_STEP.WORK; readonly after: number }
  | { readonly kind: typeof BEAT_STEP.SAY; readonly after: number; readonly text: string }
  | { readonly kind: typeof BEAT_STEP.ASK; readonly after: number; readonly ask: InboxSpec }
  | { readonly kind: typeof BEAT_STEP.REPLY; readonly after: number; readonly text: string }
  | { readonly kind: typeof BEAT_STEP.MERGE; readonly after: number }
  | { readonly kind: typeof BEAT_STEP.REST; readonly after: number };

export interface Beat {
  readonly name: string;
  readonly when: ChatTrigger | InboxAnswerTrigger;
  readonly plays: readonly BeatStep[];
}

export const LIVED_IN_PACE = {
  WORD_MS: 55,
  TICK_WORDS: 2,
} as const;

const SECOND = 1000;

export const MERGEABLE_ASK_TITLE = "Arm auto-merge on your 18 mergeable PRs?";

const CHECK_FIRST = "Check with their agents first";

const ARM_ALL = "Arm all 18";

export const LIVED_IN_BEATS: readonly Beat[] = [
  {
    name: "Chief of Staff finds 18 PRs that could merge",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: [
        "anything we can merge",
        "anything to merge",
        "anything ready to merge",
        "can we merge",
        "what can we merge",
        "what can merge",
        "could merge now",
        "merge right now",
        "ready to merge",
      ],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 3.4 * SECOND,
        text: "18 of your open PRs could merge now, and none has auto-merge on. I'd ask each PR's agent first whether it's holding on purpose, then arm the rest. The ask is in your Inbox; I haven't touched any PRs yet.",
      },
      {
        kind: BEAT_STEP.ASK,
        after: 0.4 * SECOND,
        ask: {
          title: MERGEABLE_ASK_TITLE,
          thread: [
            {
              ago: 0,
              text: "18 of your open PRs pass CI and could merge now, and none has auto-merge on. Some agents may be holding theirs on purpose, for a review or device screenshots.",
              options: [CHECK_FIRST, ARM_ALL],
              recommended: CHECK_FIRST,
            },
          ],
        },
      },
    ],
  },
  {
    name: "Chief of Staff says what's blocking the release",
    when: {
      kind: BEAT_TRIGGER.CHAT,
      agent: SCRIPTED_AGENT.CHIEF_OF_STAFF,
      gist: [
        "blocking the release",
        "blocks the release",
        "blocking release",
        "holding up the release",
        "holding the release",
        "release blocked",
        "release stuck",
      ],
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
      {
        kind: BEAT_STEP.SAY,
        after: 2.2 * SECOND,
        text: "Only your go-ahead. v0.64.0 is ready, and its ask is in your Inbox.",
      },
    ],
  },
  {
    name: "Chief of Staff checks with the PRs' agents, then arms the rest",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: MERGEABLE_ASK_TITLE, chose: CHECK_FIRST },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 3.2 * SECOND,
        text: "Asked all 18 agents. 15 weren't holding, so auto-merge is on for those. 3 wait on a review or device screenshots; I'll tell you when they're ready.",
      },
    ],
  },
  {
    name: "Chief of Staff arms all 18 PRs",
    when: { kind: BEAT_TRIGGER.INBOX_ANSWER, title: MERGEABLE_ASK_TITLE, chose: ARM_ALL },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.4 * SECOND,
        text: "Auto-merge is on for all 18. I'll tell you only if one fails CI.",
      },
    ],
  },
  {
    name: "Releases merges the v0.64.0 release once it's approved",
    when: {
      kind: BEAT_TRIGGER.INBOX_ANSWER,
      title: "Ship v0.64.0 tonight?",
      chose: "Ship tonight",
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.6 * SECOND,
        text: "Merged #15196 and tagged v0.64.0. The release build is running; I'll post here once it's out.",
      },
      { kind: BEAT_STEP.MERGE, after: 0.3 * SECOND },
    ],
  },
  {
    name: "Infra merges #15189 once it's approved",
    when: {
      kind: BEAT_TRIGGER.INBOX_ANSWER,
      title: "Merge #15189 and free 1.2 TB of snapshots?",
      chose: "Merge #15189",
    },
    plays: [
      { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
      {
        kind: BEAT_STEP.REPLY,
        after: 2.6 * SECOND,
        text: "Merged. The snapshot sweep is running now; I'll tell you once the 1.2 TB is freed.",
      },
      { kind: BEAT_STEP.MERGE, after: 0.3 * SECOND },
    ],
  },
];

export function offScriptChat(reply: string): readonly BeatStep[] {
  return [
    { kind: BEAT_STEP.WORK, after: 0.6 * SECOND },
    { kind: BEAT_STEP.SAY, after: 2.4 * SECOND, text: reply },
  ];
}

export const LIVED_IN_OFF_SCRIPT_CHAT_REPLIES: readonly string[] = [
  "On it. I'll look into it and report back here.",
  "Good question. Let me check with the agents and come back to you here.",
  "I'll dig into that now and tell you here once I know.",
];

export const LIVED_IN_OFF_SCRIPT_INBOX: readonly BeatStep[] = [
  { kind: BEAT_STEP.WORK, after: 0.8 * SECOND },
  { kind: BEAT_STEP.REPLY, after: 2.2 * SECOND, text: "Got it. I'll take it from here." },
];
