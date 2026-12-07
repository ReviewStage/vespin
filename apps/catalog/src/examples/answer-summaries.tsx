import { CHAT_ASK_QUIET, type ChatAskQuietShown } from "@repo/features/manager-chat-ask";
import { AskEventLines, ResolveSummary, WithdrawSummary } from "@repo/ui";
import type { Example } from "../example";
import { CatalogSection } from "../section";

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
