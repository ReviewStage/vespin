import { answeredAsk, INBOX_ASK, INBOX_REPLY } from "@repo/features/inbox-wire";
import { CHAT_ASK_QUIET, type ChatAskQuietShown } from "@repo/features/manager-chat-ask";
import { AnswerSummary, AskEventLines, ResolveSummary, WithdrawSummary } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

const ICON_ASK = {
  type: INBOX_ASK.DECIDE,
  options: [{ label: "Approve the icon" }, { label: "Request changes" }],
  recommended: "Approve the icon",
} as const;

const DNS_ASK = {
  type: INBOX_ASK.DO,
  steps: ["Add the TXT record", "Add the CNAME record", "Verify the domain"],
} as const;

const PICKED = answeredAsk(ICON_ASK, {
  reply: INBOX_REPLY.CHOSE,
  choices: ["Approve the icon"],
});

const UNLOADED = answeredAsk(undefined, { reply: INBOX_REPLY.CHOSE, choices: ["Offer a resend"] });

const BACK_PICK = answeredAsk(ICON_ASK, {
  reply: INBOX_REPLY.CHOSE,
  choices: ["Request changes"],
});

const NONE = answeredAsk(ICON_ASK, { reply: INBOX_REPLY.CHOSE, choices: [] });

const TICKED = answeredAsk(DNS_ASK, { reply: INBOX_REPLY.ANSWERED, steps: [0, 1] });

const DONE = answeredAsk(DNS_ASK, { reply: INBOX_REPLY.DONE, steps: [0, 1, 2] });

const NOT_DONE = answeredAsk(DNS_ASK, { reply: INBOX_REPLY.NOT_DONE, steps: [0] });

const FORM = answeredAsk(
  { type: INBOX_ASK.ANSWER },
  {
    reply: INBOX_REPLY.SUBMITTED,
    values: [
      { label: "Invites a member may send a day", value: 20 },
      { label: "Who sees pending invites", value: "Every member" },
      { label: "Email the sender when an invite is accepted", value: true },
    ],
  },
);

const AT = Date.UTC(2026, 11, 4, 1, 20);

const WITHDRAWN: ChatAskQuietShown = {
  key: "withdrawn",
  kind: CHAT_ASK_QUIET.WITHDRAWN,
  words: "Release manager withdrew this ask",
  reason: "The audit log landed on its own.",
  at: AT,
};

const CLOSED: ChatAskQuietShown = {
  key: "closed",
  kind: CHAT_ASK_QUIET.CLOSED,
  words: "Closed when the task was marked Done",
  reason: undefined,
  at: AT + 40 * 60 * 1000,
};

function AnswerSummaries(): React.JSX.Element {
  return (
    <>
      <CatalogSection id="answer-summary-pick" title="A pick, Recommended, never the options left">
        <AnswerSummary answered={PICKED} />
        <AnswerSummary answered={BACK_PICK} back />
      </CatalogSection>
      <CatalogSection id="answer-summary-unloaded" title="A pick whose ask is not loaded">
        <AnswerSummary answered={UNLOADED} />
      </CatalogSection>
      <CatalogSection id="answer-summary-none" title="None of these">
        <AnswerSummary answered={NONE} />
      </CatalogSection>
      <CatalogSection id="answer-summary-ticked" title="A checklist partly ticked">
        <AnswerSummary answered={TICKED} />
      </CatalogSection>
      <CatalogSection id="answer-summary-done" title="A checklist done, and one not done">
        <AnswerSummary answered={DONE} />
        <AnswerSummary answered={NOT_DONE} back />
      </CatalogSection>
      <CatalogSection id="answer-summary-form" title="A form as label · value rows">
        <AnswerSummary answered={FORM} />
      </CatalogSection>
      <CatalogSection id="answer-summary-resolved" title="Resolved without an answer">
        <ResolveSummary />
      </CatalogSection>
      <CatalogSection id="answer-summary-withdrew" title="An agent's withdraw, above its reason">
        <WithdrawSummary />
      </CatalogSection>
      <CatalogSection id="answer-summary-events" title="Quiet ask events, a run folded">
        <AskEventLines lines={[WITHDRAWN, CLOSED]} />
      </CatalogSection>
    </>
  );
}

export const ANSWER_SUMMARIES_EXAMPLE: Example = {
  id: "answer-summaries",
  title: "Answer summaries",
  Render: AnswerSummaries,
};
