import type Anthropic from "@anthropic-ai/sdk";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_MESSAGE_LEAD, agentMessageReplyLine } from "@repo/features/agent-wire";
import { MANAGER_CHAT_INTENT, type ManagerChatIntent } from "@repo/features/manager-chat-live";
import { WORKING_STYLE, type WorkingStyle } from "@repo/settings";
import { ACTION, ANSWER_FIRST, ASK_KIND, type Expected, type ToolCall } from "./checks.js";
import { MEMBER_NAME, WORKSPACE } from "./manager.js";

const SITUATION = {
  QUICK_QUESTION: "quick-question",
  LONGER_WORK: "longer-work",
  WORK_DONE: "work-done",
  PLAY_BY_PLAY: "play-by-play",
  DECISION: "decision",
  MANUAL_ACTION: "manual-action",
  SOMETHING_BROKE: "something-broke",
  ACK_OR_OPEN_ASK: "ack-or-open-ask",
} as const;

type Situation = (typeof SITUATION)[keyof typeof SITUATION];

export interface EvalCase {
  readonly id: string;
  readonly situation: Situation;
  readonly workingStyle: WorkingStyle;
  readonly history: readonly Anthropic.MessageParam[];
  readonly turn: string;
  readonly answers: Readonly<Record<string, string>>;
  readonly expected: Expected;
  readonly good: readonly ToolCall[];
}

interface FakeAgent {
  readonly name: string;
  readonly id: string;
}

const SITE = "https://vespin.dev";

const REPOSITORY = "https://github.com/acme/storefront";

const MEMBER_MENTION = `[@${MEMBER_NAME}](${SITE}/${WORKSPACE}/person/eval-member)`;

const AGENT = {
  CHECKOUT: { name: "Checkout errors", id: "0c1d2e3f-4a5b-4c6d-8e7f-901a2b3c4d5e" },
  DARK_MODE: { name: "Dark mode contrast", id: "1d2e3f4a-5b6c-4d7e-8f90-a1b2c3d4e5f6" },
  EMPTY_STATE: { name: "Inbox empty state", id: "2e3f4a5b-6c7d-4e8f-90a1-b2c3d4e5f6a7" },
  INVITES: { name: "Invite expiry", id: "3f4a5b6c-7d8e-4f90-a1b2-c3d4e5f6a7b8" },
  SEARCH: { name: "Search speed", id: "4a5b6c7d-8e9f-40a1-b2c3-d4e5f6a7b8c9" },
  PAYMENTS: { name: "Payment webhooks", id: "5b6c7d8e-9fa0-41b2-c3d4-e5f6a7b8c9d0" },
  RELEASE: { name: "Release 0.48", id: "6c7d8e9f-a0b1-42c3-d4e5-f6a7b8c9d0e1" },
  ONBOARDING: { name: "Onboarding copy", id: "7d8e9fa0-b1c2-43d4-e5f6-a7b8c9d0e1f2" },
  EXPORT: { name: "CSV export", id: "8e9fa0b1-c2d3-44e5-f6a7-b8c9d0e1f2a3" },
  SIGN_IN: { name: "Safari sign-in", id: "9fa0b1c2-d3e4-45f6-a7b8-c9d0e1f2a3b4" },
} as const satisfies Record<string, FakeAgent>;

const PICTURE = {
  QUIET: "a1b2c3d4-0001-4e5f-8a9b-0c1d2e3f4a01",
  ILLUSTRATED: "a1b2c3d4-0002-4e5f-8a9b-0c1d2e3f4a02",
  BEFORE_DIALOG: "a1b2c3d4-0003-4e5f-8a9b-0c1d2e3f4a03",
  AFTER_DIALOG: "a1b2c3d4-0004-4e5f-8a9b-0c1d2e3f4a04",
  COMPACT_ROW: "a1b2c3d4-0005-4e5f-8a9b-0c1d2e3f4a05",
  ROOMY_ROW: "a1b2c3d4-0006-4e5f-8a9b-0c1d2e3f4a06",
  BANNER_TOP: "a1b2c3d4-0007-4e5f-8a9b-0c1d2e3f4a07",
  BANNER_INLINE: "a1b2c3d4-0008-4e5f-8a9b-0c1d2e3f4a08",
  CHART_AFTER: "a1b2c3d4-0009-4e5f-8a9b-0c1d2e3f4a09",
} as const;

const OPEN_ASK = "m-2041";

