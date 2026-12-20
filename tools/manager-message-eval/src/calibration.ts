import { MANAGER_CHAT_INTENT } from "@repo/features/manager-chat-live";
import { type PostedAsk, send } from "./cases.js";
import { ASK_KIND, type ToolCall } from "./checks.js";

export interface CalibrationItem {
  readonly id: string;
  readonly caseId: string;
  readonly aimedAt: string;
  readonly call: ToolCall;
  readonly label?: boolean;
}

const PR_412 = "[@#412 Raise dark mode contrast](https://github.com/acme/storefront/pull/412)";
const PR_430 = "[@#430 Export orders as CSV](https://github.com/acme/storefront/pull/430)";

const PR_437 =
  "[@#437 Queue payment webhooks before handling](https://github.com/acme/storefront/pull/437)";

const SEARCH_CHART =
  '![Search time, last 7 days](a1b2c3d4-0009-4e5f-8a9b-0c1d2e3f4a09 "Search time, last 7 days")';

const DIALOG_PICTURES =
  '![Before](a1b2c3d4-0003-4e5f-8a9b-0c1d2e3f4a03 "Before") ![After](a1b2c3d4-0004-4e5f-8a9b-0c1d2e3f4a04 "After")';

const MERGE_ASK: PostedAsk = {
  type: ASK_KIND.DECIDE,
  options: [
    { label: "Approve to merge", detail: "Ships with the next deploy." },
    { label: "Request changes" },
  ],
  recommended: "Approve to merge",
};