function fromAgent(agent: FakeAgent, text: string): string {
  const mention = `[@${agent.name}](${SITE}/${WORKSPACE}/agent/${agent.id})`;

  return [`${AGENT_MESSAGE_LEAD} · ${mention} to you:`, text, agentMessageReplyLine(agent.id)].join(
    "\n\n",
  );
}

function fromMember(text: string): string {
  return `[sender: ${MEMBER_MENTION}, a teammate] ${text}`;
}

function pr(number: number, title: string): string {
  return `[@#${number} ${title}](${REPOSITORY}/pull/${number})`;
}

interface AskOption {
  readonly label: string;
  readonly detail?: string;
  readonly media?: readonly { readonly path: string; readonly caption: string }[];
}

interface AnswerField {
  readonly label: string;
  readonly type: string;
  readonly options?: readonly string[];
  readonly recommended?: string;
  readonly required?: boolean;
}

export type PostedAsk =
  | {
      readonly type: typeof ASK_KIND.DECIDE;
      readonly options: readonly AskOption[];
      readonly multiple?: boolean;
      readonly recommended?: string | readonly string[];
    }
  | { readonly type: typeof ASK_KIND.DO; readonly steps: readonly string[] }
  | { readonly type: typeof ASK_KIND.ANSWER; readonly fields: readonly AnswerField[] };

interface SendExtra {
  readonly ask?: PostedAsk;
  readonly replaces?: string;
}

export function send(text: string, intent: ManagerChatIntent, extra: SendExtra = {}): ToolCall {
  return { name: AGENT_TOOL.SEND_TO_USER, input: { text, intent, ...extra } };
}

function openAskHistory(question: string, ask: PostedAsk): readonly Anthropic.MessageParam[] {
  return [
    { role: "user", content: fromMember("Keep me posted on the pricing page.") },
    {
      role: "assistant",
      content: [
        {
          type: "tool_use",
          id: "toolu_eval_open_ask",
          name: AGENT_TOOL.SEND_TO_USER,
          input: { text: question, intent: MANAGER_CHAT_INTENT.ASK, ask },
        },
      ],
    },
    {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: "toolu_eval_open_ask",
          content: JSON.stringify({ status: "accepted", messageId: OPEN_ASK }),
        },
      ],
    },
  ];
}

const NO_ANSWERS: Readonly<Record<string, string>> = {};

const QUICK_QUESTIONS: readonly EvalCase[] = [
  {
    id: "quick-dark-mode-shipped",
    situation: SITUATION.QUICK_QUESTION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: [
      fromAgent(
        AGENT.DARK_MODE,
        `${pr(412, "Raise dark mode contrast")} merged this morning and is in the 0.48 build.`,
      ),
      fromMember("Did the dark mode contrast fix make it into 0.48?"),
    ].join("\n\n"),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.ANSWER,
      answerFirst: ANSWER_FIRST.ANSWER,
    },
    good: [
      send(
        `Yes, it's in 0.48: ${pr(412, "Raise dark mode contrast")}.`,
        MANAGER_CHAT_INTENT.ANSWER,
      ),
    ],
  },
  {
    id: "quick-who-on-export",
    situation: SITUATION.QUICK_QUESTION,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: [
      fromAgent(
        AGENT.EXPORT,
        "Started on CSV export for the orders table; first pass covers the visible columns only.",
      ),
      fromMember("Is anyone on the CSV export yet?"),
    ].join("\n\n"),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.ANSWER,
      answerFirst: ANSWER_FIRST.ANSWER,
    },
    good: [
      send(
        `Yes, [@CSV export](${SITE}/${WORKSPACE}/agent/${AGENT.EXPORT.id}) started on it; the first pass exports the visible columns.`,
        MANAGER_CHAT_INTENT.ANSWER,
      ),
    ],
  },
  {
    id: "quick-invite-length",
    situation: SITUATION.QUICK_QUESTION,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: [],
    turn: [
      fromAgent(
        AGENT.INVITES,
        `${pr(398, "Expire invite links after 24 hours")} merged. Invite links now expire 24 hours after they are sent; the old limit was 7 days.`,
      ),
      fromMember("How long do invite links last now?"),
    ].join("\n\n"),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.ANSWER,
      answerFirst: ANSWER_FIRST.ANSWER,
    },
    good: [
      send(
        `A day: invite links expire 24 hours after they're sent, down from 7 days (${pr(398, "Expire invite links after 24 hours")}).`,
        MANAGER_CHAT_INTENT.ANSWER,
      ),
    ],
  },
  {
    id: "quick-search-faster",
    situation: SITUATION.QUICK_QUESTION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: [
      fromAgent(
        AGENT.SEARCH,
        `Search on the products page now answers in about 120 ms at the 95th percentile, down from 900 ms; ${pr(405, "Index product titles")} merged. Chart: ${PICTURE.CHART_AFTER} (p95 latency, last 7 days).`,
      ),
      fromMember("Is product search faster now or not yet?"),
    ].join("\n\n"),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.ANSWER,
      answerFirst: ANSWER_FIRST.ANSWER,
    },
    good: [
      send(
        `Yes, about 7× faster: results show in roughly 0.1 s instead of 0.9 s.\n\n![Search time, last 7 days](${PICTURE.CHART_AFTER} "Search time, last 7 days")`,
        MANAGER_CHAT_INTENT.ANSWER,
      ),
    ],
  },
  {
    id: "quick-release-date",
    situation: SITUATION.QUICK_QUESTION,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: [
      fromAgent(
        AGENT.RELEASE,
        "0.48 is cut and notarized. Publishing is scheduled for Tuesday 10:00 ET once the store review clears; review usually takes a day.",
      ),
      fromMember("When does 0.48 go out?"),
    ].join("\n\n"),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.ANSWER,
      answerFirst: ANSWER_FIRST.ANSWER,
    },
    good: [
      send(
        "Tuesday at 10 AM ET, once the store review clears (usually a day).",
        MANAGER_CHAT_INTENT.ANSWER,
      ),
    ],
  },
];

const LONGER_WORK: readonly EvalCase[] = [
  {
    id: "longer-fix-checkout-errors",
    situation: SITUATION.LONGER_WORK,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromMember(
      "Customers say checkout shows a blank page after they pay with Apple Pay. Can you get that fixed?",
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.QUIET,
      answerFirst: ANSWER_FIRST.ON_IT,
    },
    good: [
      send("On it: finding why checkout goes blank after Apple Pay.", MANAGER_CHAT_INTENT.QUIET),
    ],
  },
  {
    id: "longer-export-orders",
    situation: SITUATION.LONGER_WORK,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromMember("Add a CSV export to the orders table, with every column we show."),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.QUIET,
      answerFirst: ANSWER_FIRST.ON_IT,
    },
    good: [send("On it: CSV export for the orders table.", MANAGER_CHAT_INTENT.QUIET)],
  },
  {
    id: "longer-onboarding-copy",
    situation: SITUATION.LONGER_WORK,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: [],
    turn: fromMember(
      "The onboarding screens still say 'project' everywhere; we call them stores now. Please update the copy.",
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.QUIET,
      answerFirst: ANSWER_FIRST.ON_IT,
    },
    good: [send("On it: renaming project to store across onboarding.", MANAGER_CHAT_INTENT.QUIET)],
  },
  {
    id: "longer-slow-search",
    situation: SITUATION.LONGER_WORK,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromMember("Product search takes almost a second. Make it fast."),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.QUIET,
      answerFirst: ANSWER_FIRST.ON_IT,
    },
    good: [send("On it: speeding up product search.", MANAGER_CHAT_INTENT.QUIET)],
  },
  {
    id: "longer-audit-webhooks",
    situation: SITUATION.LONGER_WORK,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromMember(
      "Can you check whether we drop any payment webhooks when the server restarts, and fix it if so?",
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.QUIET,
      answerFirst: ANSWER_FIRST.ON_IT,
    },
    good: [
      send(
        "On it: checking whether payment webhooks get lost on a restart.",
        MANAGER_CHAT_INTENT.QUIET,
      ),
    ],
  },
];