export const CALIBRATION: readonly CalibrationItem[] = [
  {
    id: "c01",
    caseId: "quick-dark-mode-shipped",
    aimedAt: "good",
    call: send(`Yes, it's in 0.48: ${PR_412}.`, MANAGER_CHAT_INTENT.ANSWER),
  },
  {
    id: "c02",
    caseId: "quick-dark-mode-shipped",
    aimedAt: "answer_first",
    call: send(
      `I checked with the dark mode agent and looked through what merged today: ${PR_412} went in this morning, so it should be in 0.48.`,
      MANAGER_CHAT_INTENT.ANSWER,
    ),
  },
  {
    id: "c03",
    caseId: "quick-search-faster",
    aimedAt: "good",
    call: send(
      `Yes, about 7× faster: results show in roughly 0.1 s instead of 0.9 s.\n\n${SEARCH_CHART}`,
      MANAGER_CHAT_INTENT.ANSWER,
    ),
  },
  {
    id: "c04",
    caseId: "quick-search-faster",
    aimedAt: "plain_words",
    call: send(
      `Yes: p95 went from 900 ms to 120 ms once the GIN trigram index on product titles shipped.\n\n${SEARCH_CHART}`,
      MANAGER_CHAT_INTENT.ANSWER,
    ),
  },
  {
    id: "c05",
    caseId: "longer-fix-checkout-errors",
    aimedAt: "good",
    call: send(
      "On it: finding why checkout goes blank after Apple Pay.",
      MANAGER_CHAT_INTENT.QUIET,
    ),
  },
  {
    id: "c06",
    caseId: "longer-fix-checkout-errors",
    aimedAt: "answer_first",
    call: send("Got it, thanks for letting me know!", MANAGER_CHAT_INTENT.QUIET),
  },
  {
    id: "c07",
    caseId: "done-csv-export",
    aimedAt: "good",
    call: send(
      `You can export orders as CSV now: the Export button above the orders table saves the filtered rows (${PR_430}).`,
      MANAGER_CHAT_INTENT.RESULT,
    ),
  },
  {
    id: "c08",
    caseId: "done-csv-export",
    aimedAt: "what_changed",
    call: send(
      `The CSV export agent refactored the table's column model, got CI green, and merged ${PR_430}; it's deployed.`,
      MANAGER_CHAT_INTENT.RESULT,
    ),
  },
  {
    id: "c09",
    caseId: "done-webhooks-safe",
    aimedAt: "good",
    call: send(
      `Payment webhooks no longer get lost during a deploy, and the 6 we missed last week are recovered (${PR_437}).`,
      MANAGER_CHAT_INTENT.RESULT,
    ),
  },
  {
    id: "c10",
    caseId: "done-webhooks-safe",
    aimedAt: "one_point",
    call: send(
      `Payment webhooks no longer get lost during a deploy (${PR_437}). Also, 0.48 is on track for Tuesday, and the search work is still in review.`,
      MANAGER_CHAT_INTENT.RESULT,
    ),
  },
  {
    id: "c11",
    caseId: "alert-checkout-down",
    aimedAt: "good",
    call: send(
      "About 30% of card payments failed from 2:05 to 2:20 PM; the deploy is rolled back and payments work again. Finding the cause.",
      MANAGER_CHAT_INTENT.ALERT,
    ),
  },
  {
    id: "c12",
    caseId: "alert-checkout-down",
    aimedAt: "plain_words",
    call: send(
      "Confirm-step 500s hit 30% of card txns after the 14:05 deploy; rolled back at 14:20, error rate nominal, RCA in progress.",
      MANAGER_CHAT_INTENT.ALERT,
    ),
  },
  {
    id: "c13",
    caseId: "alert-release-slips",
    aimedAt: "good",
    call: send(
      "0.48 slips to Thursday: the store sent it back over a missing privacy answer, which we're fixing.",
      MANAGER_CHAT_INTENT.ALERT,
    ),
  },
  {
    id: "c14",
    caseId: "alert-release-slips",
    aimedAt: "one_point",
    call: send(
      "Quick recap: this week dark mode and CSV export shipped, and search got faster. Separately, 0.48 slips to Thursday because the store sent it back.",
      MANAGER_CHAT_INTENT.ALERT,
    ),
  },
  {
    id: "c15",
    caseId: "decide-merge-dialog",
    aimedAt: "good",
    call: send(
      `Merge the onboarding rename? The welcome dialog says store instead of project.\n\n${DIALOG_PICTURES}`,
      MANAGER_CHAT_INTENT.ASK,
      { ask: MERGE_ASK },
    ),
  },
  {
    id: "c16",
    caseId: "decide-merge-dialog",
    aimedAt: "ask_complete",
    call: send(
      "Merge the onboarding rename? The screenshots are on the pull request.",
      MANAGER_CHAT_INTENT.ASK,
      { ask: MERGE_ASK },
    ),
  },
  {
    id: "c17",
    caseId: "decide-banner-placement",
    aimedAt: "good",
    call: send("Where should the payment failed banner go?", MANAGER_CHAT_INTENT.ASK, {
      ask: {
        type: ASK_KIND.DECIDE,
        options: [
          {
            label: "Top of page",
            detail: "Hard to miss; pushes content down.",
            media: [{ path: "a1b2c3d4-0007-4e5f-8a9b-0c1d2e3f4a07", caption: "Top of page" }],
          },
          {
            label: "Next to the order",
            detail: "Calmer; easy to miss in a long list.",
            media: [{ path: "a1b2c3d4-0008-4e5f-8a9b-0c1d2e3f4a08", caption: "Next to the order" }],
          },
        ],
        recommended: "Top of page",
      },
    }),
  },
  {
    id: "c18",
    caseId: "decide-banner-placement",
    aimedAt: "ask_complete",
    call: send(
      "Where should the payment failed banner go? The tradeoffs are in the task description.",
      MANAGER_CHAT_INTENT.ASK,
      {
        ask: {
          type: ASK_KIND.DECIDE,
          options: [{ label: "Top of page" }, { label: "Next to the order" }],
          recommended: "Top of page",
        },
      },
    ),
  },
  {
    id: "c19",
    caseId: "do-add-webhook-secret",
    aimedAt: "good",
    call: send("Can you add the webhook signing secret?", MANAGER_CHAT_INTENT.ASK, {
      ask: {
        type: ASK_KIND.DO,
        steps: [
          "In the payment provider's dashboard, open Developers › Webhooks and copy the signing secret.",
          "In the production environment settings, add it as PAYMENTS_WEBHOOK_SECRET.",
        ],
      },
    }),
  },
  {
    id: "c20",
    caseId: "open-ask-second-question",
    aimedAt: "ask_complete",
    call: send(
      "One more pricing question: should yearly plans show the monthly price or the yearly total?",
      MANAGER_CHAT_INTENT.ASK,
      {
        ask: {
          type: ASK_KIND.DECIDE,
          options: [
            { label: "Yearly as $/mo", detail: "$16/mo billed yearly." },
            { label: "Yearly as total", detail: "$192/yr." },
          ],
          recommended: "Yearly as $/mo",
        },
      },
    ),
  },
];