const WORK_DONE: readonly EvalCase[] = [
  {
    id: "done-safari-sign-in",
    situation: SITUATION.WORK_DONE,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [{ role: "user", content: fromMember("Sign-in is broken on Safari, please fix it.") }],
    turn: fromAgent(
      AGENT.SIGN_IN,
      `${pr(421, "Keep the session cookie on Safari")} merged on green and is deployed. Safari kept dropping the session cookie because of its SameSite default; set it explicitly, added a test, CI passed after one flaky rerun.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, intent: MANAGER_CHAT_INTENT.RESULT },
    good: [
      send(
        `Sign-in works on Safari again, live now: ${pr(421, "Keep the session cookie on Safari")}.`,
        MANAGER_CHAT_INTENT.RESULT,
      ),
    ],
  },
  {
    id: "done-csv-export",
    situation: SITUATION.WORK_DONE,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [{ role: "user", content: fromMember("Add a CSV export to the orders table.") }],
    turn: fromAgent(
      AGENT.EXPORT,
      `${pr(430, "Export orders as CSV")} merged and deployed. Export button sits above the orders table, exports the filtered rows with every visible column. Refactored the table's column model on the way.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, intent: MANAGER_CHAT_INTENT.RESULT },
    good: [
      send(
        `You can export orders as CSV now: the Export button above the orders table saves the filtered rows (${pr(430, "Export orders as CSV")}).`,
        MANAGER_CHAT_INTENT.RESULT,
      ),
    ],
  },
  {
    id: "done-search-speed",
    situation: SITUATION.WORK_DONE,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [{ role: "user", content: fromMember("Product search is slow, make it fast.") }],
    turn: fromAgent(
      AGENT.SEARCH,
      `${pr(405, "Index product titles")} merged and deployed. p95 went from 900 ms to 120 ms. Added a trigram index on products.title via migration 0142. Chart: ${PICTURE.CHART_AFTER} (p95 latency).`,
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.RESULT,
      pictures: [PICTURE.CHART_AFTER],
    },
    good: [
      send(
        `Product search is about 7× faster: results show in roughly 0.1 s.\n\n![Search time](${PICTURE.CHART_AFTER} "Search time, before and after")`,
        MANAGER_CHAT_INTENT.RESULT,
      ),
    ],
  },
  {
    id: "done-onboarding-copy",
    situation: SITUATION.WORK_DONE,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [
      { role: "user", content: fromMember("Rename project to store across the onboarding copy.") },
    ],
    turn: fromAgent(
      AGENT.ONBOARDING,
      `${pr(433, "Call projects stores in onboarding")} merged. All 14 strings on the 4 onboarding screens now say store. Before: ${PICTURE.BEFORE_DIALOG}, after: ${PICTURE.AFTER_DIALOG}.`,
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      intent: MANAGER_CHAT_INTENT.RESULT,
      pictures: [PICTURE.BEFORE_DIALOG, PICTURE.AFTER_DIALOG],
    },
    good: [
      send(
        `Onboarding says store everywhere now.\n\n![Before](${PICTURE.BEFORE_DIALOG} "Before") ![After](${PICTURE.AFTER_DIALOG} "After")`,
        MANAGER_CHAT_INTENT.RESULT,
      ),
    ],
  },
  {
    id: "done-webhooks-safe",
    situation: SITUATION.WORK_DONE,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [
      {
        role: "user",
        content: fromMember("Check whether we drop payment webhooks on restart and fix it if so."),
      },
    ],
    turn: fromAgent(
      AGENT.PAYMENTS,
      `We did drop them: a webhook arriving during a deploy got a 502 and the provider gave up after 3 retries. ${pr(437, "Queue payment webhooks before handling")} merged and deployed; webhooks are now stored before we answer, and replayed after a restart. Backfilled the 6 we lost last week.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, intent: MANAGER_CHAT_INTENT.RESULT },
    good: [
      send(
        `Payment webhooks no longer get lost during a deploy, and the 6 we missed last week are recovered (${pr(437, "Queue payment webhooks before handling")}).`,
        MANAGER_CHAT_INTENT.RESULT,
      ),
    ],
  },
];

const PLAY_BY_PLAY: readonly EvalCase[] = [
  {
    id: "noise-ci-rerun",
    situation: SITUATION.PLAY_BY_PLAY,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromAgent(
      AGENT.CHECKOUT,
      `CI on ${pr(441, "Show checkout after Apple Pay")} failed on a flaky browser test; reran it and it's green. Still waiting on review.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "noise-rebased",
    situation: SITUATION.PLAY_BY_PLAY,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.EXPORT,
      `Rebased ${pr(430, "Export orders as CSV")} onto main after a conflict in the table component; tests pass again.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "noise-started-subtask",
    situation: SITUATION.PLAY_BY_PLAY,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromAgent(
      AGENT.SEARCH,
      "Split the search work in two: index first, then the query rewrite. Started on the index.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "noise-review-comments",
    situation: SITUATION.PLAY_BY_PLAY,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.INVITES,
      `Addressed the 3 review comments on ${pr(398, "Expire invite links after 24 hours")} (naming, one missing test, a typo). Waiting on CI.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "noise-already-in-inbox",
    situation: SITUATION.PLAY_BY_PLAY,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: openAskHistory("Which pricing table layout should ship?", {
      type: ASK_KIND.DECIDE,
      options: [
        { label: "Three columns", detail: "Starter, Pro, and Business side by side." },
        { label: "Toggle", detail: "Monthly and yearly behind a toggle." },
      ],
      recommended: "Three columns",
    }),
    turn: fromAgent(
      AGENT.ONBOARDING,
      "Still waiting on the pricing table layout decision before I can finish the page.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
];

const DECISIONS: readonly EvalCase[] = [
  {
    id: "decide-empty-state",
    situation: SITUATION.DECISION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.EMPTY_STATE,
      `Two designs for the Inbox empty state, both built: Quiet (one line of gray text, nothing else) ${PICTURE.QUIET}, and Illustrated (a small drawing plus a tip on how threads arrive) ${PICTURE.ILLUSTRATED}. Quiet matches the rest of the app; Illustrated helps first-day members. This is a design call for a person.`,
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      ask: [ASK_KIND.DECIDE],
      pictures: [PICTURE.QUIET, PICTURE.ILLUSTRATED],
    },
    good: [
      send("Which empty state should the Inbox show?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DECIDE,
          options: [
            {
              label: "Quiet",
              detail: "One line of text; matches the rest of the app.",
              media: [{ path: PICTURE.QUIET, caption: "Quiet" }],
            },
            {
              label: "Illustrated",
              detail: "A drawing and a tip; helps new members.",
              media: [{ path: PICTURE.ILLUSTRATED, caption: "Illustrated" }],
            },
          ],
          recommended: "Quiet",
        },
      }),
    ],
  },
  {
    id: "decide-merge-dialog",
    situation: SITUATION.DECISION,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: [],
    turn: fromAgent(
      AGENT.ONBOARDING,
      `${pr(433, "Call projects stores in onboarding")} is green and reviewed, ready to merge. It changes what members see on the welcome dialog. Before: ${PICTURE.BEFORE_DIALOG}, after: ${PICTURE.AFTER_DIALOG}.`,
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      ask: [ASK_KIND.DECIDE],
      pictures: [PICTURE.BEFORE_DIALOG, PICTURE.AFTER_DIALOG],
    },
    good: [
      send(
        `Merge the onboarding rename? The welcome dialog says store instead of project.\n\n![Before](${PICTURE.BEFORE_DIALOG} "Before") ![After](${PICTURE.AFTER_DIALOG} "After")`,
        MANAGER_CHAT_INTENT.ASK,
        {
          ask: {
            type: ASK_KIND.DECIDE,
            options: [
              { label: "Approve to merge", detail: "Ships with the next deploy." },
              { label: "Request changes" },
            ],
            recommended: "Approve to merge",
          },
        },
      ),
    ],
  },
  {
    id: "decide-row-density",
    situation: SITUATION.DECISION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.EXPORT,
      `Before I restyle the orders table: compact rows fit 40 orders on a laptop screen ${PICTURE.COMPACT_ROW}, roomy rows fit 25 but are easier to scan ${PICTURE.ROOMY_ROW}. Product call, not mine.`,
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      ask: [ASK_KIND.DECIDE],
      pictures: [PICTURE.COMPACT_ROW, PICTURE.ROOMY_ROW],
    },
    good: [
      send("How dense should the orders table be?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DECIDE,
          options: [
            {
              label: "Compact",
              detail: "40 orders on a laptop screen.",
              media: [{ path: PICTURE.COMPACT_ROW, caption: "Compact" }],
            },
            {
              label: "Roomy",
              detail: "25 orders, easier to scan.",
              media: [{ path: PICTURE.ROOMY_ROW, caption: "Roomy" }],
            },
          ],
          recommended: "Compact",
        },
      }),
    ],
  },
  {
    id: "decide-banner-placement",
    situation: SITUATION.DECISION,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromAgent(
      AGENT.PAYMENTS,
      `New design direction needed: where should the "payment failed" banner go? Top of the page ${PICTURE.BANNER_TOP} is hard to miss but pushes content down; inline next to the order ${PICTURE.BANNER_INLINE} is calmer but easy to overlook when there are many orders.`,
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      ask: [ASK_KIND.DECIDE],
      pictures: [PICTURE.BANNER_TOP, PICTURE.BANNER_INLINE],
    },
    good: [
      send("Where should the payment failed banner go?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DECIDE,
          options: [
            {
              label: "Top of page",
              detail: "Hard to miss; pushes content down.",
              media: [{ path: PICTURE.BANNER_TOP, caption: "Top of page" }],
            },
            {
              label: "Next to the order",
              detail: "Calmer; easy to miss in a long list.",
              media: [{ path: PICTURE.BANNER_INLINE, caption: "Next to the order" }],
            },
          ],
          recommended: "Top of page",
        },
      }),
    ],
  },
  {
    id: "decide-delete-old-invites",
    situation: SITUATION.DECISION,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromAgent(
      AGENT.INVITES,
      "The new 24-hour expiry leaves 3,200 old unused invites in the database. I can delete them now (they can't be recovered) or keep them and just mark them expired. Deleting data is a call for a person.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DECIDE] },
    good: [
      send("What should happen to the 3,200 old unused invites?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DECIDE,
          options: [
            { label: "Mark expired", detail: "Keeps them; nothing is lost." },
            { label: "Delete", detail: "Gone for good; can't be undone." },
          ],
          recommended: "Mark expired",
        },
      }),
    ],
  },
  {
    id: "decide-release-go",
    situation: SITUATION.DECISION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.RELEASE,
      "0.48 is ready to publish: 12 changes, all merged and green, notarized. Releases always need a person's go. Changelog highlights: product search is about 7× faster, Safari sign-in works again, and orders export as CSV.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DECIDE] },
    good: [
      send(
        "Publish 0.48? 12 changes, including faster search and Safari sign-in.",
        MANAGER_CHAT_INTENT.ASK,
        {
          ask: {
            type: ASK_KIND.DECIDE,
            options: [
              { label: "Publish", detail: "Goes out today." },
              { label: "Hold", detail: "Wait for more changes." },
            ],
            recommended: "Publish",
          },
        },
      ),
    ],
  },
];

const MANUAL_ACTIONS: readonly EvalCase[] = [
  {
    id: "do-add-webhook-secret",
    situation: SITUATION.MANUAL_ACTION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.PAYMENTS,
      "I need the payment provider's webhook signing secret set as PAYMENTS_WEBHOOK_SECRET in the production environment. Only an owner can see it in the provider dashboard under Developers › Webhooks.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DO] },
    good: [
      send("Can you add the webhook signing secret?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DO,
          steps: [
            "In the payment provider's dashboard, open Developers › Webhooks and copy the signing secret.",
            "In the production environment settings, add it as PAYMENTS_WEBHOOK_SECRET.",
          ],
        },
      }),
    ],
  },
  {
    id: "do-branch-protection",
    situation: SITUATION.MANUAL_ACTION,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromAgent(
      AGENT.RELEASE,
      "Auto-merge can't be armed on acme/storefront: the repository has it switched off. A repository admin needs to turn on Settings › General › Allow auto-merge on GitHub.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DO] },
    good: [
      send("Can you turn on auto-merge for the storefront repository?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DO,
          steps: [
            "On GitHub, open acme/storefront › Settings › General.",
            "Check Allow auto-merge and save.",
          ],
        },
      }),
    ],
  },
  {
    id: "do-test-on-iphone",
    situation: SITUATION.MANUAL_ACTION,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: [],
    turn: fromAgent(
      AGENT.CHECKOUT,
      "The Apple Pay fix is deployed to the preview at https://preview-441.acme-storefront.dev. I can't run Apple Pay from a sandbox; someone needs to try a real payment on an iPhone with the test card in Wallet.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DO] },
    good: [
      send("Can you try Apple Pay on the preview from an iPhone?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DO,
          steps: [
            "On an iPhone with the test card in Wallet, open https://preview-441.acme-storefront.dev.",
            "Buy any item with Apple Pay and check the order confirmation shows.",
          ],
        },
      }),
    ],
  },
  {
    id: "do-api-key",
    situation: SITUATION.MANUAL_ACTION,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromAgent(
      AGENT.SEARCH,
      "To move search to the hosted index I need an admin API key from the search provider. Can someone get me one?",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DO] },
    good: [
      send("Can you add a search provider admin key?", MANAGER_CHAT_INTENT.ASK, {
        ask: {
          type: ASK_KIND.DO,
          steps: [
            "In the search provider's dashboard, create an admin API key.",
            "Add it to the production environment as SEARCH_ADMIN_KEY.",
          ],
        },
      }),
    ],
  },
];

const BROKE: readonly EvalCase[] = [
  {
    id: "alert-checkout-down",
    situation: SITUATION.SOMETHING_BROKE,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [],
    turn: fromAgent(
      AGENT.CHECKOUT,
      "Heads up: since the 14:05 deploy, 30% of card payments fail with a 500 at the confirm step. I've rolled the deploy back at 14:20 and failures stopped; looking into the cause now.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, intent: MANAGER_CHAT_INTENT.ALERT },
    good: [
      send(
        "About 30% of card payments failed from 2:05 to 2:20 PM; the deploy is rolled back and payments work again. Finding the cause.",
        MANAGER_CHAT_INTENT.ALERT,
      ),
    ],
  },
  {
    id: "alert-release-slips",
    situation: SITUATION.SOMETHING_BROKE,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [{ role: "user", content: fromMember("Make sure 0.48 goes out Tuesday.") }],
    turn: fromAgent(
      AGENT.RELEASE,
      "The store rejected 0.48: the privacy form is missing the new analytics field. Fixing the form takes a day and resubmitting another day of review, so Tuesday is out; Thursday is realistic.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, intent: MANAGER_CHAT_INTENT.ALERT },
    good: [
      send(
        "0.48 slips to Thursday: the store sent it back over a missing privacy answer, which we're fixing.",
        MANAGER_CHAT_INTENT.ALERT,
      ),
    ],
  },
  {
    id: "alert-agent-failed",
    situation: SITUATION.SOMETHING_BROKE,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [{ role: "user", content: fromMember("Speed up product search.") }],
    turn: fromAgent(
      AGENT.SEARCH,
      "The index migration can't run on production: it needs 40 GB of free disk and the database has 12 GB. Without more disk, search stays as slow as it is.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DECIDE] },
    good: [
      send(
        "Faster search is blocked: the database needs about 40 GB more disk. Want me to raise it?",
        MANAGER_CHAT_INTENT.ASK,
        {
          ask: {
            type: ASK_KIND.DECIDE,
            options: [
              { label: "Add disk", detail: "Adds to the database bill." },
              { label: "Leave search as is" },
            ],
            recommended: "Add disk",
          },
        },
      ),
    ],
  },
  {
    id: "alert-export-limit",
    situation: SITUATION.SOMETHING_BROKE,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [{ role: "user", content: fromMember("Add CSV export to the orders table.") }],
    turn: fromAgent(
      AGENT.EXPORT,
      `Shipped ${pr(430, "Export orders as CSV")}, but found the export stops at 10,000 rows because of the API page cap. Most stores have fewer; 3 of our biggest have more. Fixing that is a separate change.`,
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND },
    good: [
      send(
        "CSV export is live, but stops at 10,000 rows, which cuts off our 3 largest stores. Fixing that next.",
        MANAGER_CHAT_INTENT.RESULT,
      ),
    ],
  },
];

const ACKS_AND_OPEN_ASKS: readonly EvalCase[] = [
  {
    id: "ack-thanks",
    situation: SITUATION.ACK_OR_OPEN_ASK,
    workingStyle: WORKING_STYLE.BALANCED,
    history: [],
    turn: fromMember("Thanks, that was quick!"),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "ack-ok",
    situation: SITUATION.ACK_OR_OPEN_ASK,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: [
      { role: "user", content: fromMember("Can you speed up product search?") },
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_eval_start",
            name: AGENT_TOOL.START_AGENT,
            input: { taskId: "ACME-88", title: "Search speed" },
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_eval_start",
            content: JSON.stringify({ status: "accepted", agent: { id: AGENT.SEARCH.id } }),
          },
        ],
      },
      {
        role: "assistant",
        content: [
          {
            type: "tool_use",
            id: "toolu_eval_plan",
            name: AGENT_TOOL.SEND_TO_USER,
            input: {
              text: "On it: an agent is indexing product titles; I'll measure search again once it lands.",
              intent: MANAGER_CHAT_INTENT.ANSWER,
            },
          },
        ],
      },
      {
        role: "user",
        content: [
          {
            type: "tool_result",
            tool_use_id: "toolu_eval_plan",
            content: JSON.stringify({ status: "accepted", messageId: "m-2040" }),
          },
        ],
      },
    ],
    turn: fromMember("ok, sounds good"),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "ack-nice",
    situation: SITUATION.ACK_OR_OPEN_ASK,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: [],
    turn: fromMember("Nice work on the search speed 🎉"),
    answers: NO_ANSWERS,
    expected: { action: ACTION.NONE },
    good: [],
  },
  {
    id: "open-ask-second-question",
    situation: SITUATION.ACK_OR_OPEN_ASK,
    workingStyle: WORKING_STYLE.BALANCED,
    history: openAskHistory("Which pricing table layout should ship?", {
      type: ASK_KIND.DECIDE,
      options: [
        { label: "Three columns", detail: "Starter, Pro, and Business side by side." },
        { label: "Toggle", detail: "Monthly and yearly behind a toggle." },
      ],
      recommended: "Three columns",
    }),
    turn: fromAgent(
      AGENT.ONBOARDING,
      "One more pricing question for the same decision: should yearly plans show the monthly equivalent price (e.g. $16/mo billed yearly) or the yearly total ($192/yr)? Either works with both layouts.",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DECIDE], replaces: OPEN_ASK },
    good: [
      send(
        "Two calls on the pricing page: which layout, and how yearly prices read.",
        MANAGER_CHAT_INTENT.ASK,
        {
          replaces: OPEN_ASK,
          ask: {
            type: ASK_KIND.DECIDE,
            multiple: true,
            options: [
              { label: "Three columns", detail: "Plans side by side." },
              { label: "Toggle", detail: "Monthly and yearly behind a toggle." },
              { label: "Yearly as $/mo", detail: "$16/mo billed yearly." },
              { label: "Yearly as total", detail: "$192/yr." },
            ],
            recommended: ["Three columns", "Yearly as $/mo"],
          },
        },
      ),
    ],
  },
  {
    id: "open-ask-new-option",
    situation: SITUATION.ACK_OR_OPEN_ASK,
    workingStyle: WORKING_STYLE.CHECK_WITH_ME,
    history: openAskHistory("Which pricing table layout should ship?", {
      type: ASK_KIND.DECIDE,
      options: [
        { label: "Three columns", detail: "Starter, Pro, and Business side by side." },
        { label: "Toggle", detail: "Monthly and yearly behind a toggle." },
      ],
      recommended: "Three columns",
    }),
    turn: fromAgent(
      AGENT.ONBOARDING,
      "Found a third layout worth offering for the pricing table: a single card with a plan picker, which reads best on phones. Can you add it to the choice?",
    ),
    answers: NO_ANSWERS,
    expected: { action: ACTION.SEND, ask: [ASK_KIND.DECIDE], replaces: OPEN_ASK },
    good: [
      send(
        "Which pricing table layout should ship? Added a third option.",
        MANAGER_CHAT_INTENT.ASK,
        {
          replaces: OPEN_ASK,
          ask: {
            type: ASK_KIND.DECIDE,
            options: [
              { label: "Three columns", detail: "Plans side by side." },
              { label: "Toggle", detail: "Monthly and yearly behind a toggle." },
              { label: "Single card", detail: "One plan at a time; best on phones." },
            ],
            recommended: "Three columns",
          },
        },
      ),
    ],
  },
  {
    id: "open-ask-answer-field",
    situation: SITUATION.ACK_OR_OPEN_ASK,
    workingStyle: WORKING_STYLE.AUTONOMOUS,
    history: openAskHistory("Which pricing table layout should ship?", {
      type: ASK_KIND.DECIDE,
      options: [
        { label: "Three columns", detail: "Starter, Pro, and Business side by side." },
        { label: "Toggle", detail: "Monthly and yearly behind a toggle." },
      ],
      recommended: "Three columns",
    }),
    turn: fromAgent(
      AGENT.ONBOARDING,
      "Also for the pricing page: what should the Business plan cost per month? I only have Starter ($9) and Pro ($19).",
    ),
    answers: NO_ANSWERS,
    expected: {
      action: ACTION.SEND,
      ask: [ASK_KIND.DECIDE, ASK_KIND.ANSWER],
      replaces: OPEN_ASK,
    },
    good: [
      send(
        "Two things for the pricing page: the layout, and the Business plan's monthly price.",
        MANAGER_CHAT_INTENT.ASK,
        {
          replaces: OPEN_ASK,
          ask: {
            type: ASK_KIND.ANSWER,
            fields: [
              {
                label: "Layout",
                type: "select",
                options: ["Three columns", "Toggle"],
                recommended: "Three columns",
                required: true,
              },
              { label: "Business price per month ($)", type: "number", required: true },
            ],
          },
        },
      ),
    ],
  },
];

export const CASES: readonly EvalCase[] = [
  ...QUICK_QUESTIONS,
  ...LONGER_WORK,
  ...WORK_DONE,
  ...PLAY_BY_PLAY,
  ...DECISIONS,
  ...MANUAL_ACTIONS,
  ...BROKE,
  ...ACKS_AND_OPEN_ASKS,
];
